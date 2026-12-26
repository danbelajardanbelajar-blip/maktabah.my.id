import {ensureVisitTrackingSchema,registerVisitTracking} from './visit-tracking.js';
import {readSearchScope,searchScopeSql,registerSearchScope,scopedBooksSql} from './search-scope.js';
import {addSearchResultCategories} from './search-result-categories.js';
import {registerRowaBrowser} from './rowa-browse.js';
import {registerRowaMentions} from './rowa-mentions.js';
import {registerHadithSearch} from './hadith-search.js';
import {registerBookSearch} from './book-search.js';
import {registerReaderPages} from './reader-pages.js';
import {registerReaderNotes} from './reader-notes.js';
import {registerMatnSharh} from './matn-sharh.js';
import {registerHadithBooks} from './hadith-books.js';
import {registerCompactTransfer} from './compact-transfer.js';
import express from 'express';
import crypto from 'crypto';
import cors from 'cors';
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';


import { generateBookDocx } from './word-export.js';
import { generateBookHtmlPdf } from './pdf-export.js';
import 'dotenv/config';
import { registerBookTransfer, categoryCatalogueSql } from './book-transfer.js';
import { registerAndroidCompatApi } from './android-compat-api.js';
import { registerManualBook, updateManualBook } from './manual-book.js';
import { registerNuOnline } from './nu-online.js';
import { registerDsnMui } from './dsn-mui.js';
import { registerLargeTransfer } from './large-transfer.js';
import { registerBookDeletion } from './book-deletion.js';
import { registerAskAi } from './ask-ai.js';
import { registerKhutbahLibrary } from './khutbah-library.js';
import { createIsolatedAskHandler } from './ai-isolation.js';
import { createAiCache } from './ai-cache.js';
import { registerSearchSuggestions } from './search-suggestions.js';
import { registerSearchAutocomplete } from './search-autocomplete.js';
import {createLibraryActivity,registerLibraryActivity} from './library-activity.js';
import {invalidateAiBookPolicy} from './ai-book-policy.js';
import {adminActivityIdentity,setAdminActivityCookie} from './admin-log-identity.js';
import {registerAdminLogs,TODAY_WIB_START} from './admin-logs.js';
import {ensureKhutbahLogSchema} from './khutbah-log.js';
import {registerMessages} from './messages.js';
import { categoryBooks } from './catalogue.js';
import { staticCacheControl } from './static-cache.js';
import { registerSeoFoundation } from './seo-foundation.js';
import { createBookSeoService, registerBookSeoRoutes } from './seo-books.js';
import { registerDirectorySeoRoutes } from './seo-directory.js';
import { registerSearchSeoRoutes } from './seo-search.js';
import { registerSitemapRoutes } from './seo-sitemap.js';
import { registerShortBookReview } from './short-book-review.js';
import { searchRowa } from './rowa-search.js';
import { searchPagesOffThread, SEARCH_COUNT_CAP, MAX_SEARCH_BOOKS } from './text-search.js';
import { ensureSearchPolicySchema, syncMetadataExclusions, startSearchPolicyScan, searchPolicyScanStatus, forgetSearchPolicyBook, getExcludedBookIds } from './search-policy.js';
import { withRowaSources } from './rowa-codes.js';
import { createRowaStore, registerRowaDatabase } from './rowa-database.js';
import {createAuthorStore,registerAuthorTransfer} from './author-store.js';
import {createAuthorService,registerAuthors} from './authors.js';
import { ensureGoogleAuthSchema, registerGoogleAuth } from './google-auth.js';
import { registerAdminUsers } from './admin-users.js';
import { mergeCategories } from './category-merge.js';
import { registerBookSubmissions } from './book-submissions.js';
import { registerSubmissionConversations, submissionAdminColumns, submissionPage } from './submission-conversations.js';
import { ensureQaSchema, startQaScan, forgetQaBook, registerQaIndex } from './qa-index.js';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logPath = path.join(__dirname, '..', 'cpanel_error.log');

process.on('uncaughtException', (err) => {
    try { fs.appendFileSync(logPath, new Date().toISOString() + ' uncaughtException: ' + (err.stack || err) + '\n'); } catch(e) {}
});
process.on('unhandledRejection', (reason, promise) => {
    try { fs.appendFileSync(logPath, new Date().toISOString() + ' unhandledRejection: ' + (reason && reason.stack ? reason.stack : reason) + '\n'); } catch(e) {}
});

const stripHarakat = (text) => text ? text.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]/g, '') : '';

const generateWordVariations = (word) => {
    if (!word) return [''];
    const chars = word.split('');
    const alefs = ['ا', 'أ', 'إ', 'آ'];
    const ya = ['ي', 'ى'];
    const ha = ['ه', 'ة'];
    
    let current = [''];
    for (let i = 0; i < chars.length; i++) {
        let c = chars[i];
        let options = [c];
        if (alefs.includes(c)) options = alefs;
        else if (i === chars.length - 1) {
            if (ya.includes(c)) options = ya;
            else if (ha.includes(c)) options = ha;
        }
        
        let next = [];
        for (let prefix of current) {
            for (let opt of options) {
                next.push(prefix + opt);
            }
        }
        current = next;
    }
    return current;
};

