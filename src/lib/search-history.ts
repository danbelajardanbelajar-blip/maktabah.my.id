import { useEffect, useState } from 'react';

const STORAGE_KEY = 'maktabah_local_searches_v2';
const UPDATE_EVENT = 'maktabah:local-searches-updated';

function getLocalSearches(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function setLocalSearches(queries: string[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queries));
    window.dispatchEvent(new Event(UPDATE_EVENT));
  } catch {
    // Searching still works when local storage is unavailable.
  }
}

export function saveLocalSearch(query: string) {
  const clean = query.trim();
  if (clean.length < 2) return;
  const otherQueries = getLocalSearches().filter(item => item.toLowerCase() !== clean.toLowerCase());
  setLocalSearches([clean, ...otherQueries].slice(0, 20));
}

export function removeLocalSearch(query: string) {
  const target = query.trim().toLowerCase();
  if (target) setLocalSearches(getLocalSearches().filter(item => item.toLowerCase() !== target));
}

export function useLocalSearches() {
  const [queries, setQueries] = useState(getLocalSearches);
  useEffect(() => {
    const update = () => setQueries(getLocalSearches());
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) update();
    };
    window.addEventListener(UPDATE_EVENT, update);
    window.addEventListener('storage', onStorage);
    update();
    return () => {
      window.removeEventListener(UPDATE_EVENT, update);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return queries;
}
