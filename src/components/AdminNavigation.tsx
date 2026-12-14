import { useEffect, useState } from 'react';
import {adminGroups,adminTitle} from '../lib/admin-navigation';
import type {AdminView} from '../lib/admin-navigation';

const SEEN_LOG_COUNTS_KEY = 'maktabah:admin-log-seen-counts';

function loadSeenLogCounts(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_LOG_COUNTS_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveSeenLogCounts(counts: Record<string, number>) {
  try { localStorage.setItem(SEEN_LOG_COUNTS_KEY, JSON.stringify(counts)); } catch { /* Optional storage. */ }
}

export function AdminNavigation({view,onNavigate,stats}:{view:AdminView;onNavigate:(view:AdminView)=>void;stats:Record<string,number>}) {
  const countKey:Record<string,string>={categories:'books',feedback:'feedback',requests:'requests',submissions:'submissions'};
  const [seenCounts, setSeenCounts] = useState<Record<string, number>>(loadSeenLogCounts);

  useEffect(() => {
    setSeenCounts(prev => {
      let changed = false;
      const next = { ...prev };
      for (const [key, val] of Object.entries(stats)) {
        if (!key.startsWith('log_') || typeof val !== 'number') continue;
        if (next[key] === undefined || (key === view && next[key] !== val)) {
          next[key] = val;
          changed = true;
        }
      }
      if (!changed) return prev;
      saveSeenLogCounts(next);
      return next;
    });
  }, [stats, view]);

  const handleSelect = (item: AdminView) => {
    const key = countKey[item] || item;
    const count = stats[key];
    if (item.startsWith('log_') && typeof count === 'number') {
      setSeenCounts(prev => {
        if (prev[item] === count) return prev;
        const next = { ...prev, [item]: count };
        saveSeenLogCounts(next);
        return next;
      });
    }
    onNavigate(item);
  };

  return <nav aria-label="Menu administrator" className="space-y-4 p-4">{adminGroups.map(group=><section key={group.label}><h2 className="text-xs font-bold uppercase tracking-wide text-gray-500 px-2 mb-2">{group.label}</h2><div className="flex flex-col gap-1">{group.views.map(item=>{const active=view===item||(item==='categories'&&['books','pages','edit_page'].includes(view));const count=stats[countKey[item]||item];const isLog=item.startsWith('log_');const lastSeen=isLog?seenCounts[item]:undefined;const delta=isLog&&typeof count==='number'&&typeof lastSeen==='number'&&count>lastSeen?count-lastSeen:0;const increased=!active&&delta>0;return <button key={item} onClick={()=>handleSelect(item)} aria-current={active?'page':undefined} title={increased?`Bertambah +${delta.toLocaleString('id-ID')} sejak terakhir diklik`:undefined} className={`text-left rounded-lg px-3 py-2.5 text-sm font-semibold flex items-center justify-between gap-2 transition-colors ${active?'bg-[var(--app-primary)] text-white':increased?'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100':'text-gray-700 hover:bg-gray-100'}`}><span>{item==='categories'?'Kategori & Kitab':adminTitle(item)}</span>{count!==undefined&&<span className={`text-xs shrink-0 ${increased?'rounded-full bg-emerald-600 text-white px-2 py-0.5 font-bold':'opacity-75'}`}>{count}{increased?` (+${delta})`:''}</span>}</button>;})}</div></section>)}</nav>;
}