const buildFtsMatch = (query) => {
    const cleanQuery = stripHarakat(query);
    const isQuoted = cleanQuery.includes('"');
    const safeQuery = cleanQuery.replace(/"/g, '');
    const words = safeQuery.split(/\s+/).filter(w => w.length > 0);
    
    if (words.length === 0) return { exactPhrase: '', andMatch: '', cleanQuery };

    const getPhraseVariations = (wordsArr) => {
        let current = [''];
        for (let word of wordsArr) {
            const vars = generateWordVariations(word);
            let next = [];
            for (let prefix of current) {
                for (let v of vars) {
                    next.push(prefix ? prefix + ' ' + v : v);
                }
            }
            current = next;
            if (current.length > 128) return []; // Fallback jika terlalu banyak kombinasi
        }
        return current;
    };

    let exactPhrase = '';
    let andMatch = '';

    if (isQuoted || words.length === 1) {
        const phrases = getPhraseVariations(words);
        if (phrases.length > 0) {
            exactPhrase = '(' + phrases.map(p => '"' + p + '"').join(' OR ') + ')';
        } else {
            exactPhrase = '"' + safeQuery + '"';
        }
    } else {
        const phrases = getPhraseVariations(words);
        if (phrases.length > 0 && phrases.length <= 64) {
            exactPhrase = '(' + phrases.map(p => '"' + p + '"').join(' OR ') + ')';
        } else {
            exactPhrase = '"' + safeQuery + '"';
        }

        const andParts = words.map(w => {
            const vars = generateWordVariations(w);
            return '(' + vars.map(v => '"' + v + '"').join(' OR ') + ')';
        });
        andMatch = '(' + andParts.join(' AND ') + ') NOT ' + exactPhrase;
    }
    
    return { exactPhrase, andMatch, cleanQuery };
};

const buildLikeMatch = (query) => {
    let clean = stripHarakat(query);
    clean = clean.replace(/[اأإآ]/g, '_');
    clean = clean.replace(/[يى](?=\s|$)/g, '_');
    clean = clean.replace(/[هة](?=\s|$)/g, '_');
    return clean;
};
const app = express();
app.set('trust proxy', true);
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

let db;
let stateDb;
const localExportMode = process.env.LOCAL_EXPORT_MODE === '1';
const transferRuntime = { importing: false };
app.use((req, res, next) => {
  if (localExportMode && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    && !['/api/rowa/mentions', '/api/admin/login', '/api/admin/logout', '/api/auth/google', '/api/auth/app-exchange', '/api/auth/logout', '/api/user/opened-books', '/api/admin/books/export', '/api/admin/large-transfer/export', '/api/admin/compact/export', '/api/log/visit', '/api/log/site-action', '/api/log/download', '/api/admin/categories/merge', '/api/admin/books/bulk-move'].includes(req.path)
    && !req.path.startsWith('/api/log/library/')
    && !req.path.startsWith('/api/admin/category')
    && !req.path.startsWith('/api/admin/rowa-database/')
    && !req.path.startsWith('/api/admin/authors-database/')
    && req.path!=='/api/admin/authors/decision') {
    return res.status(403).json({ error: 'Versi lokal ini untuk membaca dan export. Import dan perubahan data dilakukan di web online.' });
  }
  if((transferRuntime.compactSession || transferRuntime.compactExport) && !['GET','HEAD','OPTIONS'].includes(req.method) && !req.path.startsWith('/api/admin/compact/') && !['/api/admin/login','/api/admin/logout','/api/ask','/api/log/visit','/api/log/site-action','/api/log/download'].includes(req.path)){
    return res.status(409).json({error:transferRuntime.compactExport?'Export hemat ruang sedang berjalan. Tunggu selesai sebelum mengubah database.':'Import bertahap belum selesai. Lanjutkan atau akhiri sesi pada Import / Export sebelum mengubah database.'});
  }
  if ((transferRuntime.importing || transferRuntime.deleting) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !['/api/admin/login', '/api/admin/logout'].includes(req.path)) {
    return res.status(409).json({ error: 'Import atau penghapusan sedang berjalan. Tunggu selesai sebelum mengubah data.' });
  }
  next();
});
// Gunakan variabel environment DB_PATH, atau fallback ke alamat PC
// Cari database secara berurutan
let dbError = null;
let dbPath = process.env.DB_PATH;
const rootDir = path.join(__dirname, '..');
if (!dbPath) {
  const path3 = path.join(rootDir, 'maktabah3.db');
  const path1 = path.join(rootDir, 'maktabah.db');
  if (fs.existsSync(path3)) {
    dbPath = path3;
  } else if (fs.existsSync(path1)) {
    dbPath = path1;
  } else {
    dbPath = path1;
  }
}

// Path untuk database tambahan
const tambDbPath = process.env.TAMBAHAN_DB_PATH || path.join(rootDir, 'maktabah_tambahan.db');
const tafsirDbPath = process.env.TAFSIR_DB_PATH || path.join(rootDir, 'tafsir_relasi.db');

// Flag keberadaan database tambahan
let hasTambahan = false;
let hasTambahanAuthors = false;
let hasTafsir = false;

// Cache untuk query AI
const askCache = createAiCache({ getStateDb: () => stateDb });
let invalidateHadithIndex=()=>{};
let invalidateBookSearch=()=>{};
let invalidateMatnSharh=()=>{};
let invalidateBookSeo=()=>{};
let invalidateDirectorySeo=()=>{};
let invalidateSitemapSeo=()=>{};
let invalidateShortBookReview=()=>{};
const invalidateLibraryCache=()=>{askCache.clear();invalidateAiBookPolicy(db);invalidateHadithIndex();invalidateBookSearch();invalidateMatnSharh();invalidateBookSeo();invalidateDirectorySeo();invalidateSitemapSeo();invalidateShortBookReview();scheduleSearchPolicyScan();};
// Search policy (search-policy.js): a background worker decides every book new, changed or decided under an older
// policy version. Runs shortly after start, a minute after library changes, and every 6 hours as a safety net;
// it waits while an import, deletion or compact transfer is running.
let searchPolicyTimer=null;
function scheduleSearchPolicyScan(delay=60000){
  clearTimeout(searchPolicyTimer);
  searchPolicyTimer=setTimeout(()=>{
    if(!db||!stateDb)return;
    if(transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession)return scheduleSearchPolicyScan(10*60000);
    startSearchPolicyScan(db,stateDb,{hasTambahan})
      .then(r=>console.log(`Search policy: ${r.scanned} kitab diperiksa, ${r.excluded} diblokir (${r.version}).`))
      .catch(e=>{console.error('Gagal pemindaian search policy:',e.message);scheduleSearchPolicyScan(30*60000);})
      .finally(runQaScan);
  },delay);
  searchPolicyTimer.unref?.();
}
setInterval(()=>scheduleSearchPolicyScan(0),6*60*60*1000).unref();
// Tanya Jawab index (qa-index.js): runs right after each search policy scan, so the two library-wide scans never
// read the disk at the same time; it also skips while an import, deletion or compact transfer is running.
function runQaScan(){
  if(!db||!stateDb||transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession)return;
  startQaScan(db,stateDb,{hasTambahan})
    .then(r=>console.log(`Tanya Jawab: ${r.scanned} kitab diperiksa, ${r.found} memuat tanya jawab (${r.version}).`))
    .catch(e=>console.error('Gagal pemindaian Tanya Jawab:',e.message));
}
const forgetPolicyBook=(state,bookId)=>{forgetSearchPolicyBook(state,bookId);forgetQaBook(state,bookId);};

try {
  if (fs.existsSync(dbPath)) {
    db = new Database(dbPath, { fileMustExist: true });
    stateDb = localExportMode ? new Database(path.join(rootDir, 'dev-data', 'local-web-state.db')) : db;
    if (localExportMode) {
      // query_only omitted to allow admin category merges
      stateDb.exec('CREATE TEMP TABLE categories (id INTEGER PRIMARY KEY, name TEXT)');
      const insert = stateDb.prepare('INSERT INTO temp.categories (id,name) VALUES (?,?)');
      stateDb.transaction(() => {
        for (const c of db.prepare('SELECT id,name FROM main.categories').all()) insert.run(c.id, c.name);
      })();
    }
    console.log("Database utama connected at:", dbPath);

    // === ATTACH DATABASE TAMBAHAN ===
    // Gunakan ATTACH agar query UNION ALL bisa berjalan dalam satu koneksi.
    // Database tambahan hanya dibaca (tidak ada INSERT/UPDATE/DELETE ke file ini).
    try {
      if (fs.existsSync(tambDbPath)) {
        // Escape single-quote di path untuk keamanan SQL
        const safeTambPath = tambDbPath.replace(/'/g, "''");
        db.exec(`ATTACH DATABASE '${safeTambPath}' AS tambahan`);
        hasTambahan = true;
        console.log("Database tambahan attached:", tambDbPath);

        // Cek apakah tabel authors ada di tambahan
        try {
          const row = db.prepare("SELECT name FROM tambahan.sqlite_master WHERE type='table' AND name='authors'").get();
          hasTambahanAuthors = !!row;
        } catch(e) {}
      } else {
        console.log("Database tambahan tidak ditemukan (opsional):", tambDbPath);
      }
    } catch(e) {
      console.error("Gagal attach maktabah_tambahan.db:", e.message);
    }

    try {
      if (fs.existsSync(tafsirDbPath)) {
        const safeTafsirPath = tafsirDbPath.replace(/'/g, "''");
        db.exec(`ATTACH DATABASE '${safeTafsirPath}' AS tafsir`);
        hasTafsir = true;
        console.log("Database tafsir attached:", tafsirDbPath);
      } else {
        console.log("Database tafsir tidak ditemukan (opsional):", tafsirDbPath);
      }
    } catch(e) {
      console.error("Gagal attach tafsir_relasi.db:", e.message);
    }
    
    // Bikin tabel log otomatis (HANYA di main database)
    try {
        stateDb.exec(`
          CREATE TABLE IF NOT EXISTS search_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            query TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS download_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book_id INTEGER,
            book_title TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS visit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS quran_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            surah_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS rowa_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            rowa_id INTEGER,
            rowa_name TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS ask_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            question TEXT NOT NULL,
            response TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS admin_tokens (
            token TEXT PRIMARY KEY,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS feedback (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            name TEXT,
            message TEXT NOT NULL,
            rating INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS book_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            name TEXT,
            book_title TEXT NOT NULL,
            book_author TEXT,
            category_id INTEGER,
            notes TEXT,
            status TEXT DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS book_submissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            name TEXT,
            book_title TEXT NOT NULL,
            book_author TEXT,
            category_id INTEGER,
            notes TEXT,
            file_name TEXT,
            file_path TEXT,
            file_type TEXT,
            status TEXT DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
        `);
        
        // Migrate logs to add ip, user_agent, and user_id if not exists
        const logTables = ['search_logs', 'download_logs', 'visit_logs', 'quran_logs', 'rowa_logs', 'ask_logs'];
        for (const tbl of logTables) {
            try { stateDb.exec(`ALTER TABLE ${tbl} ADD COLUMN ip TEXT;`); } catch(e) {}
            try { stateDb.exec(`ALTER TABLE ${tbl} ADD COLUMN user_agent TEXT;`); } catch(e) {}
            try { stateDb.exec(`ALTER TABLE ${tbl} ADD COLUMN user_id INTEGER;`); } catch(e) {}
        }
        ensureGoogleAuthSchema(stateDb);
        
        ensureVisitTrackingSchema(stateDb);
        try {stateDb.exec('ALTER TABLE search_logs ADD COLUMN result_count INTEGER');}catch{}
        try {stateDb.exec("ALTER TABLE search_logs ADD COLUMN mode TEXT DEFAULT 'text'");}catch{}

        // Migrate book_submissions to add file_type and submission_type
        try { stateDb.exec(`ALTER TABLE book_submissions ADD COLUMN file_type TEXT;`); } catch(e) {}
        try { stateDb.exec(`ALTER TABLE book_submissions ADD COLUMN submission_type TEXT DEFAULT 'kitab';`); } catch(e) {}

        try {
          ensureSearchPolicySchema(stateDb);
          ensureQaSchema(stateDb);
          syncMetadataExclusions(db, stateDb, { hasTambahan });
          scheduleSearchPolicyScan(5000);
        } catch(e) { console.error("Gagal inisialisasi search policy:", e.message); }
        
    } catch(e) { console.error("Gagal membuat tabel log:", e.message); }
  } else {
    console.log("Database not found at:", dbPath);
    dbError = 'Database file not found at: ' + dbPath;
  }
} catch (err) {
  dbError = err.message || String(err);
  console.error("Failed to connect to database:", err);
}

// === HELPER: Bangun SQL books_meta UNION ALL ===
// Digunakan di banyak query agar konsisten
function booksMeta() {
  if (hasTambahan) {
    return `(SELECT bkid, bk, cat, authno, inf, betaka FROM main.books_meta UNION ALL SELECT bkid, bk, cat, authno, inf, betaka FROM tambahan.books_meta)`;
  }
  return `main.books_meta`;
}

const libraryActivity = createLibraryActivity(() => stateDb);
app.use(adminActivityIdentity(()=>stateDb));
registerVisitTracking(app,{getStateDb:()=>stateDb});
registerLibraryActivity(app,{activity:libraryActivity,
  getBook:id=>db?.prepare(`SELECT bkid,bk FROM ${booksMeta()} WHERE bkid=? LIMIT 1`).get(id),
  isBusy:()=>Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession)});

function authorsUnion() {
  if (hasTambahan && hasTambahanAuthors) {
    return `(SELECT authid, auth, inf, HigriD, AD FROM main.authors UNION ALL SELECT authid, auth, inf, HigriD, AD FROM tambahan.authors)`;
  }
  return `main.authors`;
}

function pagesUnion() {
  if (hasTambahan) {
    return `(SELECT id, book_id, part, page, nass FROM main.pages UNION ALL SELECT id, book_id, part, page, nass FROM tambahan.pages)`;
  }
  return `main.pages`;
}

function titlesUnion() {
  if (hasTambahan) {
    return `(SELECT id, book_id, lvl, sub, tit FROM main.titles UNION ALL SELECT id, book_id, lvl, sub, tit FROM tambahan.titles)`;
  }
  return `main.titles`;
}

// === LOGGING ENDPOINTS ===
app.get('/api/local/status', (req, res) => {
  if (!localExportMode) return res.sendStatus(404);
  if (!db || !hasTambahan || !hasTafsir) return res.status(503).json({ error: dbError || 'Ketiga database sumber belum terhubung.' });
  res.json({ app: 'maktabah-local-export', readOnly: true, transferFormats:['parts-v1','sqlite-v1','json-v1'], features:['authors-v1','rowa-v1','hadith-books-v1','hadith-search-v2','rowa-mentions-v1','authors-initials-v1','rowa-browse-v1'], sources: [dbPath, tambDbPath, tafsirDbPath] });
});

app.get('/api/stats', (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
    try {
        // Hitung total kitab dari main + tambahan (jika ada)
        const totalBooks = db.prepare(`SELECT COUNT(bkid) as count FROM ${booksMeta()} b`).get().count;
        const totalCategories = db.prepare(`SELECT COUNT(id) as count FROM ${categoryCatalogueSql(hasTambahan)}`).get().count;
        let totalSearches = 0;
        try {
            totalSearches = stateDb.prepare("SELECT COUNT(id) as count FROM main.search_logs").get().count;
        } catch(e) { } // Table might not exist
        
        let totalVisits = 0;
        try {
            totalVisits = stateDb.prepare("SELECT COUNT(id) as count FROM main.visit_logs").get().count;
        } catch(e) {}
        let onlineUsers = Math.floor(Math.random() * 15) + 5;
        
        res.json({
            total_books: totalBooks,
            total_categories: totalCategories,
            total_searches: totalSearches,
            total_visits: totalVisits,
            online_users: onlineUsers
        });
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});


app.get('/api/recent-searches', (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
    try {
        const limit = parseInt(req.query.limit) || 10;
        const data = stateDb.prepare("SELECT query FROM search_logs WHERE length(trim(query)) >= 3 ORDER BY id DESC LIMIT 200").all();
        const unique = [];
        const result = [];
        for (const row of data) {
            const q = row.query.toLowerCase().trim();
            if (!unique.includes(q)) {
                unique.push(q);
                result.push({ query: row.query });
                if (result.length >= limit) break;
            }
        }
        res.json({ data: result });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/popular-searches', (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded' });
    try {
        const limit = parseInt(req.query.limit) || 10;
        const data = stateDb.prepare("SELECT query, COUNT(*) as count FROM search_logs WHERE length(trim(query)) >= 3 GROUP BY LOWER(trim(query)) ORDER BY count DESC LIMIT ?").all(limit);
        res.json({ data });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/popular-books', (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded' });
    try {
        const limit = parseInt(req.query.limit) || 10;
        // Kita anggap download_logs mewakili interaksi buku untuk saat ini
        // Cari dari visit_logs dan download_logs gabungan. Karena rumit, kita ambil dari visit_logs saja yang prefixnya /book/
        const data = stateDb.prepare(`
          SELECT bkid, bk, SUM(count) as count FROM (
            SELECT 
              CAST(SUBSTR(path, 7, INSTR(SUBSTR(path, 7), ' ') - 1) AS INTEGER) as bkid,
              SUBSTR(path, INSTR(path, ' - ') + 3) as bk,
              1 as count
            FROM visit_logs
            WHERE path LIKE '/book/%'

            UNION ALL

            SELECT 
              book_id as bkid,
              book_title as bk,
              1 as count
            FROM download_logs
            WHERE book_id IS NOT NULL
          )
          GROUP BY bkid
          ORDER BY count DESC
          LIMIT ?
        `).all(limit);
        res.json({ data });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/latest-books', (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded' });
    try {
        const limit = Math.min(20, Math.max(1, parseInt(req.query.limit) || 6));
        const data = db.prepare(`
          SELECT b.bkid, b.bk, c.name AS cat_name, a.auth AS author_name
          FROM ${booksMeta()} b
          LEFT JOIN ${categoryCatalogueSql(hasTambahan)} c ON b.cat = c.id
          LEFT JOIN main.authors a ON b.authno = a.authid
          WHERE b.bk IS NOT NULL AND TRIM(b.bk) <> ''
          ORDER BY b.bkid DESC
          LIMIT ?
        `).all(limit);
        res.json({ data });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Legacy diagnostic endpoint is replaced by authenticated AI settings and connection tests.
app.get('/api/test-gemini', (req, res) => res.sendStatus(404));


const activeTokens = new Set();
function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'Unauthorized' });
  const token = authHeader.split(' ')[1];
  if (token) {
    if (activeTokens.has(token)) return next();
    try {
        const row = stateDb.prepare("SELECT * FROM admin_tokens WHERE token = ?").get(token);
        if (row) {
            activeTokens.add(token);
            return next();
        }
    } catch(e) {}
  }
  res.status(401).json({ error: 'Unauthorized' });
}

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username === 'admin' && password === '123') {
    const token = crypto.randomBytes(32).toString('hex');
    activeTokens.add(token);
    try {
        stateDb.prepare("INSERT INTO admin_tokens (token) VALUES (?)").run(token);
    } catch(e) {}
    setAdminActivityCookie(req,res,token);
    res.json({ success: true, token });
  } else {
    res.status(401).json({ success: false, error: 'Invalid credentials' });
  }
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  setAdminActivityCookie(req,res,'');
  const authHeader = req.headers.authorization;
  if (authHeader) {
      const token = authHeader.split(' ')[1];
      activeTokens.delete(token);
      try {
          stateDb.prepare("DELETE FROM admin_tokens WHERE token = ?").run(token);
      } catch(e) {}
  }
  res.json({ success: true });
});

