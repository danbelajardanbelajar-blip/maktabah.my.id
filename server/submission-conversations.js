const submissions = Object.freeze({
  feedback: { table: 'feedback', fields: 's.message, s.rating' },
  'book-request': { table: 'book_requests', fields: 's.book_title, s.book_author, s.status' },
  'book-submit': { table: 'book_submissions', fields: 's.book_title, s.book_author, s.file_name, s.status' },
});
const statuses = new Set(['pending', 'approved', 'rejected']);
export const MAX_SUBMISSION_REPLY = 4000;
const MESSAGE_PAGE = 50;
const ACTIVITY_PAGE = 30;

export function ensureSubmissionConversationSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS submission_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      submission_id INTEGER NOT NULL,
      owner_id INTEGER NOT NULL,
      sender TEXT NOT NULL CHECK (sender IN ('admin', 'user')),
      body TEXT NOT NULL,
      status TEXT,
      request_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at TEXT,
      UNIQUE(kind, submission_id, owner_id, sender, request_id)
    );
    CREATE INDEX IF NOT EXISTS submission_replies_thread
      ON submission_replies(kind, submission_id, owner_id, id);
    CREATE INDEX IF NOT EXISTS submission_replies_unread
      ON submission_replies(kind, submission_id, owner_id, sender, id) WHERE read_at IS NULL;
  `);
  for (const [kind, { table }] of Object.entries(submissions)) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) continue;
    const deleteReplies = `DELETE FROM submission_replies WHERE kind = '${kind}' AND submission_id = OLD.id;`;
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS ${table}_remove_replies AFTER DELETE ON ${table}
        BEGIN ${deleteReplies} END;
      CREATE TRIGGER IF NOT EXISTS ${table}_reset_replies AFTER UPDATE OF user_id ON ${table}
        WHEN OLD.user_id IS NOT NEW.user_id BEGIN ${deleteReplies} END;
      CREATE INDEX IF NOT EXISTS ${table}_activity_owner ON ${table}(user_id, created_at DESC, id DESC);
    `);
  }
}

// Kind, alias and sender are restricted to known values before interpolation.
export function submissionUnreadColumn(kind, alias, sender) {
  return `(SELECT COUNT(*) FROM submission_replies reply
    WHERE reply.kind = '${kind}' AND reply.submission_id = ${alias}.id AND reply.owner_id = ${alias}.user_id
    AND reply.sender = '${sender}' AND reply.read_at IS NULL) AS unread_replies`;
}

export function submissionAdminColumns(kind, alias) {
  return `EXISTS(SELECT 1 FROM users WHERE id = ${alias}.user_id) AS can_reply,
    ${submissionUnreadColumn(kind, alias, 'user')}`;
}

export function submissionPage(value, fallback) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1_000_000) : fallback;
}

