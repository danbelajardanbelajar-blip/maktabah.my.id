import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanAttachmentName, contentDisposition, FILE_TYPES } from './message-attachments.js';
import { submissionAdminColumns } from './submission-conversations.js';

export const MAX_BOOK_SUBMIT_BYTES = 50 * 1024 * 1024;
export const ALLOWED_BOOK_SUBMIT_EXTS = new Set(['.pdf', '.docx', '.doc']);
const VALID_SUBMISSION_STATUSES = new Set(['pending', 'approved', 'rejected']);
const VALID_SUBMISSION_TYPES = new Set(['kitab', 'bahtsul_masail']);
const GUEST_RATE_WINDOW_MS = 60 * 60 * 1000;
const GUEST_RATE_MAX = 5;

const startsWithBytes = (buffer, bytes) =>
  buffer.length >= bytes.length && bytes.every((b, idx) => buffer[idx] === b);

/**
 * Verify that decoded file bytes match the declared document extension.
 * @param {string} ext Lowercase extension with leading dot
 * @param {Buffer} buffer Decoded file bytes
 * @returns {boolean}
 */
export function isValidBookFileSignature(ext, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  if (ext === '.pdf') return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  if (ext === '.docx') return startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04]);
  if (ext === '.doc') {
    return (
      startsWithBytes(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) ||
      buffer.subarray(0, 5).toString('latin1') === '{\\rtf'
    );
  }
  return false;
}

/**
 * Resolve a stored submission file path safely inside uploadDir.
 * @param {string} uploadDir
 * @param {string | null | undefined} storedPath
 * @returns {string | null}
 */
export function resolveSubmissionFilePath(uploadDir, storedPath) {
  if (!storedPath || typeof storedPath !== 'string') return null;
  const baseName = path.basename(storedPath.replace(/\\/g, '/'));
  if (!baseName || baseName === '.' || baseName === '..') return null;
  const root = path.resolve(uploadDir);
  const full = path.resolve(root, baseName);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

/**
 * Decode and validate an uploaded base64/data-URL book submission file.
 * @param {string} fileData
 * @param {string} fileName
 * @returns {{ ext: string, cleanName: string, buffer: Buffer }}
 */
export function parseBookSubmissionFile(fileData, fileName) {
  if (typeof fileData !== 'string' || typeof fileName !== 'string' || !fileName.trim()) {
    throw Object.assign(new Error('Format file tidak valid'), { status: 400 });
  }
  const ext = path.extname(fileName.trim()).toLowerCase();
  if (!ALLOWED_BOOK_SUBMIT_EXTS.has(ext)) {
    throw Object.assign(new Error('Hanya file PDF, DOC, dan DOCX yang diizinkan'), { status: 400 });
  }

  let base64Str = fileData;
  if (fileData.startsWith('data:')) {
    const commaIndex = fileData.indexOf(',');
    if (commaIndex === -1) {
      throw Object.assign(new Error('Format file tidak valid'), { status: 400 });
    }
    base64Str = fileData.slice(commaIndex + 1);
  } else if (fileData.includes(',')) {
    base64Str = fileData.slice(fileData.indexOf(',') + 1);
  }

  base64Str = base64Str.replace(/\s+/g, '');
  if (!base64Str || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64Str)) {
    throw Object.assign(new Error('Format file tidak valid'), { status: 400 });
  }
  if ((base64Str.length * 3) / 4 > MAX_BOOK_SUBMIT_BYTES + 4) {
    throw Object.assign(new Error('Ukuran file maksimal 50 MB'), { status: 413 });
  }

  const buffer = Buffer.from(base64Str, 'base64');
  if (!buffer.length) {
    throw Object.assign(new Error('File kosong tidak dapat dikirim'), { status: 400 });
  }
  if (buffer.length > MAX_BOOK_SUBMIT_BYTES) {
    throw Object.assign(new Error('Ukuran file maksimal 50 MB'), { status: 413 });
  }
  if (!isValidBookFileSignature(ext, buffer)) {
    throw Object.assign(new Error('Isi file tidak sesuai dengan format PDF, DOC, atau DOCX'), { status: 400 });
  }

  const cleanName = cleanAttachmentName(fileName, ext.slice(1));
  return { ext, cleanName, buffer };
}

