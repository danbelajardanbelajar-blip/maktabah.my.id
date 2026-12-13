// Shared by the React app and the standalone privacy page. No React dependency.
const routes = new Set(['beranda','cari','katalog','quran','perawi','kutub-hadis','penulis','tentang','privasi','pengaturan','lainnya','tanya-ai','masukan','permintaan-kitab','kirim-kitab','koleksi','donasi','buat-khutbah','khutbah-nu-online']);
const parameters = new Set(['q','cat','filter','id','page','mode','filters','scope','books','cats','excluded','surah','ayat','view','book','century','initial','year','sort','group','edition','matching','source','listPage','bpage','available','notcats','notbooks']);
const prefix = 'maktabah-analytics-v1:';
const lifetime = 24 * 60 * 60 * 1000;

export function visitPath(href) {
  const url = new URL(href);
  if (/^\/privacy-policy(?:\/|\.html)?$/.test(url.pathname)) return '/privacy-policy';
  const [route, query = ''] = url.hash.replace(/^#\/?/, '').split('?');
  // The reader records the actual page only after its content loads successfully.
  if (route.startsWith('read/') || route === 'admin' || route.startsWith('admin/') || (!route && url.searchParams.get('admin') === '1')) return null;
  const path = routes.has(route) ? route : 'beranda';
  const params = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(query)) {
    if (parameters.has(key) && value) params.set(key, value.slice(0, key === 'q' ? 200 : 300));
  }
  params.sort();
  return ('/' + path + (params.size ? '?' + params : '')).slice(0, 2000);
}

export function trackPath(href) {
  const url = new URL(href);
  if (/^\/privacy-policy(?:\/|\.html)?$/.test(url.pathname)) return '/privacy-policy';
  const [route] = url.hash.replace(/^#\/?/, '').split('?');
  if (route === 'admin' || route.startsWith('admin/') || (!route && url.searchParams.get('admin') === '1')) return null;
  if (route.startsWith('read/')) return ('/' + route).slice(0, 2000);
  return visitPath(href);
}

function isAdminSession() {
  try { return Boolean(globalThis.localStorage?.getItem('adminToken')?.trim()); } catch { return false; }
}

export function createLogClient({fetch: send, storage, now = Date.now, randomId = () => globalThis.crypto?.randomUUID?.() || `event-${Date.now()}-${Math.random().toString(36).slice(2)}`, schedule = setTimeout, cancel = clearTimeout}) {
  const pending = new Map();
  let running = false, timer, stopped = false;
  const remove = id => { pending.delete(id); try { storage?.removeItem(prefix + id); } catch { /* Memory remains usable. */ } };
  const restore = () => {
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(prefix)) continue;
        try {
          const event = JSON.parse(storage.getItem(key));
          if (event?.event_id && event.path && ['visit','action'].includes(event.kind)) pending.set(event.event_id, event);
        } catch { /* Ignore damaged entries. */ }
      }
    } catch { /* Storage may be disabled. */ }
  };
  const persist = event => { try { storage?.setItem(prefix + event.event_id, JSON.stringify(event)); } catch { /* Keep in memory. */ } };
  const flush = async () => {
    if (stopped || running) return;
    running = true;
    if (timer) cancel(timer);
    restore();
    try {
      for (const event of pending.values()) {
        if (now() - event.at > lifetime || event.at > now() + 60000) { remove(event.event_id); continue; }
        if (event.next > now()) continue;
        try {
          let userToken = '';
          try { userToken = globalThis.localStorage?.getItem('userToken') || ''; } catch {}
          const response = await send(event.kind === 'action' ? '/api/log/site-action' : '/api/log/visit', {
            method: 'POST',
            headers: {'Content-Type':'application/json', ...(userToken ? {Authorization: `Bearer ${userToken}`} : {})},
            credentials:'same-origin', keepalive:true,
            signal: AbortSignal.timeout(8000), body: JSON.stringify({event_id:event.event_id,path:event.path,...(event.action ? {action:event.action} : {}),...(event.target ? {target:event.target} : {}),...(event.meta ? {meta:event.meta} : {})}),
          });
          // A network success with an HTML error page is not an acknowledgement.
          const reply = response.ok ? await response.json() : null;
          if (reply?.success === true || [400,401,403,404,413,422].includes(response.status)) { remove(event.event_id); continue; }
        } catch { /* Offline, timeout, or lost acknowledgement: retry the same ID. */ }
        if (!pending.has(event.event_id)) continue; // An in-flight event may have been evicted at the queue limit.
        event.attempt = (event.attempt || 0) + 1;
        event.next = now() + Math.min(60000, 1000 * 2 ** Math.min(event.attempt, 6));
        persist(event);
      }
    } finally {
      running = false;
      if (!stopped && pending.size) {
        const next = Math.min(...[...pending.values()].map(event => event.next || now()));
        timer = schedule(() => { void flush(); }, Math.max(500, next - now()));
      }
    }
  };
  const enqueue = (kind, path, action, extra) => {
    if (stopped) return;
    restore();
    while (pending.size >= 100) remove(pending.keys().next().value);
    const event = {event_id:randomId(),kind,path,...(action ? {action} : {}),...(extra?.target ? {target:extra.target} : {}),...(extra?.meta ? {meta:extra.meta} : {}),at:now(),attempt:0,next:0};
    pending.set(event.event_id,event); persist(event); void flush();
  };
  return { enqueue, flush, size:() => pending.size, stop:() => { stopped = true; if(timer)cancel(timer); } };
}