export function listSubmissionActivity(db, kind, userId, page = 1) {
  if (typeof kind !== 'string' || !Object.hasOwn(submissions, kind)) return null;
  const { table, fields } = submissions[kind];
  const data = db.prepare(`SELECT s.id, ${fields}, s.created_at, ${submissionUnreadColumn(kind, 's', 'admin')}
    FROM ${table} s WHERE s.user_id = ?
    ORDER BY COALESCE((SELECT latest.created_at FROM submission_replies latest
      WHERE latest.kind = '${kind}' AND latest.submission_id = s.id AND latest.owner_id = s.user_id
      ORDER BY latest.id DESC LIMIT 1), s.created_at) DESC, s.id DESC LIMIT ? OFFSET ?`)
    .all(userId, ACTIVITY_PAGE, (page - 1) * ACTIVITY_PAGE);
  const total = db.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE user_id = ?`).get(userId).total;
  return { data, total };
}

const positiveId = value => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export function registerSubmissionConversations(app, { getStateDb, requireAdmin, requireUser }) {
  for (const side of ['admin', 'user']) {
    const isAdmin = side === 'admin';
    const otherSide = isAdmin ? 'user' : 'admin';
    const base = `/api/${side}/submission-threads/:kind/:id`;
    const authenticate = isAdmin ? requireAdmin : requireUser;
    const withSubmission = (req, res, run) => {
      const { kind } = req.params;
      const id = positiveId(req.params.id);
      if (!id || !Object.hasOwn(submissions, kind)) return res.status(404).json({ error: 'Kiriman tidak ditemukan.' });
      const { table } = submissions[kind];
      const db = getStateDb();
      if (!db) return res.status(503).json({ error: 'Database belum siap.' });

      try {
        const submission = db.prepare(`SELECT s.user_id, ${kind === 'feedback' ? 'NULL' : 's.status'} AS status
          FROM ${table} s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(id);
        if (!submission || (!isAdmin && submission.user_id !== req.user.id)) {
          const legacy = isAdmin && db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);
          return legacy
            ? res.status(409).json({ error: 'Kiriman ini belum terhubung dengan akun pengirim.' })
            : res.status(404).json({ error: 'Kiriman tidak ditemukan.' });
        }
        res.set('Cache-Control', 'no-store');
        return run(db, kind, id, submission, table);
      } catch (error) {
        console.error('Gagal memproses percakapan kiriman:', error.message);
        return res.status(500).json({ error: 'Percakapan kiriman tidak dapat diproses.' });
      }
    };

    app.get(base, authenticate, (req, res) => withSubmission(req, res, (db, kind, id, submission) => {
      const before = req.query.before === undefined ? null : positiveId(req.query.before);
      if (req.query.before !== undefined && !before) return res.status(400).json({ error: 'Halaman pesan tidak valid.' });
      const thread = [kind, id, submission.user_id];
      const messages = db.prepare(`SELECT id, sender, body, status, created_at FROM submission_replies
        WHERE kind = ? AND submission_id = ? AND owner_id = ?
        ${before ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT ${MESSAGE_PAGE + 1}`)
        .all(...thread, ...(before ? [before] : []));
      const hasMore = messages.length > MESSAGE_PAGE;
      if (hasMore) messages.pop();
      const canReply = isAdmin || Boolean(db.prepare(`SELECT 1 FROM submission_replies
        WHERE kind = ? AND submission_id = ? AND owner_id = ? AND sender = 'admin' LIMIT 1`).get(...thread));
      res.json({ messages: messages.reverse(), hasMore, canReply, status: submission.status });
    }));

    app.post(`${base}/read`, authenticate, (req, res) => withSubmission(req, res, (db, kind, id, submission) => {
      const through = positiveId(req.body?.through);
      if (!through) return res.status(400).json({ error: 'ID pesan tidak valid.' });
      const thread = [kind, id, submission.user_id];
      const bound = db.prepare(`SELECT 1 FROM submission_replies
        WHERE kind = ? AND submission_id = ? AND owner_id = ? AND id = ?`).get(...thread, through);
      if (!bound) return res.status(400).json({ error: 'ID pesan tidak valid.' });
      db.prepare(`UPDATE submission_replies SET read_at = CURRENT_TIMESTAMP
        WHERE kind = ? AND submission_id = ? AND owner_id = ? AND sender = ? AND id <= ? AND read_at IS NULL`)
        .run(...thread, otherSide, through);
      res.json({ success: true });
    }));

    app.post(base, authenticate, (req, res) => withSubmission(req, res, (db, kind, id, submission, table) => {
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const status = req.body?.status ?? null;
      const requestId = req.body?.requestId;
      if (!body || body.length > MAX_SUBMISSION_REPLY) {
        return res.status(400).json({ error: 'Isi balasan wajib diisi dan maksimal 4.000 karakter.' });
      }
      if (status !== null && (!isAdmin || kind === 'feedback' || !statuses.has(status))) {
        return res.status(400).json({ error: 'Status kiriman tidak valid.' });
      }
      if (typeof requestId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)) {
        return res.status(400).json({ error: 'ID pengiriman tidak valid.' });
      }

      const thread = [kind, id, submission.user_id];
      const send = db.transaction(() => {
        const current = db.prepare(`SELECT user_id, ${kind === 'feedback' ? 'NULL' : 'status'} AS status
          FROM ${table} WHERE id = ?`).get(id);
        if (current?.user_id !== submission.user_id) return { removed: true };
        const existing = db.prepare(`SELECT id, sender, body, status, created_at FROM submission_replies
          WHERE kind = ? AND submission_id = ? AND owner_id = ? AND sender = ? AND request_id = ?`)
          .get(...thread, side, requestId);
        if (existing) return existing.body === body && existing.status === status
          ? { message: existing, status: current.status } : { conflict: true };
        if (!isAdmin && !db.prepare(`SELECT 1 FROM submission_replies
          WHERE kind = ? AND submission_id = ? AND owner_id = ? AND sender = 'admin' LIMIT 1`).get(...thread)) {
          return { waiting: true };
        }
        const message = db.prepare(`INSERT INTO submission_replies(kind, submission_id, owner_id, sender, body, status, request_id)
          VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id, sender, body, status, created_at`)
          .get(...thread, side, body, status, requestId);
        if (status !== null) db.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).run(status, id);
        return { message, status: status ?? current.status, created: true };
      });
      const result = send.immediate();
      if (result.removed) return res.status(404).json({ error: 'Kiriman tidak ditemukan.' });
      if (result.waiting) return res.status(409).json({ error: 'Tunggu balasan admin sebelum mengirim pesan.' });
      if (result.conflict) return res.status(409).json({ error: 'ID pengiriman sudah digunakan.' });
      res.status(result.created ? 201 : 200).json({ message: result.message, status: result.status });
    }));
  }
}