/**
 * Register public and admin routes for book file submissions.
 * @param {import('express').Express} app
 * @param {object} deps
 */
export function registerBookSubmissions(
  app,
  { getDb, getStateDb, getDbError, dbPath, uploadDir, requireAdmin, optionalUser, guestRateMax = GUEST_RATE_MAX }
) {
  const guestBuckets = new Map();

  const checkGuestRateLimit = (req) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    const recent = (guestBuckets.get(ip) || []).filter((ts) => now - ts < GUEST_RATE_WINDOW_MS);
    if (recent.length >= guestRateMax) {
      guestBuckets.set(ip, recent);
      return false;
    }
    recent.push(now);
    guestBuckets.set(ip, recent);
    return true;
  };

  const ensureDbReady = (res) => {
    if (!getDb() || !getStateDb()) {
      res.status(500).json({ error: 'Database not loaded. Reason: ' + (getDbError?.() || 'Not found at ' + dbPath) });
      return false;
    }
    return true;
  };

  app.post('/api/book-submit', async (req, res) => {
    if (!ensureDbReady(res)) return;
    let savedFilePath = null;
    try {
      const user = typeof optionalUser === 'function' ? optionalUser(req) : null;
      if (!user && !checkGuestRateLimit(req)) {
        return res.status(429).json({ error: 'Batas kiriman tamu tercapai. Silakan coba lagi nanti atau masuk dengan Google.' });
      }

      const name = String(req.body?.name || '').trim();
      const rawEmail = String(req.body?.email || '').trim();
      const bookTitle = String(req.body?.book_title || '').trim();
      const bookAuthor = String(req.body?.book_author || '').trim();
      const notes = String(req.body?.notes || '').trim();
      const rawType = String(req.body?.submission_type || 'kitab').trim();
      const submissionType = VALID_SUBMISSION_TYPES.has(rawType) ? rawType : 'kitab';
      const rawCategoryId = req.body?.category_id;
      const fileData = req.body?.file_data;
      const fileName = req.body?.file_name;

      if (!bookTitle) {
        return res.status(400).json({ error: 'Judul wajib diisi' });
      }

      const parsedCategory = Number(rawCategoryId);
      const categoryId =
        rawCategoryId !== null &&
        rawCategoryId !== undefined &&
        rawCategoryId !== '' &&
        Number.isSafeInteger(parsedCategory) &&
        parsedCategory > 0
          ? parsedCategory
          : null;

      let fileType = null;
      let finalFileName = null;

      if (fileData || fileName) {
        if (!fileData || !fileName) {
          return res.status(400).json({ error: 'Nama file atau data file tidak lengkap' });
        }
        const parsed = parseBookSubmissionFile(fileData, fileName);
        fileType = parsed.ext;
        finalFileName = parsed.cleanName;
        const diskFileName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${parsed.ext}`;
        await fs.promises.mkdir(uploadDir, { recursive: true });
        savedFilePath = path.join(uploadDir, diskFileName);
        await fs.promises.writeFile(savedFilePath, parsed.buffer, { flag: 'wx' });
      }

      const storedEmail = user ? user.email : (rawEmail || 'tamu@anonim');
      const storedName = name || user?.name || null;
      const userId = user ? user.id : null;
      const stateDb = getStateDb();
      stateDb
        .prepare(
          'INSERT INTO book_submissions (email, name, book_title, book_author, category_id, file_path, file_name, file_type, submission_type, notes, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          storedEmail,
          storedName,
          bookTitle,
          bookAuthor || null,
          categoryId,
          savedFilePath,
          finalFileName,
          fileType,
          submissionType,
          notes || null,
          userId
        );

      const label = submissionType === 'bahtsul_masail' ? 'Hasil Bahtsul Masail' : 'Kitab';
      res.json({ success: true, message: `${label} berhasil dikirimkan. Terima kasih atas kontribusinya!` });
    } catch (error) {
      if (savedFilePath) {
        fs.rm(savedFilePath, { force: true }, () => {});
      }
      const status = Number.isInteger(error?.status) ? error.status : 500;
      res.status(status).json({ error: error?.message || 'Gagal memproses kiriman kitab' });
    }
  });

  app.get('/api/admin/book-submissions', requireAdmin, (req, res) => {
    if (!ensureDbReady(res)) return;
    try {
      const stateDb = getStateDb();
      const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
      const offset = (page - 1) * limit;

      const data = stateDb
        .prepare(
          `SELECT s.*, c.name AS category_name, ${submissionAdminColumns('book-submit', 's')}
          FROM book_submissions s LEFT JOIN categories c ON s.category_id = c.id
          ORDER BY unread_replies DESC, s.created_at DESC, s.id DESC LIMIT ? OFFSET ?`
        )
        .all(limit, offset);
      const totalRow = stateDb.prepare('SELECT COUNT(*) as total FROM book_submissions').get();
      const statsRow = stateDb
        .prepare(
          `SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN COALESCE(status, 'pending') = 'pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
            SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected
          FROM book_submissions`
        )
        .get();

      res.json({
        data,
        total: totalRow?.total ?? 0,
        page,
        limit,
        stats: {
          total: statsRow?.total ?? 0,
          pending: statsRow?.pending ?? 0,
          approved: statsRow?.approved ?? 0,
          rejected: statsRow?.rejected ?? 0,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/admin/book-submission/:id/download', requireAdmin, (req, res) => {
    if (!ensureDbReady(res)) return;
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: 'ID kiriman tidak valid' });
      }
      const row = getStateDb()
        .prepare('SELECT id, file_path, file_name, file_type FROM book_submissions WHERE id = ?')
        .get(id);
      if (!row || !row.file_path) {
        return res.status(404).json({ error: 'File kiriman tidak ditemukan' });
      }
      const resolved = resolveSubmissionFilePath(uploadDir, row.file_path);
      if (!resolved || !fs.existsSync(resolved)) {
        return res.status(404).json({ error: 'File tidak ditemukan di server' });
      }
      const extKey = String(row.file_type || path.extname(resolved)).replace(/^\./, '').toLowerCase();
      const mime = FILE_TYPES[extKey] || 'application/octet-stream';
      const downloadName = row.file_name || path.basename(resolved);

      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', contentDisposition('attachment', downloadName));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(resolved);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/admin/book-submission/:id', requireAdmin, (req, res) => {
    if (!ensureDbReady(res)) return;
    try {
      const id = parseInt(String(req.params.id), 10);
      const status = String(req.body?.status || '').trim();
      if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: 'ID kiriman tidak valid' });
      }
      if (!VALID_SUBMISSION_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Status kiriman tidak valid' });
      }
      getStateDb().prepare('UPDATE book_submissions SET status = ? WHERE id = ?').run(status, id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/admin/book-submission/:id', requireAdmin, (req, res) => {
    if (!ensureDbReady(res)) return;
    try {
      const id = parseInt(String(req.params.id), 10);
      if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: 'ID kiriman tidak valid' });
      }
      const stateDb = getStateDb();
      const row = stateDb.prepare('SELECT file_path FROM book_submissions WHERE id = ?').get(id);
      const resolved = resolveSubmissionFilePath(uploadDir, row?.file_path);
      if (resolved && fs.existsSync(resolved)) {
        fs.rmSync(resolved, { force: true });
      }
      stateDb.prepare('DELETE FROM book_submissions WHERE id = ?').run(id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
