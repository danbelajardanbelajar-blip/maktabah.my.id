import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const workerPath = fileURLToPath(new URL('./ai-subprocess.js', import.meta.url));
const forwardedHeaders = ['content-type', 'cache-control', 'x-accel-buffering', 'set-cookie', 'retry-after'];

export function createIsolatedAskHandler({ databasePaths, configPath, localExportMode, isMaintenance, deadlineMs = 85_000, subprocessPath = workerPath }) {
  let worker, busy = false;
  const shutdown = () => {
    const child = worker?.child;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGKILL');
    return exited;
  };
  const start = paths => {
    const child = fork(subprocessPath, [], {
      execArgv: ['--max-old-space-size=384'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const token = randomUUID();
    const instance = { child, token };
    worker = instance;
    instance.ready = new Promise((resolve, reject) => {
      child.once('message', ({ port }) => resolve(port));
      child.once('error', reject);
      child.once('exit', () => {
        if (worker === instance) worker = undefined;
        reject(new Error('AI subprocess exited'));
      });
      child.send({ ...paths, token, configPath, localExportMode }, error => { if (error) reject(error); });
    });
    return instance;
  };

  const handler = async (req, res) => {
    const requestId = randomUUID();
    res.set('X-Request-Id', requestId);
    const errorPayload = (code, message, httpStatus) => ({ status: 'error', code, message, httpStatus });
    const maintenance = () => errorPayload('DATABASE_BUSY', 'Tanya AI sementara tidak tersedia karena pembaruan database sedang berlangsung.', 409);
    if (isMaintenance()) return res.status(409).json(maintenance());
    if (busy) return res.status(429).json(errorPayload('AI_BUSY', 'Layanan AI sedang memproses permintaan lain. Silakan coba sebentar lagi.', 429));
    const paths = databasePaths();
    if (!paths?.mainPath) return res.status(503).json(errorPayload('AI_DATABASE_UNAVAILABLE', 'Database kitab belum tersedia.', 503));
    if (Number(req.headers['content-length']) > 65536) return res.status(413).json(errorPayload('AI_INPUT_TOO_LARGE', 'Data pertanyaan terlalu besar.', 413));
    const payload = JSON.stringify(req.body ?? {});
    if (Buffer.byteLength(payload) > 65536) return res.status(413).json(errorPayload('AI_INPUT_TOO_LARGE', 'Data pertanyaan terlalu besar.', 413));

    busy = true;
    let upstream, response, done = false;
    const cleanup = () => {
      if (done) return false;
      done = true;
      clearTimeout(deadline);
      clearInterval(maintenanceCheck);
      busy = false;
      return true;
    };
    const fail = (error, recycle = false) => {
      if (!cleanup()) return;
      response?.unpipe(res);
      upstream?.destroy();
      if (recycle) {
        void shutdown();
        worker = undefined;
      }
      console.warn('[AI subprocess]', JSON.stringify({ requestId, code: error.code }));
      if (res.destroyed || res.writableEnded) return;
      if (!res.headersSent) return res.status(error.httpStatus).json(error);
      if (res.getHeader('content-type')?.includes('application/x-ndjson')) {
        res.end(`\n${JSON.stringify({ type: 'error', ...error })}\n`);
      } else {
        res.end(JSON.stringify(error));
      }
    };
    const unavailable = () => errorPayload('AI_PROCESS_UNAVAILABLE', 'Tanya AI sementara tidak tersedia. Silakan coba lagi.', 503);
    const deadline = setTimeout(() => fail(errorPayload('AI_PROCESS_TIMEOUT', 'Tanya AI melewati batas waktu. Silakan coba lagi.', 504), true), deadlineMs);
    const maintenanceCheck = setInterval(() => {
      if (isMaintenance()) return fail(maintenance(), true);
      const pid = worker?.child.pid;
      if (process.platform !== 'linux' || !pid) return;
      void readFile(`/proc/${pid}/status`, 'utf8').then(status => {
        const rssKiB = Number(/^VmRSS:\s*(\d+)/m.exec(status)?.[1]);
        if (rssKiB > 768 * 1024) fail(errorPayload('AI_PROCESS_MEMORY_LIMIT', 'Tanya AI sementara sibuk. Silakan coba lagi.', 503), true);
      }, () => {});
    }, 250);
    res.once('close', () => {
      if (!res.writableFinished) fail(errorPayload('CANCELLED', 'Permintaan dibatalkan.', 499), true);
    });
    try {
      const instance = worker ?? start(paths);
      const port = await instance.ready;
      if (done) return;
      upstream = http.request({ hostname: '127.0.0.1', port, method: 'POST', path: req.path, agent: false,
        headers: {
          'content-type': 'application/json', 'content-length': Buffer.byteLength(payload),
          'x-ai-private-token': instance.token, 'x-request-id': requestId,
          'x-forwarded-for': req.ip ?? 'unknown', 'x-forwarded-proto': req.secure ? 'https' : 'http',
          'x-ai-admin': req.isAdminActivity ? '1' : '0', 'x-ai-user-id': String(req.authUserId ?? ''),
          cookie: req.headers.cookie ?? '', 'user-agent': req.headers['user-agent'] ?? '',
        },
      }, incoming => {
        response = incoming;
        res.status(incoming.statusCode);
        for (const name of forwardedHeaders) if (incoming.headers[name] !== undefined) res.setHeader(name, incoming.headers[name]);
        incoming.once('error', () => fail(unavailable(), true));
        incoming.once('end', cleanup);
        incoming.pipe(res);
      });
      upstream.once('error', () => fail(unavailable(), true));
      upstream.end(payload);
    } catch {
      fail(unavailable(), true);
    }
  };
  handler.shutdown = shutdown;
  return handler;
}
