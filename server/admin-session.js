import crypto from 'node:crypto';
import { createRateLimiter } from './messages.js';

export const ADMIN_SESSION_DAYS = 30;
export const MIN_ADMIN_PASSWORD = 12;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

/**
 * admin_tokens.user_id links a session to the Google account that opened it (NULL: password login), so revoking an
 * account also ends its admin sessions. Tokens from before this column cannot be linked to anyone: they are removed
 * once, when the column is added, and those admins sign in again.
 */
export function ensureAdminTokenSchema(stateDb) {
  stateDb.transaction(() => {
    stateDb.exec('CREATE TABLE IF NOT EXISTS admin_tokens (token TEXT PRIMARY KEY, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, user_id INTEGER)');
    if (!stateDb.pragma('table_info(admin_tokens)').some(column => column.name === 'user_id')) {
      stateDb.exec('ALTER TABLE admin_tokens ADD COLUMN user_id INTEGER; DELETE FROM admin_tokens;');
    }
    stateDb.prepare("DELETE FROM admin_tokens WHERE created_at < datetime('now', ?)").run(`-${ADMIN_SESSION_DAYS} days`);
  })();
}

export function issueAdminToken(stateDb, userId = null) {
  const token = crypto.randomBytes(32).toString('hex');
  stateDb.prepare('INSERT INTO admin_tokens (token, user_id) VALUES (?, ?)').run(token, userId);
  return token;
}

/** Read from the database on every request, so a revoked or expired session stops working at once. */
export function isAdminToken(stateDb, token) {
  if (!stateDb || typeof token !== 'string' || !token || token.length > 256) return false;
  return Boolean(stateDb.prepare("SELECT 1 FROM admin_tokens WHERE token = ? AND created_at >= datetime('now', ?)")
    .get(token, `-${ADMIN_SESSION_DAYS} days`));
}

export const revokeAdminToken = (stateDb, token) => stateDb.prepare('DELETE FROM admin_tokens WHERE token = ?').run(token);
export const revokeAdminTokensOf = (stateDb, userId) => stateDb.prepare('DELETE FROM admin_tokens WHERE user_id = ?').run(userId);

/** Password login exists only where the server's environment sets a long enough ADMIN_PASSWORD. */
export const passwordLoginEnabled = (env = process.env) => String(env.ADMIN_PASSWORD || '').length >= MIN_ADMIN_PASSWORD;

const digest = value => crypto.createHash('sha256').update(String(value)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

export function registerAdminSession(app, { getStateDb, setAdminActivityCookie = () => {}, env = process.env, clock = Date.now }) {
  const attempts = createRateLimiter(clock);
  const requireAdmin = (req, res, next) => {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    let valid = false;
    try { valid = isAdminToken(getStateDb(), token); } catch { /* An unreadable session store authorizes nobody. */ }
    return valid ? next() : res.status(401).json({ error: 'Unauthorized' });
  };

  app.post('/api/admin/login', (req, res) => {
    if (!passwordLoginEnabled(env)) return res.status(403).json({ success: false, error: 'Login dengan sandi tidak aktif. Silakan masuk dengan Google.' });
    if (!attempts.allow(`login:${req.ip}`, MAX_FAILURES, FAILURE_WINDOW_MS)) {
      return res.status(429).json({ success: false, error: 'Terlalu banyak percobaan masuk. Coba lagi 15 menit lagi.' });
    }
    const { username, password } = req.body || {};
    const nameMatches = same(username ?? '', env.ADMIN_USERNAME || 'admin');
    const passwordMatches = same(password ?? '', env.ADMIN_PASSWORD);
    if (!nameMatches || !passwordMatches) return res.status(401).json({ success: false, error: 'Username atau password salah.' });
    try {
      const token = issueAdminToken(getStateDb());
      setAdminActivityCookie(req, res, token);
      res.json({ success: true, token });
    } catch { res.status(503).json({ success: false, error: 'Database sesi belum siap.' }); }
  });

  app.post('/api/admin/logout', requireAdmin, (req, res) => {
    setAdminActivityCookie(req, res, '');
    try { revokeAdminToken(getStateDb(), req.headers.authorization.slice(7)); }
    catch { return res.status(503).json({ error: 'Sesi belum dapat diakhiri. Silakan coba lagi.' }); }
    res.json({ success: true });
  });

  return requireAdmin;
}
