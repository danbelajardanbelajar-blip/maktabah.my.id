import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import Database from 'better-sqlite3';
import { ensureGoogleAuthSchema, registerGoogleAuth } from './google-auth.js';
import { isAdminToken } from './admin-session.js';
import { registerAdminUsers } from './admin-users.js';

function createFixture(t) {
  const stateDb = new Database(':memory:');
  stateDb.exec(`
    CREATE TABLE admin_tokens (token TEXT PRIMARY KEY, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, user_id INTEGER);
    CREATE TABLE feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, name TEXT, message TEXT NOT NULL, rating INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE book_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, name TEXT, book_title TEXT NOT NULL, book_author TEXT, category_id INTEGER, notes TEXT, status TEXT DEFAULT 'pending', created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE book_submissions (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, name TEXT, book_title TEXT NOT NULL, book_author TEXT, category_id INTEGER, notes TEXT, file_name TEXT, file_path TEXT, file_type TEXT, status TEXT DEFAULT 'pending', created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  `);
  ensureGoogleAuthSchema(stateDb);
  const requireAdmin = (req, res, next) => {
    if (req.headers.authorization === 'Bearer admin-secret') return next();
    return res.status(401).json({ error: 'Unauthorized' });
  };

  const app = express();
  app.use(express.json());
  registerGoogleAuth(app, {
    getStateDb: () => stateDb,
    env: { GOOGLE_CLIENT_ID: 'cid', ADMIN_GOOGLE_EMAILS: 'zenhkm@gmail.com' },
    fetchImpl: async (url) => {
      const idToken = decodeURIComponent(url.split('id_token=')[1] || '');
      if (idToken === 'promoted-user-token-1234567890') {
        return new Response(
          JSON.stringify({ sub: 'sub-2', email: 'budi@example.com', email_verified: 'true', name: 'Budi', aud: 'cid' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error_description: 'Invalid' }), { status: 400 });
    },
  });
  registerAdminUsers(app, {
    getStateDb: () => stateDb,
    requireAdmin,
    env: { ADMIN_GOOGLE_EMAILS: 'zenhkm@gmail.com' },
  });

  stateDb.prepare("INSERT INTO users (google_sub, email, name, role) VALUES ('sub-1', 'zenhkm@gmail.com', 'Zen', 'admin')").run();
  stateDb.prepare("INSERT INTO users (google_sub, email, name, role) VALUES ('sub-2', 'budi@example.com', 'Budi', 'user')").run();
  stateDb.prepare("INSERT INTO users (google_sub, email, name, role) VALUES ('sub-3', 'siti@example.com', 'Siti', 'user')").run();
  stateDb.prepare("INSERT INTO user_tokens (token, user_id) VALUES ('tok-budi-1', 2), ('tok-budi-2', 2)").run();
  stateDb.prepare("INSERT INTO user_opened_books (user_id, book_id, title, last_opened_at) VALUES (2, 10, 'Fathul Qarib', 1000)").run();
  stateDb.prepare("INSERT INTO feedback (email, name, message, rating, user_id) VALUES ('budi@example.com', 'Budi', 'Bagus', 5, 2)").run();

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); stateDb.close(); });
  return new Promise((resolve) => {
    server.once('listening', () => resolve({ base: `http://127.0.0.1:${server.address().port}`, stateDb }));
  });
}

