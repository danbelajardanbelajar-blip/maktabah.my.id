import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import Database from 'better-sqlite3';
import express from 'express';
import { ensureGoogleAuthSchema, registerGoogleAuth } from './google-auth.js';
import { MAX_SUBMISSION_REPLY, registerSubmissionConversations, submissionAdminColumns } from './submission-conversations.js';

const kinds = ['feedback', 'book-request', 'book-submit'];
const tables = ['feedback', 'book_requests', 'book_submissions'];

async function fixture(t) {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE feedback (id INTEGER PRIMARY KEY, email TEXT, message TEXT, rating INTEGER, user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE book_requests (id INTEGER PRIMARY KEY, email TEXT, book_title TEXT, book_author TEXT, status TEXT, user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE book_submissions (id INTEGER PRIMARY KEY, email TEXT, book_title TEXT, book_author TEXT, file_name TEXT, status TEXT, user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  ensureGoogleAuthSchema(db);
  ensureGoogleAuthSchema(db);
  db.exec(`
    INSERT INTO users (id, google_sub, email) VALUES (1, 'one', 'first@example.test'), (2, 'two', 'second@example.test');
    INSERT INTO user_tokens (token, user_id) VALUES ('first', 1), ('second', 2);
    INSERT INTO feedback (id,email,message,rating,user_id) VALUES
      (1,'second@example.test','Owned by first account',4,1),
      (2,'first@example.test','Legacy without account',3,NULL),
      (3,'first@example.test','Owned by second account',5,2);
    INSERT INTO book_requests (id,book_title,status,user_id) VALUES (1,'Request book','pending',1);
    INSERT INTO book_submissions (id,book_title,file_name,status,user_id) VALUES (1,'Submitted book','upload.pdf','pending',1);
  `);
  const app = express();
  app.use(express.json());
  const { requireUser } = registerGoogleAuth(app, { getStateDb: () => db, activeTokens: new Set(), env: {} });
  const requireAdmin = (req, res, next) => req.headers.authorization === 'Bearer admin' ? next() : res.sendStatus(401);
  registerSubmissionConversations(app, { getStateDb: () => db, requireUser, requireAdmin });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    db.close();
  });
  const call = async (path, token, payload) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  return { db, call };
}

const thread = (side, kind, id = 1) => `/${side}/submission-threads/${kind}/${id}`;
const reply = (body, status = null) => ({ body, status, requestId: randomUUID() });

test('each submission keeps its own account-scoped discussion and recipient-specific unread state', async t => {
  const { db, call } = await fixture(t);
  for (const [index, kind] of kinds.entries()) {
    const userPath = thread('user', kind);
    const adminPath = thread('admin', kind);
    assert.equal((await call(userPath)).status, 401);
    assert.equal((await call(adminPath, 'first')).status, 401);
    assert.equal((await call(userPath, 'second')).status, 404);
    assert.equal((await call(userPath, 'second', reply('Forbidden'))).status, 404);
    assert.equal((await call(userPath + '/read', 'second', { through: 1 })).status, 404);
    assert.equal((await call(userPath, 'first', reply('Wait for admin'))).status, 409);

    const status = kind === 'feedback' ? null : 'approved';
    const send = reply(`Admin reply to ${kind}`, status);
    const adminReply = await call(adminPath, 'admin', send);
    assert.equal(adminReply.status, 201);
    assert.equal(adminReply.data.status, status);
    assert.equal((await call(adminPath, 'admin', send)).data.message.id, adminReply.data.message.id);
    assert.equal((await call(adminPath, 'admin', { ...send, body: 'Conflicting retry' })).status, 409);

    const activity = () => call(`/user/activity?kind=${kind}`, 'first');
    const current = async () => (await activity()).data.data.find(item => item.id === 1);
    assert.equal((await current()).unread_replies, 1);
    const userThread = await call(userPath, 'first');
    assert.equal(userThread.data.canReply, true);
    assert.deepEqual(userThread.data.messages.map(message => message.body), [send.body]);
    assert.equal((await current()).unread_replies, 1);

    const secondAdminReply = await call(adminPath, 'admin', reply('New message before read'));
    assert.equal((await call(userPath + '/read', 'first', { through: adminReply.data.message.id })).status, 200);
    assert.equal((await current()).unread_replies, 1);
    assert.equal((await call(userPath + '/read', 'first', { through: secondAdminReply.data.message.id })).status, 200);
    assert.equal((await current()).unread_replies, 0);

    assert.equal((await call(userPath, 'first', reply('Forged status', 'rejected'))).status, 400);
    const visitorReply = await call(userPath, 'first', reply('Thank you'));
    assert.equal(visitorReply.status, 201);
    const adminSummary = () => db.prepare(`SELECT ${submissionAdminColumns(kind, 's')} FROM ${tables[index]} s WHERE s.id = 1`).get();
    assert.equal(adminSummary().unread_replies, 1);
    assert.equal((await call(adminPath + '/read', 'admin', { through: visitorReply.data.message.id })).status, 200);
    assert.equal(adminSummary().unread_replies, 0);
  }

  const activity = (await call('/user/activity', 'first')).data;
  assert.deepEqual(activity.feedback.map(item => item.id), [1]);
  assert.equal(activity.totals.feedback, 1);
  assert.equal((await call(thread('admin', 'feedback', 2), 'admin', reply('Legacy'))).status, 409);
  assert.equal((await call(thread('user', 'feedback', 2), 'first')).status, 404);
  assert.equal((await call(thread('admin', 'constructor'), 'admin')).status, 404);
  assert.equal((await call('/user/activity?kind=feedback&kind=feedback', 'first')).status, 400);
});

test('status and reply commit together, and deletion or ownership change removes the old conversation', async t => {
  const { db, call } = await fixture(t);
  const admin = thread('admin', 'book-request');
  const user = thread('user', 'book-request');
  assert.equal((await call(admin, 'admin', reply('a'.repeat(MAX_SUBMISSION_REPLY + 1)))).status, 400);
  assert.equal((await call(admin, 'admin', reply(' ', 'approved'))).status, 400);
  assert.equal((await call(admin, 'admin', reply('Invalid status', 'done'))).status, 400);
  db.exec(`CREATE TRIGGER deny_status BEFORE UPDATE OF status ON book_requests WHEN NEW.status = 'rejected'
    BEGIN SELECT RAISE(ABORT, 'test status failure'); END;`);
  assert.equal((await call(admin, 'admin', reply('Rejected with failing transaction', 'rejected'))).status, 500);
  assert.deepEqual((await call(user, 'first')).data.messages, []);
  assert.equal(db.prepare('SELECT status FROM book_requests').get().status, 'pending');
  const first = reply('Approved', 'approved');
  assert.equal((await call(admin, 'admin', first)).status, 201);
  db.exec("UPDATE book_requests SET status = 'pending' WHERE id = 1");
  assert.equal((await call(admin, 'admin', first)).data.status, 'pending');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM submission_replies').get().n, 1);
  db.exec('UPDATE book_requests SET user_id = 2 WHERE id = 1');
  assert.deepEqual((await call(user, 'second')).data.messages, []);
  assert.equal((await call(user, 'first')).status, 404);
  assert.equal((await call(admin, 'admin', reply('New owner'))).status, 201);
  db.exec('DELETE FROM book_requests WHERE id = 1');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM submission_replies').get().n, 0);
  assert.equal((await call(admin, 'admin')).status, 404);
});

test('thread and history pagination include older records and resurface activity on an old submission', async t => {
  const { db, call } = await fixture(t);
  const insert = db.prepare("INSERT INTO feedback (id,message,user_id,created_at) VALUES (?,'Other feedback',1,'2025-01-02 00:00:00')");
  db.exec("UPDATE feedback SET created_at = '2025-01-01 00:00:00' WHERE id = 1");
  for (let id = 4; id <= 35; id++) insert.run(id);
  assert.equal((await call('/user/activity?kind=feedback&page=2', 'first')).data.data.at(-1).id, 1);
  const insertReply = db.prepare("INSERT INTO submission_replies(kind,submission_id,owner_id,sender,body,request_id) VALUES ('feedback',1,1,'admin',?,?)");
  for (let number = 1; number <= 52; number++) insertReply.run(String(number), randomUUID());
  const activity = (await call('/user/activity?kind=feedback', 'first')).data;
  assert.equal(activity.total, 33);
  assert.equal(activity.data[0].id, 1);
  assert.equal(activity.data[0].unread_replies, 52);
  const path = thread('user', 'feedback');
  const page1 = (await call(path, 'first')).data;
  assert.equal(page1.hasMore, true);
  assert.equal(page1.messages.length, 50);
  assert.deepEqual(page1.messages.map(message => message.body).slice(0, 2), ['3', '4']);
  const page2 = (await call(`${path}?before=${page1.messages[0].id}`, 'first')).data;
  assert.equal(page2.hasMore, false);
  assert.deepEqual(page2.messages.map(message => message.body), ['1', '2']);
});
