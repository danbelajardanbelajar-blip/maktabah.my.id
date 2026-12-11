import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { performance } from 'node:perf_hooks';
import Database from 'better-sqlite3';
import express from 'express';
import { createAiCache } from './ai-cache.js';
import { registerAskAi } from './ask-ai.js';

if (!process.send) throw new Error('AI subprocess requires IPC');
process.on('disconnect', () => process.exit(0));

process.once('message', ({ token, mainPath, extraPath, statePath, configPath, localExportMode }) => {
  if (process.platform === 'linux') {
    try {
      // Leave the other allowed CPUs available to the web and other services.
      const cpu = /^Cpus_allowed_list:\s*(\d+)/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1];
      if (cpu !== undefined) execFileSync('taskset', ['-apc', cpu, String(process.pid)], { timeout: 2000, stdio: 'ignore' });
      setPriority(0, 5);
    } catch (error) {
      console.warn('[AI subprocess] Could not apply CPU affinity or priority:', error.code ?? error.name);
    }
  }

  const main = new Database(mainPath, { fileMustExist: true, timeout: 250 });
  if (extraPath) main.prepare('ATTACH DATABASE ? AS tambahan').run(extraPath);
  const state = statePath === mainPath ? main : new Database(statePath, { fileMustExist: true, timeout: 250 });
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use((req, res, next) => {
    if (req.method !== 'POST' || !['/api/ask', '/api/khutbah/dalil', '/api/khutbah/compose', '/api/reader/harakat'].includes(req.path) || req.headers['x-ai-private-token'] !== token) return res.sendStatus(404);
    req.isAdminActivity = req.headers['x-ai-admin'] === '1';
    req.authUserId = Number(req.headers['x-ai-user-id']) || null;
    const startedAt = performance.now();
    const requestId = req.headers['x-request-id'];
    res.once('finish', () => {
      console.info('[AI stage]', JSON.stringify({ requestId, stage: 'finished', status: res.statusCode, elapsedMs: Math.round(performance.now() - startedAt) }));
    });
    req.aiStartedAt = startedAt;
    next();
  });
  app.use(express.json({ limit: '64kb' }));
  registerAskAi(app, {
    getDb: () => main, getStateDb: () => state, hasAdditional: () => Boolean(extraPath),
    requireAdmin: (_req, res) => res.sendStatus(404),
    cache: createAiCache({ getStateDb: () => state, memoryLimit: 0 }),
    configPath, localExportMode,
    onStage: (req, stage) => console.info('[AI stage]', JSON.stringify({
      requestId: req.headers['x-request-id'], stage, elapsedMs: Math.round(performance.now() - req.aiStartedAt),
    })),
  });
  const server = app.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
});
