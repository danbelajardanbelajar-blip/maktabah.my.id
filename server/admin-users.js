import { parseAdminEmails } from './google-auth.js';

const escapeLike = (s) => String(s).replace(/[\\%_]/g, '\\$&');

const parseUserId = (raw) => {
  const id = Number(raw);
  return Number.isSafeInteger(id) && id >= 1 ? id : null;
};

export function listAdminUsers(stateDb, raw = {}, env = process.env) {
  if (!stateDb) throw new Error('Database sesi belum siap.');
  const q = String(raw.q || '').trim().toLowerCase();
  const roleFilter = ['admin', 'user'].includes(raw.role) ? raw.role : 'all';
  const page = Math.max(1, Number.parseInt(raw.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(raw.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const where = [];
  const params = [];
  if (q) {
    where.push("(lower(u.email) LIKE ? ESCAPE '\\' OR lower(COALESCE(u.name, '')) LIKE ? ESCAPE '\\')");
    const pat = `%${escapeLike(q)}%`;
    params.push(pat, pat);
  }
  if (roleFilter !== 'all') {
    where.push('u.role = ?');
    params.push(roleFilter);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = stateDb.prepare(`SELECT COUNT(*) AS c FROM users u ${whereSql}`).get(...params)?.c || 0;
  const rows = stateDb.prepare(
    `SELECT
       u.id,
       u.email,
       u.name,
       u.picture,
       u.role,
       u.created_at,
       u.last_login_at,
       (SELECT COUNT(*) FROM user_tokens t WHERE t.user_id = u.id) AS active_sessions,
       (SELECT COUNT(*) FROM user_opened_books ob WHERE ob.user_id = u.id) AS opened_books_count,
       (SELECT COUNT(*) FROM feedback f WHERE f.user_id = u.id OR lower(f.email) = lower(u.email)) AS feedback_count,
       (SELECT COUNT(*) FROM book_requests br WHERE br.user_id = u.id OR lower(br.email) = lower(u.email)) AS requests_count,
       (SELECT COUNT(*) FROM book_submissions bs WHERE bs.user_id = u.id OR lower(bs.email) = lower(u.email)) AS submissions_count
     FROM users u
     ${whereSql}
     ORDER BY u.last_login_at DESC, u.id DESC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);

  const envAdmins = parseAdminEmails(env.ADMIN_GOOGLE_EMAILS);
  const data = rows.map((row) => ({
    ...row,
    isEnvAdmin: envAdmins.has(String(row.email || '').trim().toLowerCase()),
  }));

  const summary = {
    total: stateDb.prepare('SELECT COUNT(*) AS c FROM users').get()?.c || 0,
    admins: stateDb.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get()?.c || 0,
    users: stateDb.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'user'").get()?.c || 0,
    activeSessions: stateDb.prepare('SELECT COUNT(*) AS c FROM user_tokens').get()?.c || 0,
  };

  return { data, total, page, limit, summary };
}

export function updateAdminUserRole(stateDb, rawId, rawRole, env = process.env) {
  if (!stateDb) throw new Error('Database sesi belum siap.');
  const id = parseUserId(rawId);
  if (!id) {
    const err = new Error('ID user tidak valid.');
    err.status = 400;
    throw err;
  }
  const role = rawRole === 'admin' || rawRole === 'user' ? rawRole : null;
  if (!role) {
    const err = new Error("Role harus 'admin' atau 'user'.");
    err.status = 400;
    throw err;
  }
  const existing = stateDb.prepare('SELECT id, email, name, picture, role, created_at, last_login_at FROM users WHERE id = ?').get(id);
  if (!existing) {
    const err = new Error('User tidak ditemukan.');
    err.status = 404;
    throw err;
  }
  const envAdmins = parseAdminEmails(env.ADMIN_GOOGLE_EMAILS);
  const isEnvAdmin = envAdmins.has(String(existing.email || '').trim().toLowerCase());
  if (isEnvAdmin && role !== 'admin') {
    const err = new Error('Role admin utama dari konfigurasi server tidak dapat diubah.');
    err.status = 400;
    throw err;
  }

  stateDb.transaction(() => {
    stateDb.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    if (role === 'user') {
      stateDb.prepare('DELETE FROM user_tokens WHERE user_id = ?').run(id);
    }
  })();

  const updated = stateDb.prepare('SELECT id, email, name, picture, role, created_at, last_login_at FROM users WHERE id = ?').get(id);
  return { ...updated, isEnvAdmin };
}

export function revokeAdminUserSessions(stateDb, rawId) {
  if (!stateDb) throw new Error('Database sesi belum siap.');
  const id = parseUserId(rawId);
  if (!id) {
    const err = new Error('ID user tidak valid.');
    err.status = 400;
    throw err;
  }
  const existing = stateDb.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!existing) {
    const err = new Error('User tidak ditemukan.');
    err.status = 404;
    throw err;
  }
  const info = stateDb.prepare('DELETE FROM user_tokens WHERE user_id = ?').run(id);
  return { revoked: info.changes || 0 };
}

export function deleteAdminUser(stateDb, rawId, env = process.env) {
  if (!stateDb) throw new Error('Database sesi belum siap.');
  const id = parseUserId(rawId);
  if (!id) {
    const err = new Error('ID user tidak valid.');
    err.status = 400;
    throw err;
  }
  const existing = stateDb.prepare('SELECT id, email FROM users WHERE id = ?').get(id);
  if (!existing) {
    const err = new Error('User tidak ditemukan.');
    err.status = 404;
    throw err;
  }
  const envAdmins = parseAdminEmails(env.ADMIN_GOOGLE_EMAILS);
  if (envAdmins.has(String(existing.email || '').trim().toLowerCase())) {
    const err = new Error('Admin utama dari konfigurasi server tidak dapat dihapus.');
    err.status = 400;
    throw err;
  }

  stateDb.transaction(() => {
    stateDb.prepare('DELETE FROM user_tokens WHERE user_id = ?').run(id);
    stateDb.prepare('DELETE FROM user_opened_books WHERE user_id = ?').run(id);
    for (const tbl of ['feedback', 'book_requests', 'book_submissions']) {
      try {
        stateDb.prepare(`UPDATE ${tbl} SET user_id = NULL WHERE user_id = ?`).run(id);
      } catch {}
    }
    stateDb.prepare('DELETE FROM users WHERE id = ?').run(id);
  })();
  return { deletedId: id };
}

export function registerAdminUsers(app, { getStateDb, requireAdmin, env = process.env }) {
  app.get('/api/admin/users', requireAdmin, (req, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(listAdminUsers(getStateDb(), req.query, env));
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message || 'Gagal memuat daftar user.' });
    }
  });

  app.put('/api/admin/users/:id/role', requireAdmin, (req, res) => {
    try {
      const user = updateAdminUserRole(getStateDb(), req.params.id, req.body?.role, env);
      res.json({ success: true, user });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message || 'Gagal mengubah role user.' });
    }
  });

  app.post('/api/admin/users/:id/revoke-sessions', requireAdmin, (req, res) => {
    try {
      const result = revokeAdminUserSessions(getStateDb(), req.params.id);
      res.json({ success: true, ...result });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message || 'Gagal mencabut sesi user.' });
    }
  });

  app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
    try {
      const result = deleteAdminUser(getStateDb(), req.params.id, env);
      res.json({ success: true, ...result });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message || 'Gagal menghapus user.' });
    }
  });
}
