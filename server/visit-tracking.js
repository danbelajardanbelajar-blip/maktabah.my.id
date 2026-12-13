export function ensureVisitTrackingSchema(db) {
  // Keep historical records; only new client events carry a deduplication ID.
  if (!db.prepare('PRAGMA table_info(visit_logs)').all().some(column => column.name === 'event_id')) db.exec('ALTER TABLE visit_logs ADD COLUMN event_id TEXT');
  if (!db.prepare('PRAGMA table_info(visit_logs)').all().some(column => column.name === 'user_id')) db.exec('ALTER TABLE visit_logs ADD COLUMN user_id INTEGER');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS visit_logs_event_id ON visit_logs(event_id) WHERE event_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS site_action_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE NOT NULL, action TEXT NOT NULL,
      path TEXT NOT NULL, target TEXT, meta_json TEXT, ip TEXT, user_agent TEXT, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);
  const actionCols = new Set(db.prepare('PRAGMA table_info(site_action_logs)').all().map(column => column.name));
  if (!actionCols.has('user_id')) db.exec('ALTER TABLE site_action_logs ADD COLUMN user_id INTEGER');
  if (!actionCols.has('target')) db.exec('ALTER TABLE site_action_logs ADD COLUMN target TEXT');
  if (!actionCols.has('meta_json')) db.exec('ALTER TABLE site_action_logs ADD COLUMN meta_json TEXT');
}

export function registerVisitTracking(app,{getStateDb}) {
  const record = kind => (req,res) => {
    res.set('Cache-Control','no-store');
    if (req.isAdminActivity) return res.json({success:true,skipped:true});
    const {event_id,path,action,target,meta} = req.body || {};
    if (typeof path !== 'string' || !path.trim() || path.length > 2000 || [...path].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
      || event_id !== undefined && (typeof event_id !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(event_id))) return res.status(400).json({error:'Data kunjungan tidak valid.'});
    // Never include administrator navigation or clicks in public totals, even before login.
    if (/^(?:#?\/)?admin(?:[/?#]|$)/i.test(path.trim())) return res.json({success:true,skipped:true});
    let cleanTarget = null, metaJson = null;
    if (kind === 'action') {
      const isQris = ['qris_view','qris_download'].includes(action) && path === '/donasi/qris';
      const isClick = action === 'click';
      if (!event_id || (!isQris && !isClick)) return res.status(400).json({error:'Aktivitas tidak valid.'});
      if (isClick) {
        if (typeof target !== 'string' || !target.trim() || target.length > 500 || [...target].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
          return res.status(400).json({error:'Target klik tidak valid.'});
        }
        cleanTarget = target.trim().slice(0, 500);
        if (meta !== undefined && meta !== null) {
          if (typeof meta !== 'object' || Array.isArray(meta)) return res.status(400).json({error:'Metadata klik tidak valid.'});
          const serialized = JSON.stringify(meta);
          if (serialized.length > 2000) return res.status(400).json({error:'Metadata klik terlalu panjang.'});
          metaJson = serialized;
        }
      }
    }
    try {
      const db = getStateDb();
      if (!db) return res.status(503).json({error:'Pencatatan belum tersedia.'});
      const uid = req.authUserId || null;
      const result = kind === 'action'
        ? db.prepare('INSERT INTO site_action_logs(event_id,action,path,target,meta_json,ip,user_agent,user_id) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING').run(event_id,action,path,cleanTarget,metaJson,req.ip,req.headers['user-agent'] || '',uid)
        : db.prepare('INSERT INTO visit_logs(event_id,path,ip,user_agent,user_id) VALUES(?,?,?,?,?) ON CONFLICT(event_id) WHERE event_id IS NOT NULL DO NOTHING').run(event_id || null,path,req.ip,req.headers['user-agent'] || '',uid);
      res.json({success:true,duplicate:result.changes === 0});
    } catch { res.status(503).json({error:'Pencatatan belum tersedia. Silakan coba lagi.'}); }
  };
  app.post('/api/log/visit',record('visit'));
  app.post('/api/log/site-action',record('action'));
}
