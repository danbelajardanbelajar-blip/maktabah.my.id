import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { decodeHtmlEntities } from './nu-online.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_CONTENT_DB_PATH = path.join(__dirname, '..', 'dev-data', 'dsn-mui-content.db');

const FATWA_LIST_BASE = 'https://dsnmui.or.id/kategori/fatwa/';
const USER_AGENT = 'Maktabah-DSN-MUI-Sync/1.0 (+https://maktab.my.id)';
const DEFAULT_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_PAGES_GUARD = 100;

function stripHtmlTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLeadingNumber(numberText) {
  const match = String(numberText || '').match(/^\s*(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function parseFatwaYear(numberText) {
  const match = String(numberText || '').match(/(\d{4})\s*$/);
  return match ? Number.parseInt(match[1], 10) : null;
}

function normalizeExternalUrl(rawUrl) {
  const decoded = decodeHtmlEntities(String(rawUrl || '').trim());
  if (!decoded) return '';
  try {
    const parsed = new URL(decoded);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Parses one HTML page from https://dsnmui.or.id/kategori/fatwa/ (or /page/N/).
 * Returns `{ items, maxPage }`.
 */
export function parseDsnMuiFatwaPageHtml(html, page = 1) {
  const source = String(html || '');
  const pageNumbers = [...source.matchAll(/\/kategori\/fatwa\/page\/(\d+)\//gi)].map(m => Number.parseInt(m[1], 10));
  const maxPage = Math.min(MAX_PAGES_GUARD, Math.max(1, page, ...pageNumbers.filter(Number.isFinite)));

  const tables = source.match(/<table[\s\S]*?<\/table>/gi) || [];
  const targetTable = tables.find(t => /nomor\s+fatwa/i.test(t) || /drive\.google\.com/i.test(t)) || tables[0] || '';
  if (!targetTable) return { items: [], maxPage };

  const rows = targetTable.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  const items = [];
  for (const row of rows) {
    if (/<th\b/i.test(row) && !/<td\b/i.test(row)) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (cells.length < 3) continue;

    const numberText = stripHtmlTags(cells[0]);
    const title = stripHtmlTags(cells[1]);
    const hrefMatch = cells[2].match(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i);
    const pdfUrl = normalizeExternalUrl(hrefMatch?.[1] || '');
    if (!numberText || !title || !pdfUrl) continue;

    items.push({
      numberText,
      numberNum: parseLeadingNumber(numberText),
      year: parseFatwaYear(numberText),
      title,
      pdfUrl,
      sourcePage: page,
    });
  }

  return { items, maxPage };
}

export function ensureDsnMuiSchema(stateDb) {
  stateDb.exec(`
    CREATE TABLE IF NOT EXISTS dsn_mui_fatwas (
      number_text TEXT PRIMARY KEY,
      number_num INTEGER NOT NULL DEFAULT 0,
      year INTEGER,
      title TEXT NOT NULL,
      pdf_url TEXT NOT NULL,
      source_page INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dsn_mui_fatwas_num ON dsn_mui_fatwas(number_num DESC, number_text DESC);
    CREATE TABLE IF NOT EXISTS dsn_mui_sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);
}

function getMeta(stateDb, key) {
  const row = stateDb.prepare('SELECT value FROM dsn_mui_sync_meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setMeta(stateDb, key, value) {
  stateDb.prepare(`
    INSERT INTO dsn_mui_sync_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value == null ? null : String(value));
}

async function fetchFatwaPage(page, fetchImpl) {
  const url = page <= 1 ? FATWA_LIST_BASE : `${FATWA_LIST_BASE}page/${page}/`;
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Gagal mengambil halaman fatwa DSN-MUI (${page}): HTTP ${res.status}`);
  }
  return res.text();
}

export async function syncDsnMuiFatwas(stateDb, { fetchImpl = fetch } = {}) {
  ensureDsnMuiSchema(stateDb);
  const firstHtml = await fetchFatwaPage(1, fetchImpl);
  const firstParsed = parseDsnMuiFatwaPageHtml(firstHtml, 1);
  const allItems = [...firstParsed.items];

  const maxPage = firstParsed.maxPage;
  const pageBatchSize = 4;
  for (let start = 2; start <= maxPage; start += pageBatchSize) {
    const pages = [];
    for (let p = start; p < start + pageBatchSize && p <= maxPage; p++) {
      pages.push(p);
    }
    const batchResults = await Promise.all(
      pages.map(async p => {
        const html = await fetchFatwaPage(p, fetchImpl);
        return parseDsnMuiFatwaPageHtml(html, p).items;
      })
    );
    for (const items of batchResults) {
      allItems.push(...items);
    }
  }

  const deduped = new Map();
  for (const item of allItems) {
    if (!deduped.has(item.numberText)) {
      deduped.set(item.numberText, item);
    }
  }
  const uniqueItems = [...deduped.values()];
  if (uniqueItems.length === 0) {
    throw new Error('Sinkronisasi DSN-MUI tidak menemukan data fatwa pada halaman sumber.');
  }

  const nowIso = new Date().toISOString();
  const upsert = stateDb.prepare(`
    INSERT INTO dsn_mui_fatwas (number_text, number_num, year, title, pdf_url, source_page, updated_at)
    VALUES (@numberText, @numberNum, @year, @title, @pdfUrl, @sourcePage, @updatedAt)
    ON CONFLICT(number_text) DO UPDATE SET
      number_num = excluded.number_num,
      year = excluded.year,
      title = excluded.title,
      pdf_url = excluded.pdf_url,
      source_page = excluded.source_page,
      updated_at = excluded.updated_at
  `);

  const tx = stateDb.transaction(() => {
    const keepKeys = new Set(uniqueItems.map(i => i.numberText));
    for (const item of uniqueItems) {
      upsert.run({ ...item, updatedAt: nowIso });
    }
    const existingRows = stateDb.prepare('SELECT number_text FROM dsn_mui_fatwas').all();
    const remove = stateDb.prepare('DELETE FROM dsn_mui_fatwas WHERE number_text = ?');
    for (const row of existingRows) {
      if (!keepKeys.has(row.number_text)) {
        remove.run(row.number_text);
      }
    }
    setMeta(stateDb, 'last_sync_at', nowIso);
    setMeta(stateDb, 'last_count', String(uniqueItems.length));
    setMeta(stateDb, 'last_error', '');
  });
  tx();

  return { count: uniqueItems.length, syncedAt: nowIso };
}

function buildFtsMatchQuery(tokens) {
  const parts = tokens
    .map(t => t.replace(/[^\p{L}\p{N}_-]+/gu, '').trim())
    .filter(Boolean)
    .map(t => `"${t}"`);
  return parts.join(' AND ');
}

function queryContentMatches(contentDb, tokens) {
  const matches = new Map();
  if (!contentDb || !tokens.length) return matches;

  const ftsQuery = buildFtsMatchQuery(tokens);
  if (!ftsQuery) return matches;

  try {
    const rows = contentDb.prepare(`
      SELECT
        number_text,
        page_num,
        snippet(dsn_mui_pages_fts, 2, '[[', ']]', '...', 22) AS snippet,
        bm25(dsn_mui_pages_fts) AS rank
      FROM dsn_mui_pages_fts
      WHERE dsn_mui_pages_fts MATCH ?
      ORDER BY rank ASC, page_num ASC
    `).all(ftsQuery);

    for (const row of rows) {
      const existing = matches.get(row.number_text);
      if (!existing) {
        matches.set(row.number_text, {
          matchPage: Number(row.page_num) || 1,
          snippet: row.snippet || '',
          matchCount: 1,
          rank: Number(row.rank) || 0,
        });
      } else {
        existing.matchCount += 1;
      }
    }
  } catch {
    // Non-fatal if FTS table is missing or query syntax fails
  }
  return matches;
}

function matchesMetadataTokens(row, tokens) {
  if (!tokens.length) return true;
  const haystack = `${row.number_text} ${row.title}`.toLowerCase();
  return tokens.every(token => {
    if (/^\d+$/.test(token)) {
      return row.number_num === Number.parseInt(token, 10) || haystack.includes(token);
    }
    return haystack.includes(token);
  });
}

export function searchDsnMuiFatwas(stateDb, { query = '', page = 1, limit = 50, contentDb = null } = {}) {
  ensureDsnMuiSchema(stateDb);
  const safePage = Math.max(1, Number.parseInt(String(page), 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 50));
  const offset = (safePage - 1) * safeLimit;
  const trimmed = String(query || '').trim();
  const lowerQuery = trimmed.toLowerCase();
  const tokens = lowerQuery.split(/\s+/).filter(Boolean);

  const allFatwas = stateDb.prepare(`
    SELECT number_text, number_num, year, title, pdf_url, source_page, updated_at
    FROM dsn_mui_fatwas
    ORDER BY number_num DESC, number_text DESC
  `).all();

  if (tokens.length === 0) {
    const sliced = allFatwas.slice(offset, offset + safeLimit);
    return {
      data: sliced,
      total: allFatwas.length,
      page: safePage,
      limit: safeLimit,
      lastSyncedAt: getMeta(stateDb, 'last_sync_at'),
      fullTextIndexed: Boolean(contentDb),
    };
  }

  const contentMatches = queryContentMatches(contentDb, tokens);
  const numericExact = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : null;

  const matched = [];
  for (const row of allFatwas) {
    const metaHit = matchesMetadataTokens(row, tokens);
    const contentHit = contentMatches.get(row.number_text);
    if (!metaHit && !contentHit) continue;

    let priority = 3;
    if (numericExact !== null && row.number_num === numericExact) {
      priority = 0;
    } else if (metaHit && row.title.toLowerCase().includes(lowerQuery)) {
      priority = 1;
    } else if (metaHit) {
      priority = 2;
    }

    matched.push({
      row: {
        ...row,
        match_snippet: contentHit?.snippet || null,
        match_page: contentHit?.matchPage || null,
        match_pages_count: contentHit?.matchCount || 0,
      },
      priority,
      matchCount: contentHit?.matchCount || 0,
      rank: contentHit?.rank ?? 0,
    });
  }

  matched.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.priority === 3) {
      if (b.matchCount !== a.matchCount) return b.matchCount - a.matchCount;
      if (a.rank !== b.rank) return a.rank - b.rank;
    }
    if (b.row.number_num !== a.row.number_num) return b.row.number_num - a.row.number_num;
    return b.row.number_text.localeCompare(a.row.number_text);
  });

  const data = matched.slice(offset, offset + safeLimit).map(item => item.row);
  return {
    data,
    total: matched.length,
    page: safePage,
    limit: safeLimit,
    lastSyncedAt: getMeta(stateDb, 'last_sync_at'),
    fullTextIndexed: Boolean(contentDb),
  };
}

export function createContentDbReader(contentDbPath = DEFAULT_CONTENT_DB_PATH) {
  let cachedDb = null;
  let cachedMtimeMs = 0;

  return () => {
    try {
      if (!contentDbPath || !fs.existsSync(contentDbPath)) {
        if (cachedDb) {
          cachedDb.close();
          cachedDb = null;
          cachedMtimeMs = 0;
        }
        return null;
      }
      const stat = fs.statSync(contentDbPath);
      if (cachedDb && cachedMtimeMs === stat.mtimeMs) {
        return cachedDb;
      }
      if (cachedDb) {
        cachedDb.close();
        cachedDb = null;
      }
      cachedDb = new Database(contentDbPath, { readonly: true, fileMustExist: true });
      cachedMtimeMs = stat.mtimeMs;
      return cachedDb;
    } catch {
      return null;
    }
  };
}

export function createDsnMuiService({ getStateDb, syncIntervalMs = DEFAULT_SYNC_INTERVAL_MS, fetchImpl = fetch } = {}) {
  let inFlightSync = null;

  const isStale = stateDb => {
    const lastSyncAt = getMeta(stateDb, 'last_sync_at');
    if (!lastSyncAt) return true;
    const ts = Date.parse(lastSyncAt);
    if (!Number.isFinite(ts)) return true;
    return Date.now() - ts >= syncIntervalMs;
  };

  const countRows = stateDb => {
    const row = stateDb.prepare('SELECT COUNT(*) AS total FROM dsn_mui_fatwas').get();
    return Number(row?.total || 0);
  };

  const triggerSync = async () => {
    const stateDb = getStateDb?.();
    if (!stateDb) return null;
    ensureDsnMuiSchema(stateDb);
    if (inFlightSync) return inFlightSync;
    inFlightSync = (async () => {
      try {
        return await syncDsnMuiFatwas(stateDb, { fetchImpl });
      } catch (err) {
        try {
          setMeta(stateDb, 'last_error', err?.message || String(err));
        } catch {
          // Ignore meta write failure if DB is closing.
        }
        throw err;
      } finally {
        inFlightSync = null;
      }
    })();
    return inFlightSync;
  };

  const ensureSyncedForQuery = async () => {
    const stateDb = getStateDb?.();
    if (!stateDb) throw new Error('State database belum siap.');
    ensureDsnMuiSchema(stateDb);
    const existingCount = countRows(stateDb);
    if (existingCount === 0) {
      await triggerSync();
    } else if (isStale(stateDb)) {
      void triggerSync().catch(() => {});
    }
    return stateDb;
  };

  const startDailySchedule = () => {
    const initialTimer = setTimeout(() => {
      const stateDb = getStateDb?.();
      if (!stateDb) return;
      ensureDsnMuiSchema(stateDb);
      if (countRows(stateDb) === 0 || isStale(stateDb)) {
        void triggerSync().catch(() => {});
      }
    }, 5000);
    initialTimer.unref?.();

    const interval = setInterval(() => {
      const stateDb = getStateDb?.();
      if (!stateDb) return;
      ensureDsnMuiSchema(stateDb);
      if (isStale(stateDb)) {
        void triggerSync().catch(() => {});
      }
    }, syncIntervalMs);
    interval.unref?.();

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  };

  return {
    triggerSync,
    ensureSyncedForQuery,
    startDailySchedule,
  };
}

export function registerDsnMui(
  app,
  { getStateDb, getContentDb, contentDbPath = DEFAULT_CONTENT_DB_PATH, syncIntervalMs = DEFAULT_SYNC_INTERVAL_MS, fetchImpl = fetch } = {}
) {
  const service = createDsnMuiService({ getStateDb, syncIntervalMs, fetchImpl });
  const resolveContentDb = getContentDb || createContentDbReader(contentDbPath);

  app.get('/api/search_dsn_mui', async (req, res) => {
    try {
      const stateDb = await service.ensureSyncedForQuery();
      const contentDb = resolveContentDb();
      const q = String(req.query.q || '');
      const page = req.query.page || 1;
      const limit = req.query.limit || 50;
      const result = searchDsnMuiFatwas(stateDb, { query: q, page, limit, contentDb });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message || 'Gagal mencari fatwa DSN-MUI.' });
    }
  });

  return service;
}