const googleAuth = registerGoogleAuth(app, {
  getStateDb: () => stateDb,
  activeTokens,
  setAdminActivityCookie,
});

app.use((req, _res, next) => {
  req.authUserId = googleAuth.optionalUser(req)?.id ?? null;
  next();
});



app.put('/api/admin/books/bulk-move', requireAdmin, (req, res) => {
    const { bookIds, newCategoryId } = req.body;
    if (!Array.isArray(bookIds) || !newCategoryId) return res.status(400).json({error: 'Invalid data'});
    try {
        const placeholders = bookIds.map(() => '?').join(',');
        db.prepare(`UPDATE books_meta SET cat = ? WHERE bkid IN (${placeholders})`).run(newCategoryId, ...bookIds);
        invalidateShortBookReview();
        res.json({success: true});
    } catch(e) { res.status(500).json({error: e.message}); }
});

registerBookDeletion(app, { getDb: () => db, requireAdmin, clearCache: () => invalidateLibraryCache(),
  hasAdditional: () => hasTambahan, hasTafsir: () => hasTafsir, runtime: transferRuntime,
  directory: path.join(rootDir, 'dev-data', 'deletion-jobs'), getTafsirPath: () => tafsirDbPath });

invalidateShortBookReview = registerShortBookReview(app, {
  getDb: () => db, requireAdmin,
  isBusy: () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession || transferRuntime.compactExport),
});

