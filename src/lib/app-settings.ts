// Display settings shared by the Settings page and the book reader.
// `fontSize` is the reader font size: the reader's A+/A- buttons and the Settings page edit the same value.
export const SETTINGS_STORAGE_KEY = 'maktabah_settings';
export const READER_FONT_SIZE = {min: 16, max: 64, default: 24, readerStep: 4, settingsStep: 2} as const;

export type AppSettings = {arabicFont: string; latinFont: string; theme: string; fontSize: number; [key: string]: unknown};
export const DEFAULT_SETTINGS: AppSettings = {arabicFont: 'Amiri', latinFont: 'Inter', theme: 'green', fontSize: READER_FONT_SIZE.default};

export function normalizeReaderFontSize(value: unknown, fallback: number = READER_FONT_SIZE.default): number {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return fallback;
  return Math.min(READER_FONT_SIZE.max, Math.max(READER_FONT_SIZE.min, Math.round(number)));
}

export function stepReaderFontSize(current: unknown, delta: number): number {
  return normalizeReaderFontSize(normalizeReaderFontSize(current) + delta);
}

// Corrupt, partial or foreign values never break the app: unknown keys are kept, missing ones get defaults.
export function parseStoredSettings(raw: string | null): AppSettings {
  let saved: unknown = null;
  try { saved = raw ? JSON.parse(raw) : null; } catch { saved = null; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {...DEFAULT_SETTINGS};
  const values = saved as Record<string, unknown>;
  const text = (key: 'arabicFont' | 'latinFont' | 'theme') => typeof values[key] === 'string' && values[key] ? values[key] as string : DEFAULT_SETTINGS[key];
  return {...values, arabicFont: text('arabicFont'), latinFont: text('latinFont'), theme: text('theme'), fontSize: normalizeReaderFontSize(values.fontSize)};
}

type StorageLike = {getItem: (key: string) => string | null; setItem: (key: string, value: string) => void};
export function loadSettings(storage: StorageLike): AppSettings {
  try { return parseStoredSettings(storage.getItem(SETTINGS_STORAGE_KEY)); } catch { return {...DEFAULT_SETTINGS}; }
}
export function saveSettings(storage: StorageLike, settings: AppSettings) {
  try { storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings)); } catch { /* Storage full or disabled: settings stay in memory for this visit. */ }
}
export const sameSettings = (a: AppSettings, b: AppSettings) => JSON.stringify(a) === JSON.stringify(b);