let client, lastPath;
function browserClient() {
  if (!client) {
    let storage;
    try { storage = window.sessionStorage; } catch { /* Optional. */ }
    client = createLogClient({fetch:(...args)=>window.fetch(...args),storage});
  }
  return client;
}
function extractClickInfo(rawTarget) {
  if (!rawTarget || typeof rawTarget !== 'object') return null;
  if (typeof rawTarget.closest === 'function' && (rawTarget.closest('[data-admin-panel]') || rawTarget.closest('[aria-label="Panel administrator"]'))) return null;
  let el = typeof rawTarget.closest === 'function'
    ? rawTarget.closest('a,button,[role="button"],[role="tab"],[role="menuitem"],[role="link"],[role="option"],summary,label,input[type="button"],input[type="submit"],input[type="checkbox"],input[type="radio"],select,[data-track-click]')
    : null;
  if (!el) {
    let cur = rawTarget;
    for (let i = 0; i < 4 && cur && cur.tagName !== 'BODY' && cur.tagName !== 'HTML'; i += 1) {
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (cls.includes('cursor-pointer') || (typeof cur.tabIndex === 'number' && cur.tabIndex >= 0)) { el = cur; break; }
      cur = cur.parentElement;
    }
  }
  if (!el) return null;
  const tag = String(el.tagName || '').toLowerCase() || 'element';
  const attr = name => (typeof el.getAttribute === 'function' ? el.getAttribute(name) : '') || '';
  const rawLabel = attr('data-track-label') || attr('aria-label') || attr('title') || el.innerText || el.textContent || attr('alt') || attr('value') || attr('href') || tag;
  const target = String(rawLabel).replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!target) return null;
  const href = attr('href').slice(0, 300);
  const role = attr('role').slice(0, 40);
  const id = typeof el.id === 'string' ? el.id.slice(0, 80) : '';
  const meta = { tag, ...(href ? { href } : {}), ...(id ? { id } : {}), ...(role ? { role } : {}) };
  return { el, target, meta };
}

export function recordVisit(path) {
  if (!path || path === lastPath || isAdminSession()) return;
  lastPath = path;
  browserClient().enqueue('visit',path);
}
export function recordSiteAction(action) {
  if (isAdminSession()) return;
  if (['qris_view','qris_download'].includes(action)) browserClient().enqueue('action','/donasi/qris',action);
}
export function recordClick(path, target, meta) {
  if (!path || !target || isAdminSession()) return;
  browserClient().enqueue('action', path, 'click', { target: String(target).slice(0, 160), ...(meta && typeof meta === 'object' ? { meta } : {}) });
}
export function startVisitTracking() {
  let lastClickEl = null, lastClickAt = 0;
  const track = () => recordVisit(visitPath(window.location.href));
  const resume = () => { void browserClient().flush(); };
  const pageShow = event => { if(event.persisted) { lastPath = undefined; track(); } resume(); };
  const visible = () => { if(document.visibilityState === 'visible')resume(); };
  const handleClick = event => {
    if (isAdminSession()) return;
    const path = trackPath(window.location.href);
    if (!path) return;
    const info = extractClickInfo(event?.target);
    if (!info) return;
    const now = Date.now();
    if (info.el === lastClickEl && now - lastClickAt < 250) return;
    lastClickEl = info.el; lastClickAt = now;
    recordClick(path, info.target, info.meta);
  };
  for (const event of ['hashchange','popstate','maktabah:location','maktabah:navigate']) window.addEventListener(event,track);
  window.addEventListener('online',resume); window.addEventListener('pageshow',pageShow);
  document.addEventListener('visibilitychange',visible);
  document.addEventListener('click',handleClick,true);
  track(); resume();
  return () => {
    for (const event of ['hashchange','popstate','maktabah:location','maktabah:navigate'])window.removeEventListener(event,track);
    window.removeEventListener('online',resume); window.removeEventListener('pageshow',pageShow);
    document.removeEventListener('visibilitychange',visible);
    document.removeEventListener('click',handleClick,true);
  };
}
