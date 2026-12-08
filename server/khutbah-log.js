export function ensureKhutbahLogSchema(db) {
  db?.exec(`CREATE TABLE IF NOT EXISTS khutbah_logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    theme TEXT,
    khutbah_type TEXT,
    language TEXT,
    provider TEXT,
    model TEXT,
    status TEXT NOT NULL,
    reason TEXT,
    meta_json TEXT,
    user_id INTEGER,
    ip TEXT,
    user_agent TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS khutbah_logs_created ON khutbah_logs(created_at);`);
}

export function recordKhutbahLog(getStateDb, req, entry) {
  try {
    const db = typeof getStateDb === 'function' ? getStateDb() : getStateDb;
    if (!db) return;
    ensureKhutbahLogSchema(db);
    db.prepare(`INSERT INTO khutbah_logs(action,theme,khutbah_type,language,provider,model,status,reason,meta_json,user_id,ip,user_agent)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      entry.action || 'compose',
      entry.theme ?? null,
      entry.khutbahType ?? null,
      entry.language ?? null,
      entry.provider ?? null,
      entry.model ?? null,
      entry.status || 'success',
      entry.reason ? String(entry.reason).slice(0, 1000) : null,
      entry.meta ? JSON.stringify(entry.meta) : null,
      entry.userId ?? req?.authUserId ?? req?.user?.id ?? null,
      req?.ip || null,
      req?.headers?.['user-agent'] || ''
    );
  } catch { /* Logging never blocks the main request. */ }
}
