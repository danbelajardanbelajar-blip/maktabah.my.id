import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import express from 'express';
import { createIsolatedAskHandler } from './ai-isolation.js';

async function serve(t, options) {
  const app = express();
  app.use(express.json());
  const ask = createIsolatedAskHandler(options);
  app.post('/api/ask', ask);
  app.get('/api/categories', (_req, res) => res.json({ data: [] }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await Promise.all([ask.shutdown(), new Promise(resolve => server.close(resolve))]);
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    categories: () => fetch(`${url}/api/categories`),
    ask: body => fetch(`${url}/api/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  };
}

test('real AI subprocess preserves JSON, NDJSON, browser session and history', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'isolated-ai-'));
  const mainPath = path.join(directory, 'main.sqlite');
  const configPath = path.join(directory, 'ai.json');
  const db = new Database(mainPath);
  db.exec('CREATE TABLE ask_logs(question TEXT,response TEXT,ip TEXT,user_agent TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)');
  await writeFile(configPath, JSON.stringify({ apiKey: 'AIza' + 'a'.repeat(35) }));
  const app = await serve(t, { databasePaths: () => ({ mainPath, statePath: mainPath }), configPath, isMaintenance: () => false });
  t.after(async () => {
    db.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const json = await app.ask({ q: 'halo' });
  assert.equal(json.status, 200);
  assert.match(json.headers.get('set-cookie'), /^maktabah_ai=/);
  assert.ok(json.headers.get('x-request-id'));
  assert.equal((await json.json()).mode, 'conversation');
  const stream = await app.ask({ q: 'halo', stream: true });
  assert.match(stream.headers.get('content-type'), /ndjson/);
  const result = JSON.parse((await stream.text()).trim());
  assert.equal(result.type, 'result');
  assert.equal(result.data.mode, 'conversation');
  assert.equal(db.prepare('SELECT count(*) AS n FROM ask_logs WHERE session_id IS NOT NULL').get().n, 2);
});

test('web stays responsive during a blocked AI subprocess and the next request recovers', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stuck-ai-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const subprocessPath = path.join(directory, 'fixture.mjs');
  await writeFile(subprocessPath, `
    import http from 'node:http';
    process.once('message', () => {
      const server = http.createServer(async (req, res) => {
        let input = '';
        for await (const chunk of req) input += chunk;
        if (JSON.parse(input).q === 'quick') return res.end(JSON.stringify({ status: 'success' }));
        res.setHeader('content-type', 'application/x-ndjson');
        res.write('{"type":"stage","stage":"blocked"}\\n');
        setTimeout(() => { const until = Date.now() + 8000; while (Date.now() < until) {} }, 5);
      });
      server.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
    });
  `);
  const app = await serve(t, { databasePaths: () => ({ mainPath: 'fixture' }), isMaintenance: () => false, subprocessPath, deadlineMs: 1500 });
  const slow = await app.ask({ q: 'slow', stream: true });
  assert.equal(slow.status, 200);
  const categories = await app.categories();
  assert.equal(categories.status, 200);
  assert.deepEqual(await categories.json(), { data: [] });
  const rejected = await app.ask({ q: 'another' });
  assert.equal(rejected.status, 429);
  const events = (await slow.text()).trim().split('\n').filter(Boolean).map(JSON.parse);
  assert.equal(events[0].stage, 'blocked');
  assert.equal(events.at(-1).code, 'AI_PROCESS_TIMEOUT');
  const next = await app.ask({ q: 'quick' });
  assert.equal((await next.json()).status, 'success');
});