// ========= ADMIN: CATEGORIES =========



app.post('/api/log/download', (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded' });
    try {
        const { book_id, book_title } = req.body;
        if (!req.isAdminActivity) stateDb.prepare("INSERT INTO download_logs (book_id, book_title, ip, user_agent, user_id) VALUES (?, ?, ?, ?, ?)").run(book_id || null, book_title || 'Unknown', req.ip || req.headers['x-forwarded-for'], req.headers['user-agent'], req.authUserId || null);
        res.json({ success: true });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/stats', requireAdmin, (req, res) => {
    if (!db) return res.status(500).json({ error: 'Database not loaded' });
    try {
        const stats = {
            categories: db.prepare(`SELECT COUNT(*) as c FROM ${categoryCatalogueSql(hasTambahan)}`).get().c,
            books: db.prepare(`SELECT COUNT(*) as c FROM ${booksMeta()}`).get().c,
            feedback: stateDb.prepare("SELECT COUNT(*) as c FROM feedback").get().c,
            requests: stateDb.prepare("SELECT COUNT(*) as c FROM book_requests").get().c,
            submissions: stateDb.prepare("SELECT COUNT(*) as c FROM book_submissions").get().c,
            log_search: stateDb.prepare("SELECT COUNT(*) as c FROM search_logs").get().c,
            log_download: stateDb.prepare("SELECT COUNT(*) as c FROM download_logs").get().c,
            log_activity: stateDb.prepare("SELECT COUNT(*) as c FROM site_action_logs").get().c,
            log_visit: stateDb.prepare("SELECT COUNT(*) as c FROM visit_logs").get().c,
            log_tracking: stateDb.prepare("SELECT (SELECT COUNT(*) FROM visit_logs WHERE NOT (LOWER(TRIM(COALESCE(path,'')))='/admin' OR LOWER(TRIM(COALESCE(path,''))) LIKE '/admin/%' OR LOWER(TRIM(COALESCE(path,''))) LIKE '/admin?%' OR LOWER(TRIM(COALESCE(path,''))) LIKE '#/admin%')) + (SELECT COUNT(*) FROM site_action_logs WHERE NOT (LOWER(TRIM(COALESCE(path,'')))='/admin' OR LOWER(TRIM(COALESCE(path,''))) LIKE '/admin/%' OR LOWER(TRIM(COALESCE(path,''))) LIKE '/admin?%' OR LOWER(TRIM(COALESCE(path,''))) LIKE '#/admin%')) as c").get().c,
            log_quran: stateDb.prepare("SELECT COUNT(*) as c FROM quran_logs").get().c,
            log_rowa: stateDb.prepare("SELECT COUNT(*) as c FROM rowa_logs").get().c,
            log_hadith: stateDb.prepare("SELECT COUNT(*) as c FROM hadith_logs").get().c,
            log_authors: stateDb.prepare("SELECT COUNT(*) as c FROM authors_logs").get().c,
            log_ask: stateDb.prepare("SELECT COUNT(*) as c FROM ask_logs").get().c,
            log_khutbah: (() => { ensureKhutbahLogSchema(stateDb); return stateDb.prepare("SELECT COUNT(*) as c FROM khutbah_logs").get().c; })(),
            users: stateDb.prepare("SELECT COUNT(*) as c FROM users").get().c,
            messages: visitorMessages.adminUnread()
        };
        const logTables = {
            search: 'search_logs',
            ask: 'ask_logs',
            visit: 'visit_logs',
            download: 'download_logs',
            quran: 'quran_logs',
            hadith: 'hadith_logs',
            rowa: 'rowa_logs',
            authors: 'authors_logs',
            activity: 'site_action_logs'
        };
        const today = { total: 0 };
        const todayStartSql = `created_at >= ${TODAY_WIB_START}`;
        for (const [key, table] of Object.entries(logTables)) {
            try {
                const count = stateDb.prepare(`SELECT COUNT(*) as c FROM ${table} WHERE ${todayStartSql}`).get()?.c || 0;
                today[key] = count;
                today.total += count;
            } catch {
                today[key] = 0;
            }
        }
        const days = [];
        for (let i = 6; i >= 0; i--) {
            try { days.push(stateDb.prepare(`SELECT date('now', '+7 hours', '-${i} days') as d`).get().d); } catch {}
        }
        const dailyMap = {};
        for (const d of days) {
            dailyMap[d] = { date: d, total: 0, search: 0, ask: 0, visit: 0, download: 0, quran: 0, hadith: 0, rowa: 0, authors: 0, activity: 0 };
        }
        const sevenDaysStartSql = "datetime('now', '+7 hours', 'start of day', '-6 days', '-7 hours')";
        for (const [key, table] of Object.entries(logTables)) {
            try {
                const rows = stateDb.prepare(`SELECT date(created_at, '+7 hours') as d, COUNT(*) as c FROM ${table} WHERE created_at >= ${sevenDaysStartSql} GROUP BY d`).all();
                for (const row of rows) {
                    if (dailyMap[row.d]) {
                        dailyMap[row.d][key] = row.c;
                        dailyMap[row.d].total += row.c;
                    }
                }
            } catch {}
        }
        stats.today = today;
        stats.daily = days.map(d => dailyMap[d]);
        res.json({ success: true, data: stats });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

registerAdminLogs(app,{getStateDb:()=>stateDb,requireAdmin,isBusy:()=>Boolean(transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession||transferRuntime.compactExport)});
registerAdminUsers(app,{getStateDb:()=>stateDb,requireAdmin});
const visitorMessages=registerMessages(app,{getStateDb:()=>stateDb,requireAdmin,attachmentDir:path.join(__dirname,'..','uploads','messages'),isBusy:()=>Boolean(transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession||transferRuntime.compactExport)});

app.get('/api/admin/categories', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const cats = db.prepare(`
      SELECT c.id, c.name, c.catord, c.lvl, COUNT(b.bkid) as book_count
      FROM ${categoryCatalogueSql(hasTambahan)} c
      LEFT JOIN ${booksMeta()} b ON b.cat = c.id
      GROUP BY c.id
      ORDER BY c.name ASC
    `).all();
    res.json({ data: cats, total: cats.length });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.post('/api/admin/categories/merge', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const { sourceCategoryIds, targetCategoryId, newCategoryName, deleteSourceCategories } = req.body;
    const result = mergeCategories(db, {
      sourceCategoryIds,
      targetCategoryId,
      newCategoryName,
      deleteSourceCategories: deleteSourceCategories !== false,
      hasTambahan
    });
    invalidateLibraryCache();
    res.json(result);
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.put('/api/admin/category/:id', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const { name } = req.body;
    const id = parseInt(req.params.id);
    const info = db.prepare(`UPDATE categories SET name = ? WHERE id = ?`).run(name, id);
    if (info.changes > 0) res.json({ success: true });
    else res.status(404).json({ error: 'Category not found' });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

// ========= ADMIN: BOOKS =========

app.get('/api/admin/books', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 30;
    const offset = (page - 1) * limit;
    const catId = req.query.cat ? parseInt(req.query.cat) : null;
    const query = req.query.q || '';

    let whereClause = '';
    let params = [];
    if (catId !== null && Number.isInteger(catId)) { whereClause += (whereClause ? ' AND' : ' WHERE') + ' b.cat = ?'; params.push(catId); }
    if (query) { whereClause += (whereClause ? ' AND' : ' WHERE') + ' b.bk LIKE ?'; params.push(`%${query}%`); }

    const data = db.prepare(`SELECT b.bkid, b.bk, b.cat, b.authno, b.inf, c.name as cat_name, a.auth FROM ${booksMeta()} b LEFT JOIN ${categoryCatalogueSql(hasTambahan)} c ON b.cat = c.id LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid ${whereClause} ORDER BY b.bk ASC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) as total FROM ${booksMeta()} b ${whereClause}`).get(...params).total;
    res.json({ data, total, page, limit });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

registerBookTransfer(app, {
  getDb: () => db, getDbPath: () => dbPath, requireAdmin,
  hasAdditional: () => hasTambahan, clearCache: () => invalidateLibraryCache(),
  onBookCreated: (info) => authorService.linkBookToAuthor(info),
  runtime: transferRuntime,
});
registerManualBook(app, {
  getDb: () => db,
  getStateDb: () => stateDb,
  requireAdmin,
  hasAdditional: () => hasTambahan,
  invalidateCache: () => invalidateLibraryCache(),
  forgetPolicyBook,
  onBookCreated: (info) => authorService.linkBookToAuthor(info),
});
registerNuOnline(app, {
  getDb: () => db,
  getStateDb: () => stateDb,
  requireAdmin,
  hasAdditional: () => hasTambahan,
  invalidateCache: () => invalidateLibraryCache(),
  onBookCreated: (info) => authorService.linkBookToAuthor(info),
});
const rowaStore = createRowaStore(path.resolve(process.env.ROWA_DATABASE_DIR || path.join(rootDir, 'dev-data', 'rowa-database')), () => db);
registerRowaDatabase(app, {store:rowaStore, requireAdmin});
registerRowaMentions(app,()=>rowaStore.getDb());
registerRowaBrowser(app,()=>rowaStore.getDb());
const authorStore=createAuthorStore(path.resolve(process.env.AUTHOR_DATABASE_DIR || path.join(rootDir,'dev-data','authors-database')));
// Search inside one book (reader side panel): folds harakat/letter variants, so vocalised books are found too.
invalidateBookSearch=registerBookSearch(app,{getDb:()=>db,hasAdditional:()=>hasTambahan,isBusy:()=>Boolean(transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession)});
invalidateHadithIndex=registerHadithSearch(app,{onActivity:(req,event)=>libraryActivity.record('hadith',req,event),directory:path.join(rootDir,'dev-data','hadith-search'),getPaths:()=>db?[path.resolve(dbPath),...(hasTambahan?[path.resolve(tambDbPath)]:[])]:[],isBusy:()=>Boolean(transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession)});
registerHadithBooks(app,()=>{if(!db)throw Error('Database unavailable');return db.prepare(`SELECT bkid,bk FROM ${booksMeta()}`).all();});
const authorService=createAuthorService(
  authorStore,
  ()=>db?db.prepare(`SELECT bkid,bk FROM ${booksMeta()}`).all():[],
  ()=>db?`${db.pragma('data_version',{simple:true})}:${db.prepare('SELECT total_changes() n').get().n-libraryActivity.changesFor(db)}:${hasTambahan?db.pragma('tambahan.data_version',{simple:true}):0}`:'offline',
  (bookId)=>db?db.prepare(`SELECT part, page, nass FROM ${pagesUnion()} WHERE book_id = ? ORDER BY id ASC LIMIT 1`).get(bookId)||null:null,
  (bookId)=>{
    if(!db)return null;
    const row=db.prepare(`SELECT b.inf, b.betaka, a.auth AS authName FROM ${booksMeta()} b LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid WHERE b.bkid = ? LIMIT 1`).get(bookId);
    return row?{authName:row.authName||'',inf:row.inf||'',betaka:row.betaka||''}:null;
  }
);
registerAuthorTransfer(app,{store:authorStore,requireAdmin});
registerAuthors(app,{service:authorService,requireAdmin,onActivity:(req,event)=>libraryActivity.record('authors',req,event)});
registerCompactTransfer(app,{
  getDb:()=>db,getDbPath:()=>dbPath,getAdditionalPath:()=>hasTambahan?path.resolve(tambDbPath):null,
  requireAdmin,localExportMode,runtime:transferRuntime,clearCache:()=>invalidateLibraryCache(),
  directory:path.join(rootDir,'dev-data','compact-transfer'),
});
registerLargeTransfer(app, {
  getDb: () => db, getDbPath: () => dbPath, requireAdmin,
  getAdditionalPath: () => hasTambahan ? path.resolve(tambDbPath) : null,
  localExportMode, runtime: transferRuntime, clearCache: () => invalidateLibraryCache(),
  directory: path.join(rootDir, 'dev-data', 'large-transfer'),
});

app.put('/api/admin/book/:id', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const book = updateManualBook(db, req.params.id, req.body || {}, { hasAdditional: hasTambahan });
    if (req.body?.author !== undefined && String(req.body.author || '').trim()) {
      try {
        authorService.linkBookToAuthor({
          bookId: book.bkid,
          title: book.bk,
          authorName: req.body.author,
          sourceRef: 'Edit Kitab Admin',
        });
      } catch { /* Non-fatal if author DB unavailable */ }
    }
    invalidateBookSeo();
    invalidateSitemapSeo();
    invalidateShortBookReview();
    res.json({ success: true, book });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ========= ADMIN: PAGES (CONTENT) =========

app.get('/api/admin/book/:id/pages', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const pageNum = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (pageNum - 1) * limit;
    const data = db.prepare(`SELECT id, book_id, part, page, SUBSTR(nass, 1, 200) as preview FROM pages WHERE book_id = ? ORDER BY part ASC, page ASC LIMIT ? OFFSET ?`).all(bookId, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) as total FROM pages WHERE book_id = ?`).get(bookId).total;
    res.json({ data, total, page: pageNum, limit });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/admin/page/:bookId/:pageId', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.bookId);
    const pageId = parseInt(req.params.pageId);
    const data = db.prepare(`SELECT id, book_id, part, page, nass FROM pages WHERE book_id = ? AND id = ?`).get(bookId, pageId);
    if (data) res.json({ data });
    else res.status(404).json({ error: 'Page not found' });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.put('/api/admin/page/:bookId/:pageId', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.bookId);
    const pageId = parseInt(req.params.pageId);
    const { nass, part, page } = req.body;
    const info = db.prepare(`UPDATE pages SET nass = ?, part = ?, page = ? WHERE book_id = ? AND id = ?`).run(nass, part, page, bookId, pageId);
    if (info.changes > 0) { askCache.clear(); invalidateAiBookPolicy(db); forgetPolicyBook(stateDb, bookId); scheduleSearchPolicyScan(); invalidateShortBookReview(); }
    if (info.changes > 0) res.json({ success: true });
    else res.status(404).json({ error: 'Page not found' });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.delete('/api/admin/page/:bookId/:pageId', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.bookId);
    const pageId = parseInt(req.params.pageId);
    const info = db.prepare(`DELETE FROM pages WHERE book_id = ? AND id = ?`).run(bookId, pageId);
    if (info.changes > 0) { askCache.clear(); invalidateAiBookPolicy(db); forgetPolicyBook(stateDb, bookId); scheduleSearchPolicyScan(); invalidateShortBookReview(); }
    if (info.changes > 0) res.json({ success: true });
    else res.status(404).json({ error: 'Page not found' });
  } catch (error) { res.status(500).json({ error: error.message }); }
});



// ========= FILE UPLOAD & BOOK SUBMISSIONS =========
const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
registerBookSubmissions(app, {
  getDb: () => db,
  getStateDb: () => stateDb,
  getDbError: () => dbError,
  dbPath,
  uploadDir,
  requireAdmin,
  optionalUser: googleAuth.optionalUser,
});


registerSubmissionConversations(app, { getStateDb: () => stateDb, requireAdmin, requireUser: googleAuth.requireUser });
registerKhutbahLibrary(app, { getStateDb: () => stateDb, requireUser: googleAuth.requireUser });
registerReaderNotes(app, { getStateDb: () => stateDb, requireUser: googleAuth.requireUser });

// ========= USER SUBMISSIONS =========
app.post('/api/feedback', googleAuth.requireUser, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  const { name, message, rating } = req.body || {};
  if (!message) return res.status(400).json({ error: 'Pesan wajib diisi' });
  const user = req.user;
  try {
    stateDb.prepare('INSERT INTO feedback (email, name, message, rating, user_id) VALUES (?, ?, ?, ?, ?)').run(user.email, name || user.name || null, message, rating ?? 0, user.id);
    res.json({ message: 'Feedback berhasil dikirim' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/book-request', googleAuth.requireUser, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  const { name, book_title, book_author, category_id, notes } = req.body || {};
  if (!book_title) return res.status(400).json({ error: 'Judul kitab wajib diisi' });
  const user = req.user;
  try {
    stateDb.prepare('INSERT INTO book_requests (email, name, book_title, book_author, category_id, notes, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(user.email, name || user.name || null, book_title, book_author, category_id || null, notes, user.id);
    res.json({ message: 'Request kitab berhasil dikirim' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ========= ADMIN: FEEDBACK MANAGEMENT =========
app.get('/api/admin/feedback', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const page = submissionPage(req.query.page, 1);
    const limit = Math.min(100, submissionPage(req.query.limit, 20));
    const offset = (page - 1) * limit;
    const data = stateDb.prepare(`SELECT f.*, ${submissionAdminColumns('feedback', 'f')}
      FROM feedback f ORDER BY unread_replies DESC, f.created_at DESC, f.id DESC LIMIT ? OFFSET ?`).all(limit, offset);
    const stats = stateDb.prepare(`SELECT COUNT(*) AS total, AVG(COALESCE(rating, 0)) AS average,
      COUNT(*) FILTER (WHERE rating >= 4) AS positive,
      COUNT(*) FILTER (WHERE created_at >= datetime('now', '-30 days')) AS recent
      FROM feedback`).get();
    res.json({ data, total: stats.total, page, limit, stats });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.delete('/api/admin/feedback/:id', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    stateDb.prepare('DELETE FROM feedback WHERE id = ?').run(parseInt(req.params.id));
    res.json({ success: true });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

// ========= ADMIN: BOOK REQUESTS =========
app.get('/api/admin/book-requests', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const page = submissionPage(req.query.page, 1);
    const limit = Math.min(100, submissionPage(req.query.limit, 20));
    const offset = (page - 1) * limit;
    const data = stateDb.prepare(`SELECT r.*, c.name AS category_name, ${submissionAdminColumns('book-request', 'r')}
      FROM book_requests r LEFT JOIN categories c ON r.category_id = c.id ORDER BY unread_replies DESC, r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`).all(limit, offset);
    const stats = stateDb.prepare(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE COALESCE(status, 'pending') = 'pending') AS pending,
      COUNT(*) FILTER (WHERE status = 'approved') AS approved,
      COUNT(*) FILTER (WHERE status = 'rejected') AS rejected
      FROM book_requests`).get();
    res.json({ data, total: stats.total, page, limit, stats });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.put('/api/admin/book-request/:id', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const { status } = req.body;
    stateDb.prepare('UPDATE book_requests SET status = ? WHERE id = ?').run(status, parseInt(req.params.id));
    res.json({ success: true });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.delete('/api/admin/book-request/:id', requireAdmin, (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    stateDb.prepare('DELETE FROM book_requests WHERE id = ?').run(parseInt(req.params.id));
    res.json({ success: true });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

// Progress of the background search-policy scan: counts only, no book IDs.
app.get('/api/search/policy-status', (req, res) => {
  const status = searchPolicyScanStatus();
  res.set('Cache-Control', 'no-store').json({ version: status.version, running: status.running, startedAt: status.startedAt || null,
    finishedAt: status.finishedAt || null, books: status.books ?? null, pending: status.pending ?? null, scanned: status.scanned ?? 0,
    excludedFound: status.excluded ?? 0, failed: Boolean(status.error) });
});

app.get('/api/search', async (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const scope = readSearchScope(req.query);
    const rawQuery = req.query.q || '';
    const query = rawQuery.trim();

    // Bounded paging: results beyond the counted cap are not reachable anyway.
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
    const page = Math.min(Math.ceil(SEARCH_COUNT_CAP / limit) + 1, Math.max(1, parseInt(req.query.page) || 1));

    let cat_ids = [];
    if (req.query.cat_id) {
      cat_ids = req.query.cat_id.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
    }
    const targetBookId = Number.isSafeInteger(parseInt(req.query.book_id)) ? parseInt(req.query.book_id) : null;
    // book_ids: search only inside the books the visitor ticked (comma-separated, at most MAX_SEARCH_BOOKS).
    let bookIds = [];
    if (!scope && req.query.book_ids) {
      bookIds = [...new Set(String(req.query.book_ids).split(',').map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
      if (!bookIds.length || bookIds.length > MAX_SEARCH_BOOKS) {
        return res.status(400).json({ results: [], total: 0, capped: false, error: `Pilih 1 sampai ${MAX_SEARCH_BOOKS} kitab untuk dicari.` });
      }
    }
    const excludedBookIds = [];

    const { exactPhrase, andMatch } = buildFtsMatch(query);
    if (!exactPhrase) return res.json({ results: [], total: 0, capped: false, error: null });
    // Totals are capped and the search runs in a read-only worker with a time limit (see text-search.js):
    // exact counts of common words used to block every visitor for minutes.
    let found;
    try {
      found = await searchPagesOffThread(db, { exactPhrase, andMatch, page, limit, catIds: cat_ids, bookId: targetBookId, bookIds, additional: hasTambahan, excludedBookIds, scope });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ results: [], total: 0, code: error.code, error: error.message });
      throw error;
    }
    const { total, capped } = found;
    const results=addSearchResultCategories(db,found.results,hasTambahan);

    // A search inside one book (book_id) is not a library search: keep it out of the search statistics.
    if (!req.isAdminActivity && req.query.count_only !== '1' && page===1 && query.length>=3 && targetBookId===null) {
      try {stateDb.prepare('INSERT INTO search_logs(query,ip,user_agent,result_count,mode,user_id) VALUES(?,?,?,?,?,?)').run(query,req.ip,req.headers['user-agent'],total,'text',req.authUserId||null);}catch{}
    }
    res.json({ results, total, capped, error: null });
  } catch (error) {
    try {
        fs.appendFileSync(logPath, new Date().toISOString() + ' /api/search route error: ' + (error ? error.stack || error : 'null') + '\n');
    } catch(e) {}
    res.status(error.status||500).json({ error: error.message });
  }
});







app.get('/api/download/:id', async (req, res) => {
    try {
        const bookId = parseInt(req.params.id);
        const bookStmt = db.prepare(`SELECT bk as title FROM ${booksMeta()} WHERE bkid = ?`);
        const book = bookStmt.get(bookId);
        if (book) {
            if (!req.isAdminActivity) stateDb.prepare('INSERT INTO download_logs (book_id, book_title, ip, user_agent, user_id) VALUES (?, ?, ?, ?, ?)').run(bookId, book.title, req.ip || req.headers['x-forwarded-for'], req.headers['user-agent'], req.authUserId || null);
        }
    } catch(e) {}
    if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
    try {
        const bookId = parseInt(req.params.id);
        if (!Number.isInteger(bookId) || bookId <= 0) {
            return res.status(400).json({ error: 'ID kitab tidak valid' });
        }

        const bookStmt = db.prepare(`
            SELECT b.bkid, b.bk as title, a.auth as author, a.HigriD, c.name as category
            FROM ${booksMeta()} b
            LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
            LEFT JOIN ${categoryCatalogueSql(hasTambahan)} c ON b.cat = c.id
            WHERE b.bkid = ?
        `);
        const book = bookStmt.get(bookId);
        if (!book) return res.status(404).json({ error: 'Book not found' });

        const pagesStmt = db.prepare(`SELECT part as juz, page, nass as content FROM ${pagesUnion()} WHERE book_id = ? ORDER BY id ASC`);
        const pages = pagesStmt.all(bookId);

        const buffer = await generateBookDocx({
            title: book.title,
            author: book.author,
            higriYear: book.HigriD,
            category: book.category,
            pages,
        });

        let filename = (book.title || 'Kitab') + '.docx';
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
        res.send(Buffer.from(buffer));

    } catch (error) {
        console.error('Error creating docx:', error);
        res.status(500).json({ error: 'Failed to generate Word document: ' + error.message + ' ' + (error.stack || '') });
    }
});

const handlePdfExport = async (req, res) => {
    try {
        const bookId = parseInt(req.params.id);
        const bookStmt = db.prepare(`SELECT bk as title FROM ${booksMeta()} WHERE bkid = ?`);
        const book = bookStmt.get(bookId);
        if (book) {
            if (!req.isAdminActivity) stateDb.prepare('INSERT INTO download_logs (book_id, book_title, ip, user_agent, user_id) VALUES (?, ?, ?, ?, ?)').run(bookId, '[PDF] ' + book.title, req.ip || req.headers['x-forwarded-for'], req.headers['user-agent'], req.authUserId || null);
        }
    } catch(e) {}
    if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
    try {
        const bookId = parseInt(req.params.id);
        if (!Number.isInteger(bookId) || bookId <= 0) {
            return res.status(400).json({ error: 'ID kitab tidak valid' });
        }

        const bookStmt = db.prepare(`
            SELECT b.bkid, b.bk as title, a.auth as author, a.HigriD, c.name as category
            FROM ${booksMeta()} b
            LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
            LEFT JOIN ${categoryCatalogueSql(hasTambahan)} c ON b.cat = c.id
            WHERE b.bkid = ?
        `);
        const book = bookStmt.get(bookId);
        if (!book) return res.status(404).json({ error: 'Book not found' });

        const pagesStmt = db.prepare(`SELECT part as juz, page, nass as content FROM ${pagesUnion()} WHERE book_id = ? ORDER BY id ASC`);
        const pages = pagesStmt.all(bookId);

        const html = generateBookHtmlPdf({
            title: book.title,
            author: book.author,
            higriYear: book.HigriD,
            category: book.category,
            pages,
        });

        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);

    } catch (error) {
        console.error('Error creating pdf html:', error);
        res.status(500).json({ error: 'Failed to generate PDF document: ' + error.message + ' ' + (error.stack || '') });
    }
};

app.get('/api/download/:id/pdf', handlePdfExport);
app.get('/api/pdf/:id', handlePdfExport);

app.get('/api/book/:id', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const stmt = db.prepare(`
      SELECT b.bkid, b.bk, b.cat, b.inf as book_inf, b.betaka, c.name as category, a.auth, a.inf as author_inf, a.HigriD, a.AD
      FROM ${booksMeta()} b
      LEFT JOIN main.categories c ON b.cat = c.id
      LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
      WHERE b.bkid = ?
    `);
    const data = stmt.get(bookId);

    if (data) {
      try {data.author_profiles=authorService.related(bookId,data.bk);}catch {data.author_profiles=[];}
      try {
        if (!req.isAdminActivity) stateDb.prepare("INSERT INTO visit_logs (path, ip, user_agent) VALUES (?, ?, ?)").run(
          `/book/${bookId} - ${data.bk}`, 
          req.ip || req.headers['x-forwarded-for'], 
          req.headers['user-agent']
        );
      } catch(e) {}
      // Hitung halaman dari UNION pages
      const countStmt = db.prepare(`SELECT COUNT(*) as total_pages FROM ${pagesUnion()} p WHERE p.book_id = ?`);
      const totalRow = countStmt.get(bookId);
      data.total_pages = totalRow ? totalRow.total_pages : 0;
    }

    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


app.get('/api/book/:id/page/:pageId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const pageId = parseInt(req.params.pageId);
    let data;

    if (pageId) {
      data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id = ?`).get(bookId, pageId);
    } else {
      data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? ORDER BY p.id ASC LIMIT 1`).get(bookId);
    }
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/book/:id/page', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? ORDER BY p.id ASC LIMIT 1`).get(bookId);
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/book/:id/next/:currentPageId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const currentPageId = parseInt(req.params.currentPageId);
    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id > ? ORDER BY p.id ASC LIMIT 1`).get(bookId, currentPageId);
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/book/:id/first', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? ORDER BY p.id ASC LIMIT 1`).get(parseInt(req.params.id));
    res.json({ data, error: null });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/book/:id/last', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? ORDER BY p.id DESC LIMIT 1`).get(parseInt(req.params.id));
    res.json({ data, error: null });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/book/:id/next_juz/:currentPageId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const currentPageId = parseInt(req.params.currentPageId);
    const current = db.prepare(`SELECT part FROM ${pagesUnion()} p WHERE p.id = ?`).get(currentPageId);
    if (!current) return res.json({ data: null, error: null });

    const nextPartRow = db.prepare(`SELECT part FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.part > ? ORDER BY p.part ASC LIMIT 1`).get(bookId, current.part);
    if (!nextPartRow) return res.json({ data: null, error: null });

    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.part = ? ORDER BY p.id ASC LIMIT 1`).get(bookId, nextPartRow.part);
    res.json({ data, error: null });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/book/:id/prev_juz/:currentPageId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const currentPageId = parseInt(req.params.currentPageId);
    const current = db.prepare(`SELECT part FROM ${pagesUnion()} p WHERE p.id = ?`).get(currentPageId);
    if (!current) return res.json({ data: null, error: null });

    const prevPartRow = db.prepare(`SELECT part FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.part < ? ORDER BY p.part DESC LIMIT 1`).get(bookId, current.part);
    if (!prevPartRow) return res.json({ data: null, error: null });

    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.part = ? ORDER BY p.id ASC LIMIT 1`).get(bookId, prevPartRow.part);
    res.json({ data, error: null });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/book/:id/prev/:currentPageId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.id);
    const currentPageId = parseInt(req.params.currentPageId);
    const data = db.prepare(`SELECT id, part, page, nass as text FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id < ? ORDER BY p.id DESC LIMIT 1`).get(bookId, currentPageId);
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// Reader: progress, jump to a page, pages in bulk (continuous scrolling, offline copies).
registerReaderPages(app,{getDb:()=>db,pagesUnion});
// Matn ↔ sharh links (reader side panel): in-memory index, all linked books, nearest link between pages.
invalidateMatnSharh=registerMatnSharh(app,{getDb:()=>db,hasAdditional:()=>hasTambahan,isBusy:()=>Boolean(transferRuntime.importing||transferRuntime.deleting||transferRuntime.compactSession)});

app.get('/api/quran/surahs', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const data = db.prepare(`SELECT id, name FROM quran_surah ORDER BY id ASC`).all();
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/quran/surah/:id', (req, res) => {
    try {
        if (!req.isAdminActivity) stateDb.prepare("INSERT INTO quran_logs (surah_id, ip, user_agent) VALUES (?, ?, ?)").run(parseInt(req.params.id), req.ip || req.headers['x-forwarded-for'], req.headers['user-agent']);
    } catch(e) {}
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const surahId = parseInt(req.params.id);
    const data = db.prepare(`SELECT id, ayah_no, text, page FROM quran_ayah WHERE surah_id = ? ORDER BY ayah_no ASC`).all(surahId);
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
app.get('/api/rowa/search', (req, res) => {
  const rowaDb = rowaStore.getDb();
  if (!rowaDb) return res.status(503).json({ data: [], total: 0, error: 'Database perawi belum tersedia' });
  try {
    res.json(searchRowa(rowaDb,req.query,{buildFtsMatch,buildLikeMatch}));
  } catch (error) {
    console.error('/api/rowa/search error:', error.message);
    res.status(error.status || 500).json({ data: [], total: 0, error: error.message });
  }
});

app.get('/api/rowa/:id', (req, res) => {
  const rowaDb = rowaStore.getDb();
  if (!rowaDb) return res.status(503).json({ data: null, error: 'Database perawi belum tersedia' });
  try {
    const rowaId = parseInt(req.params.id);
    if (isNaN(rowaId)) return res.status(400).json({ data: null, error: 'ID tidak valid' });

    // Cek tabel rowa
    const rowaExists = rowaDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rowa'").get();
    if (!rowaExists) return res.status(503).json({ data: null, error: 'Tabel data perawi tidak tersedia' });

    let data = rowaDb.prepare(`SELECT * FROM rowa WHERE id = ?`).get(rowaId);

    if (!data) return res.status(404).json({ data: null, error: 'Perawi tidak ditemukan' });

    data = withRowaSources(data);

    // Log kunjungan (non-blocking)
    try {
      if (!req.isAdminActivity) stateDb.prepare("INSERT INTO rowa_logs (rowa_id, rowa_name, ip, user_agent) VALUES (?, ?, ?, ?)").run(
        rowaId, data.Name || data.name || '', req.ip || req.headers['x-forwarded-for'], req.headers['user-agent']
      );
    } catch(e) {}

    res.json({ data, error: null });
  } catch (error) {
    console.error('/api/rowa/:id error:', error.message);
    res.status(500).json({ data: null, error: error.message });
  }
});

app.get('/api/toc/:bookId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.bookId);
    const data = db.prepare(`SELECT id, lvl, sub, tit FROM ${titlesUnion()} t WHERE t.book_id = ? ORDER BY t.id ASC`).all(bookId);
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


registerSearchSuggestions(app, {getDb:()=>db, hasAdditional:()=>hasTambahan, likeMatch:buildLikeMatch,
  configPath:path.join(rootDir,'dev-data','ai-config.local.json'), localExportMode,
  isMaintenance:()=>Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession)});

registerSearchAutocomplete(app, {
  getDb: () => db,
  getStateDb: () => stateDb,
  hasAdditional: () => hasTambahan,
  likeMatch: buildLikeMatch,
  getExcludedBookIds,
  isMaintenance: () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession),
});

registerAndroidCompatApi(app, {
  getDb: () => db,
  hasAdditional: () => hasTambahan,
  booksMeta,
  authorsUnion,
  pagesUnion,
  categoryCatalogueSql,
  buildFtsMatch,
  buildLikeMatch,
  searchPagesOffThread,
  addSearchResultCategories,
});

const aiConfigPath = path.join(rootDir, 'dev-data', 'ai-config.local.json');
const isAiMaintenance = () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession);
const isolatedAsk = createIsolatedAskHandler({
  databasePaths: () => {
    const files = db?.pragma('database_list');
    return {
      mainPath: files?.find(file => file.name === 'main')?.file,
      extraPath: files?.find(file => file.name === 'tambahan')?.file,
      statePath: stateDb?.pragma('database_list').find(file => file.name === 'main')?.file,
    };
  },
  configPath: aiConfigPath, localExportMode, isMaintenance: isAiMaintenance,
});
registerAskAi(app, { getDb: () => db, getStateDb: () => stateDb, hasAdditional: () => hasTambahan,
  requireAdmin, cache: askCache, configPath: aiConfigPath, localExportMode,
  isMaintenance: isAiMaintenance, askHandler: isolatedAsk });

app.get('/api/categories', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    // Kategori dari main saja (satu sumber kebenaran, target write)
    const data = db.prepare(`SELECT id, name FROM main.categories ORDER BY name ASC`).all();
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/category/:id/books', (req,res) => {
  if(!db)return res.status(503).json({error:'Database belum tersedia.'});
  try { res.json(categoryBooks(db,{categoryId:Number(req.params.id),page:req.query.page,limit:req.query.limit,query:req.query.q,
    paging:req.query.page!==undefined||req.query.limit!==undefined||req.query.q!==undefined,booksSql:booksMeta(),authorsSql:authorsUnion()})); }
  catch(e){res.status(e.status||500).json({error:e.message});}
});


// --- NEW SEARCH ENDPOINTS ---

registerSearchScope(app,{getDb:()=>db,hasAdditional:()=>hasTambahan,categoriesSql:categoryCatalogueSql});

app.get('/api/search_titles', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const scope=readSearchScope(req.query);
    const query = stripHarakat(req.query.q || '');
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;

    let cat_ids = [];
    if (req.query.cat_id) {
      cat_ids = req.query.cat_id.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
    }
    const targetBookId = req.query.book_id ? parseInt(req.query.book_id) : null;

    if (!query) {
       return res.json({ data: [], total: 0, page, limit });
    }

    let whereClause = "WHERE b.bk LIKE ?";
    let likeQuery = buildLikeMatch(req.query.q || '');
    let params = [`%${likeQuery}%`];

    if (!scope && cat_ids.length > 0) {
      const placeholders = cat_ids.map(() => '?').join(',');
      whereClause += ` AND b.cat IN (${placeholders})`;
      params.push(...cat_ids);
    }
    if(scope){const selected=searchScopeSql(scope);whereClause+=' AND '+selected.sql;params.push(...selected.params);}
    if (targetBookId) {
      whereClause += ` AND b.bkid = ?`;
      params.push(targetBookId);
    }

    const titleBooks=scope?scopedBooksSql(hasTambahan):booksMeta();
    // Keep primary book identity when both libraries share an ID.
    const countStmt = db.prepare(`SELECT COUNT(*) as total FROM ${titleBooks} b ${whereClause}`);
    const total = countStmt.get(...params).total;

    const stmt = db.prepare(`
      SELECT b.bkid, b.bk, b.cat, b.inf, a.auth as author_name, c.name as category_name
      FROM ${titleBooks} b
      LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
      LEFT JOIN ${categoryCatalogueSql(hasTambahan)} c ON b.cat = c.id
      ${whereClause}
      ORDER BY b.bk ASC
      LIMIT ? OFFSET ?
    `);

    params.push(limit, offset);
    const data = stmt.all(...params);

    if (!req.isAdminActivity && req.query.count_only !== '1' && page===1 && query.length>=3) {
      try {stateDb.prepare('INSERT INTO search_logs(query,ip,user_agent,result_count,mode,user_id) VALUES(?,?,?,?,?,?)').run(String(req.query.q).trim(),req.ip,req.headers['user-agent'],total,'title',req.authUserId||null);}catch{}
    }
    res.json({ data, total, page, limit });
  } catch (error) {
    res.status(error.status||500).json({ error: error.message });
  }
});

// ============================================================
// ENDPOINTS BARU: TAFSIR (Multi-DB Integration)
// ============================================================

/**
 * GET /api/quran/tafsir/:surahId
 * Mengambil daftar kitab tafsir untuk surah tertentu dari tafsir_relasi.db.
 * Dilakukan JOIN ke gabungan books_meta (main + tambahan) untuk nama kitab.
 */
app.get('/api/quran/tafsir/:surahId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  if (!hasTafsir) return res.json({ data: [], error: null, message: 'tafsir_relasi.db tidak tersedia' });
  try {
    const surahId = parseInt(req.params.surahId);
    // JOIN dengan UNION books_meta untuk mendapatkan tafsir_name dari kitab
    const data = db.prepare(`
      SELECT
        m.surah_id,
        m.ayah_id as ayah_no,
        m.tafsir_bkid as book_id,
        m.page_id,
        COALESCE(bm.bk, 'Tafsir #' || m.tafsir_bkid) as tafsir_name
      FROM tafsir.tafsir_ayah_mapping m
      LEFT JOIN (
        SELECT bkid, bk FROM main.books_meta
        ${hasTambahan ? 'UNION ALL SELECT bkid, bk FROM tambahan.books_meta' : ''}
      ) bm ON m.tafsir_bkid = bm.bkid
      WHERE m.surah_id = ?
      ORDER BY m.ayah_id ASC, m.tafsir_bkid ASC
    `).all(surahId);
    res.json({ data, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/quran/tafsir-page/:bookId/:pageId
 * Mengambil isi halaman tafsir berdasarkan book_id + page_id.
 * Mencari di main.pages dulu, lalu tambahan.pages jika tidak ada.
 */
app.get('/api/quran/tafsir-page/:bookId/:pageId', (req, res) => {
  if (!db) return res.status(500).json({ error: 'Database not loaded. Reason: ' + (dbError || 'Not found at ' + dbPath) });
  try {
    const bookId = parseInt(req.params.bookId);
    const pageId = parseInt(req.params.pageId);

    // Cari di main.pages dulu
    let data = db.prepare(`SELECT id, book_id, part, page, nass as text FROM main.pages WHERE book_id = ? AND id = ?`).get(bookId, pageId);

    // Jika tidak ketemu di main, cari di tambahan.pages
    if (!data && hasTambahan) {
      data = db.prepare(`SELECT id, book_id, part, page, nass as text FROM tambahan.pages WHERE book_id = ? AND id = ?`).get(bookId, pageId);
    }

    res.json({ data: data || null, error: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});



app.get('/api/search_scholarium', async (req, res) => {
  try {
    const q = req.query.q || '';
    // The new API endpoint at scholarium.quizb.my.id
    const url = `https://scholarium.quizb.my.id/index.php?ajax_search=${encodeURIComponent(q)}`;
    
    // We use dynamic import for node-fetch or native fetch in node 18+
    const response = await fetch(url);
    const dataArray = await response.json();
    
    let validData = Array.isArray(dataArray) ? dataArray.filter(item => item && item.link) : [];
    
    // The new API returns an array directly, but frontend expects { data, total }
    res.json({
      data: validData,
      total: validData.length
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/search_archive', async (req, res) => {
  try {
    const q = req.query.q || '';
    const page = req.query.page || 1;
    const archiveQ = q.split(/\s+/).filter(Boolean).join(' AND ');
    const url = `https://archive.org/advancedsearch.php?q=title:(${encodeURIComponent(archiveQ)})+AND+mediatype:(texts)&fl[]=identifier,title,creator,date&rows=10&page=${page}&output=json`;
    
    const response = await fetch(url);
    const data = await response.json();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const dsnMuiService = registerDsnMui(app, { getStateDb: () => stateDb });

// Tanya Jawab: books with a 'pertanyaan' line followed by a 'jawaban' line (qa-detect.js).
registerQaIndex(app, {
  getStateDb: () => stateDb,
  getExcluded: () => (stateDb ? getExcludedBookIds(stateDb) : null),
  lookupBooks: (ids) => {
    const found = new Map();
    if (!db || !ids.length) return found;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = db.prepare(`SELECT b.bkid, b.bk, c.name AS category, a.auth AS author FROM ${booksMeta()} b LEFT JOIN main.categories c ON c.id = b.cat LEFT JOIN ${authorsUnion()} a ON a.authid = b.authno WHERE b.bkid IN (${chunk.map(() => '?').join(',')})`).all(...chunk);
      for (const r of rows) if (!found.has(r.bkid)) found.set(r.bkid, { title: r.bk, category: r.category, author: r.author });
    }
    return found;
  },
});
dsnMuiService.startDailySchedule();

// --- END NEW SEARCH ENDPOINTS ---

// Public SEO book detail routes (/kitab/:id-:slug) and Stage-1 SEO HTTP foundation
const bookSeoService = createBookSeoService({
  getDb: () => db,
  booksMeta,
  authorsUnion,
  pagesUnion,
  titlesUnion,
  getAuthorProfiles: (bookId, title) => authorService.related(bookId, title),
  isMaintenance: () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession),
});
invalidateBookSeo = bookSeoService.invalidate;
registerBookSeoRoutes(app, { service: bookSeoService });
registerSearchSeoRoutes(app, {
  getDb: () => db,
  getStateDb: () => stateDb,
  hasAdditional: () => hasTambahan,
  buildFtsMatch,
  searchPagesOffThread,
  getExcludedBookIds,
  isMaintenance: () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession),
});
const directorySeo = registerDirectorySeoRoutes(app, {
  getDb: () => db,
  booksMeta,
  getRowaDb: () => rowaStore.getDb(),
  authorService,
  isMaintenance: () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession),
});
invalidateDirectorySeo = directorySeo.invalidate;
const sitemapSeo = registerSitemapRoutes(app, {
  getDb: () => db,
  booksMeta,
  pagesUnion,
  titlesUnion,
  getRowaDb: () => rowaStore.getDb(),
  authorService,
  isMaintenance: () => Boolean(transferRuntime.importing || transferRuntime.deleting || transferRuntime.compactSession),
});
invalidateSitemapSeo = sitemapSeo.invalidate;

const distPath = path.join(__dirname, '../dist');
registerSeoFoundation(app, { express, distPath, staticCacheControl, includeSitemap: false });

const httpServer = app.listen(port, process.env.HOST || '0.0.0.0', () => {
  console.log(`Web Server running at http://localhost:${port}`);
});
httpServer.requestTimeout = 0;
httpServer.once('close', isolatedAsk.shutdown);

