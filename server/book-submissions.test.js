import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import Database from 'better-sqlite3';
import { ensureGoogleAuthSchema, registerGoogleAuth } from './google-auth.js';
import {
  MAX_BOOK_SUBMIT_BYTES,
  parseBookSubmissionFile,
  registerBookSubmissions,
  resolveSubmissionFilePath,
} from './book-submissions.js';

async function createTestServer(t) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'book-submissions-test-'));
  const uploadDir = path.join(tmpDir, 'uploads');
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO categories (id, name) VALUES (1, 'Fiqih');
    CREATE TABLE book_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      name TEXT,
      book_title TEXT NOT NULL,
      book_author TEXT,
      category_id INTEGER,
      notes TEXT,
      file_name TEXT,
      file_path TEXT,
      file_type TEXT,
      submission_type TEXT DEFAULT 'kitab',
      status TEXT DEFAULT 'pending',
      user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const app = express();
  app.use(express.json({ limit: '100mb' }));
  ensureGoogleAuthSchema(db);
  db.prepare('INSERT INTO users (id, google_sub, email) VALUES (?, ?, ?)').run(1, 'test-sub', 'akun@example.com');
  db.prepare('INSERT INTO user_tokens (token, user_id) VALUES (?, ?)').run('test-user-token', 1);
  const { optionalUser } = registerGoogleAuth(app, { getStateDb: () => db, activeTokens: new Set(), env: {} });
  const requireAdmin = (req, res, next) => {
    if (req.headers.authorization !== 'Bearer secret-admin') {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
  };
  registerBookSubmissions(app, {
    getDb: () => db,
    getStateDb: () => db,
    getDbError: () => null,
    dbPath: ':memory:',
    uploadDir,
    requireAdmin,
    optionalUser,
    guestRateMax: 2,
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const addr = server.address();
  return { base: `http://127.0.0.1:${addr.port}`, db, uploadDir };
}

test('parseBookSubmissionFile validates extensions, signatures, and size limits', () => {
  const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const parsedPdf = parseBookSubmissionFile(
    `data:application/pdf;base64,${pdfBytes.toString('base64')}`,
    'kitab/fiqih/Fathul Muin.pdf'
  );
  assert.equal(parsedPdf.ext, '.pdf');
  assert.equal(parsedPdf.cleanName, 'Fathul Muin.pdf');
  assert.deepEqual(parsedPdf.buffer, pdfBytes);

  const docxBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const parsedDocx = parseBookSubmissionFile(docxBytes.toString('base64'), 'النحو الواضح.docx');
  assert.equal(parsedDocx.ext, '.docx');
  assert.equal(parsedDocx.cleanName, 'النحو الواضح.docx');

  assert.throws(
    () => parseBookSubmissionFile(`data:text/plain;base64,${Buffer.from('<html>').toString('base64')}`, 'bad.html'),
    (err) => err.status === 400
  );
  assert.throws(
    () => parseBookSubmissionFile(`data:application/pdf;base64,${Buffer.from('not-a-pdf').toString('base64')}`, 'fake.pdf'),
    (err) => err.status === 400
  );

  const oversizedBase64 = 'A'.repeat(Math.ceil(((MAX_BOOK_SUBMIT_BYTES + 100) * 4) / 3));
  assert.throws(
    () => parseBookSubmissionFile(`data:application/pdf;base64,${oversizedBase64}`, 'huge.pdf'),
    (err) => err.status === 413
  );
});

test('resolveSubmissionFilePath prevents path traversal outside uploadDir', () => {
  const root = path.resolve('uploads');
  assert.equal(resolveSubmissionFilePath(root, '/tmp/other/123_abc.pdf'), path.resolve(root, '123_abc.pdf'));
  assert.equal(resolveSubmissionFilePath(root, '..'), null);
  assert.equal(resolveSubmissionFilePath(root, ''), null);
});

test('HTTP submit, admin pagination, authenticated download, status update, and delete work end-to-end', async (t) => {
  const { base, db, uploadDir } = await createTestServer(t);
  const pdfPayload = Buffer.from('%PDF-1.7\n%Test Arabic Kitab\n');
  const dataUrl = `data:application/pdf;base64,${pdfPayload.toString('base64')}`;

  const body = JSON.stringify({
    email: 'pengirim@example.com',
    name: 'Ahmad',
    book_title: 'فتح المعين',
    book_author: 'زين الدين المليباري',
    category_id: 1,
    notes: 'Naskah lengkap',
    file_name: 'فتح المعين.pdf',
    file_data: dataUrl,
  });
  const submit = (headers, override = {}) => fetch(`${base}/api/book-submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ ...JSON.parse(body), ...override }),
  });

  // Guest (unauthenticated) upload works and records submission_type & guest email fallback
  const guestRes = await submit({}, { email: '', submission_type: 'bahtsul_masail', book_title: 'Hasil BM Lirboyo' });
  assert.equal(guestRes.status, 200);
  assert.deepEqual(db.prepare('SELECT email, user_id, submission_type FROM book_submissions WHERE id = 1').get(), {
    email: 'tamu@anonim',
    user_id: null,
    submission_type: 'bahtsul_masail',
  });

  // Second guest upload succeeds; third hits guest rate limit (guestRateMax = 2)
  assert.equal((await submit({}, { email: 'tamu@example.com' })).status, 200);
  assert.equal((await submit({})).status, 429);

  // Authenticated upload is not blocked by guest rate limit and uses account email/user_id
  const submitRes = await submit({ Authorization: 'Bearer test-user-token' });
  assert.equal(submitRes.status, 200);
  assert.deepEqual(db.prepare('SELECT email, user_id, submission_type FROM book_submissions WHERE id = 3').get(), {
    email: 'akun@example.com',
    user_id: 1,
    submission_type: 'kitab',
  });
  const submitJson = await submitRes.json();
  assert.equal(submitJson.success, true);

  // Unauthorized admin endpoints are rejected
  assert.equal((await fetch(`${base}/api/admin/book-submissions`)).status, 401);
  assert.equal((await fetch(`${base}/api/admin/book-submission/1/download`)).status, 401);

  const adminHeaders = { Authorization: 'Bearer secret-admin' };

  // List submissions with stats & category name
  const listRes = await fetch(`${base}/api/admin/book-submissions?page=1&limit=15`, { headers: adminHeaders });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.total, 3);
  assert.equal(listJson.stats.pending, 3);
  const guestRow = listJson.data.find((r) => r.id === 1);
  assert.equal(guestRow.category_name, 'Fiqih');
  assert.equal(guestRow.file_name, 'فتح المعين.pdf');
  assert.equal(guestRow.submission_type, 'bahtsul_masail');
  const diskPath = guestRow.file_path;
  assert.equal(fs.existsSync(diskPath), true);
  assert.equal(diskPath.startsWith(uploadDir), true);

  // Authenticated download returns exact bytes and attachment headers
  const dlRes = await fetch(`${base}/api/admin/book-submission/1/download`, { headers: adminHeaders });
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.headers.get('content-type'), 'application/pdf');
  assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(dlRes.headers.get('content-disposition') || '', /^attachment; filename="/);
  const downloaded = Buffer.from(await dlRes.arrayBuffer());
  assert.deepEqual(downloaded, pdfPayload);

  // Update status
  const putRes = await fetch(`${base}/api/admin/book-submission/1`, {
    method: 'PUT',
    headers: { ...adminHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'approved' }),
  });
  assert.equal(putRes.status, 200);
  assert.equal(db.prepare('SELECT status FROM book_submissions WHERE id = 1').get().status, 'approved');

  // Delete removes both DB row and uploaded file
  const delRes = await fetch(`${base}/api/admin/book-submission/1`, {
    method: 'DELETE',
    headers: adminHeaders,
  });
  assert.equal(delRes.status, 200);
  assert.equal(fs.existsSync(diskPath), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM book_submissions').get().c, 2);
});
