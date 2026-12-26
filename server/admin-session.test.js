import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import Database from 'better-sqlite3';
import { ensureAdminTokenSchema, isAdminToken, issueAdminToken, registerAdminSession, revokeAdminTokensOf } from './admin-session.js';

test('legacy admin tokens are removed once; new ones survive restarts, expire and are revoked per account', t => {
  const db = new Database(':memory:'); t.after(() => db.close());
  db.exec("CREATE TABLE admin_tokens (token TEXT PRIMARY KEY, created_at DATETIME DEFAULT CURRENT_TIMESTAMP); INSERT INTO admin_tokens(token) VALUES('legacy')");
  ensureAdminTokenSchema(db);
  assert.equal(isAdminToken(db, 'legacy'), false);
  const mine = issueAdminToken(db, 7), other = issueAdminToken(db, 8);
  ensureAdminTokenSchema(db);
  assert.ok(isAdminToken(db, mine));
  revokeAdminTokensOf(db, 7);
  assert.equal(isAdminToken(db, mine), false);
  assert.ok(isAdminToken(db, other));
  db.prepare("UPDATE admin_tokens SET created_at = datetime('now', '-31 days')").run();
  assert.equal(isAdminToken(db, other), false);
  for (const bad of [undefined, null, '', 5, 'x'.repeat(300)]) assert.equal(isAdminToken(db, bad), false);
});

async function serve(t, env) {
  const db = new Database(':memory:'); ensureAdminTokenSchema(db);
  let now = 0;
  const app = express(); app.use(express.json());
  const requireAdmin = registerAdminSession(app, { getStateDb: () => db, env, clock: () => now });
  app.get('/private', requireAdmin, (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    advance: ms => { now += ms; },
    login: (username, password) => fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }),
    logout: token => fetch(`${base}/api/admin/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }),
    open: token => fetch(`${base}/private`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }).then(r => r.status),
  };
}

test('password login is off without a sufficiently long ADMIN_PASSWORD', async t => {
  for (const env of [{}, { ADMIN_PASSWORD: '123' }]) {
    const site = await serve(t, env);
    assert.equal((await site.login('admin', '123')).status, 403);
  }
});

test('password login checks both fields, limits guesses and logout ends the session', async t => {
  const site = await serve(t, { ADMIN_PASSWORD: 'contoh-sandi-uji' });
  assert.equal((await site.login('admin', '123')).status, 401);
  assert.equal((await site.login('lain', 'contoh-sandi-uji')).status, 401);
  assert.equal((await site.login()).status, 401);
  const { token } = await (await site.login('admin', 'contoh-sandi-uji')).json();
  assert.equal(await site.open(token), 200);
  assert.equal(await site.open(), 401);
  assert.equal((await site.logout(token)).status, 200);
  assert.equal(await site.open(token), 401);
  for (let i = 0; i < 6; i++) await site.login('admin', 'salah');
  assert.equal((await site.login('admin', 'contoh-sandi-uji')).status, 429);
  site.advance(16 * 60 * 1000);
  assert.equal((await site.login('admin', 'contoh-sandi-uji')).status, 200);
});
