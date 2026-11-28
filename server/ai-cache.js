const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 1000;

/**
 * Two-tier AI answer cache: fast in-memory Map (L1) backed by SQLite in state.db (L2).
 * Implements the Map-compatible interface expected by registerAskAi (get, set, delete, clear, size).
 */
export function createAiCache({
  getStateDb,
  ttlMs = DEFAULT_TTL_MS,
  maxEntries = DEFAULT_MAX_ENTRIES,
  memoryLimit = 100,
} = {}) {
  const memory = new Map();
  let schemaReadyForDb = null;

  const ensureTable = () => {
    const db = getStateDb?.();
    if (!db) return null;
    if (schemaReadyForDb !== db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS ai_answer_cache (
          cache_key TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ai_answer_cache_created ON ai_answer_cache(created_at);
      `);
      schemaReadyForDb = db;
    }
    return db;
  };

  const setMemory = (key, entry) => {
    if (memory.has(key)) memory.delete(key);
    memory.set(key, entry);
    if (memory.size > memoryLimit) memory.delete(memory.keys().next().value);
  };

  return {
    ttlMs,
    get size() {
      return memory.size;
    },
    get(key) {
      const now = Date.now();
      const mem = memory.get(key);
      if (mem) {
        if (now - mem.createdAt < ttlMs) return mem;
        memory.delete(key);
      }
      try {
        const db = ensureTable();
        if (!db) return undefined;
        const row = db
          .prepare('SELECT payload_json, created_at FROM ai_answer_cache WHERE cache_key = ?')
          .get(key);
        if (!row) return undefined;
        if (now - row.created_at >= ttlMs) {
          db.prepare('DELETE FROM ai_answer_cache WHERE cache_key = ?').run(key);
          return undefined;
        }
        const entry = { createdAt: row.created_at, payload: JSON.parse(row.payload_json) };
        setMemory(key, entry);
        return entry;
      } catch {
        return undefined;
      }
    },
    set(key, entry) {
      if (!entry || typeof entry !== 'object') return this;
      const createdAt = Number.isFinite(entry.createdAt) ? entry.createdAt : Date.now();
      const normalized = { createdAt, payload: entry.payload };
      setMemory(key, normalized);
      try {
        const db = ensureTable();
        if (!db) return this;
        db.prepare(
          'INSERT INTO ai_answer_cache(cache_key, payload_json, created_at) VALUES(?, ?, ?) ' +
          'ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, created_at = excluded.created_at'
        ).run(key, JSON.stringify(normalized.payload), createdAt);
        const count = db.prepare('SELECT COUNT(*) AS c FROM ai_answer_cache').get()?.c || 0;
        if (count > maxEntries) {
          db.prepare(
            'DELETE FROM ai_answer_cache WHERE cache_key IN (' +
            'SELECT cache_key FROM ai_answer_cache ORDER BY created_at ASC LIMIT ?' +
            ')'
          ).run(count - maxEntries);
        }
      } catch {
        /* Persistence failure must never break an AI response. */
      }
      return this;
    },
    delete(key) {
      const had = memory.delete(key);
      try {
        const db = ensureTable();
        if (db) db.prepare('DELETE FROM ai_answer_cache WHERE cache_key = ?').run(key);
      } catch {
        /* Ignore storage errors on cache invalidation. */
      }
      return had;
    },
    clear() {
      memory.clear();
      try {
        const db = ensureTable();
        if (db) db.prepare('DELETE FROM ai_answer_cache').run();
      } catch {
        /* Ignore storage errors on cache clear. */
      }
    },
  };
}