test('admin users endpoints require admin auth, list/filter users, and protect root env admin', async (t) => {
  const { base, stateDb } = await createFixture(t);
  const auth = { Authorization: 'Bearer admin-secret', 'Content-Type': 'application/json' };

  const unauth = await fetch(`${base}/api/admin/users`);
  assert.equal(unauth.status, 401);

  const list = await (await fetch(`${base}/api/admin/users?q=budi`, { headers: auth })).json();
  assert.equal(list.total, 1);
  assert.equal(list.data[0].email, 'budi@example.com');
  assert.equal(list.data[0].active_sessions, 2);
  assert.equal(list.data[0].opened_books_count, 1);
  assert.equal(list.data[0].feedback_count, 1);
  assert.equal(list.summary.total, 3);
  assert.equal(list.summary.admins, 1);
  assert.equal(list.summary.users, 2);

  // Promote Budi to admin and verify re-login via Google preserves admin role
  const promoteRes = await fetch(`${base}/api/admin/users/2/role`, {
    method: 'PUT',
    headers: auth,
    body: JSON.stringify({ role: 'admin' }),
  });
  assert.equal(promoteRes.status, 200);
  const promoted = await promoteRes.json();
  assert.equal(promoted.user.role, 'admin');

  const relogin = await (await fetch(`${base}/api/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: 'promoted-user-token-1234567890' }),
  })).json();
  assert.equal(relogin.user.role, 'admin');
  assert.ok(relogin.adminToken);

  // Demoting ends the admin session as well, and so does revoking sessions after a new promotion
  assert.ok(isAdminToken(stateDb, relogin.adminToken));
  const setRole = role => fetch(`${base}/api/admin/users/2/role`, { method: 'PUT', headers: auth, body: JSON.stringify({ role }) });
  await setRole('user');
  assert.equal(isAdminToken(stateDb, relogin.adminToken), false);
  await setRole('admin');
  const again = await (await fetch(`${base}/api/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: 'promoted-user-token-1234567890' }),
  })).json();

  // Cannot demote or delete root env admin
  const demoteRoot = await fetch(`${base}/api/admin/users/1/role`, {
    method: 'PUT',
    headers: auth,
    body: JSON.stringify({ role: 'user' }),
  });
  assert.equal(demoteRoot.status, 400);

  const deleteRoot = await fetch(`${base}/api/admin/users/1`, { method: 'DELETE', headers: auth });
  assert.equal(deleteRoot.status, 400);

  // Activity endpoint returns opened books, clicks, searches, asks, and submissions for user 2
  stateDb.exec(`
    CREATE TABLE IF NOT EXISTS search_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, query TEXT, mode TEXT, result_count INTEGER, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS ask_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT, response TEXT, feedback INTEGER, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS visit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS site_action_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, path TEXT, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS download_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER, book_title TEXT, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  `);
  stateDb.prepare('INSERT INTO search_logs (query, mode, result_count, user_id) VALUES (?, ?, ?, ?)').run('shalat witir', 'text', 12, 2);
  stateDb.prepare('INSERT INTO ask_logs (question, response, feedback, user_id) VALUES (?, ?, ?, ?)').run('apa hukum witir?', 'Sunnah muakkadah [1]', 1, 2);
  stateDb.prepare('INSERT INTO visit_logs (path, user_id) VALUES (?, ?)').run('/cari?q=shalat+witir', 2);

  const actRes = await fetch(`${base}/api/admin/users/2/activity`, { headers: auth });
  assert.equal(actRes.status, 200);
  const act = await actRes.json();
  assert.equal(act.user.id, 2);
  assert.equal(act.searches.length, 1);
  assert.equal(act.searches[0].query, 'shalat witir');
  assert.equal(act.asks.length, 1);
  assert.equal(act.asks[0].question, 'apa hukum witir?');
  assert.equal(act.clicks.length, 1);
  assert.equal(act.clicks[0].label, '/cari?q=shalat+witir');
  assert.equal(act.submissions.feedback.length, 1);

  // Revoke sessions & delete user 2 preserves feedback with user_id = NULL
  const revoke = await (await fetch(`${base}/api/admin/users/2/revoke-sessions`, { method: 'POST', headers: auth })).json();
  assert.equal(revoke.revoked, 1);
  assert.equal(isAdminToken(stateDb, again.adminToken), false);

  const delRes = await fetch(`${base}/api/admin/users/2`, { method: 'DELETE', headers: auth });
  assert.equal(delRes.status, 200);
  assert.equal(stateDb.prepare('SELECT COUNT(*) AS c FROM users WHERE id = 2').get().c, 0);
  assert.equal(stateDb.prepare('SELECT user_id FROM feedback WHERE id = 1').get().user_id, null);
});
