// Reader display settings kept with the other display settings (Settings page and the reader's "Aa" panel).

export const LINE_HEIGHTS = [1.6, 1.9, 2.2, 2.6, 3] as const;
export const TEXT_WIDTHS = { narrow: { label: 'Sempit', css: '42rem' }, normal: { label: 'Sedang', css: '56rem' }, wide: { label: 'Lebar', css: '80rem' } } as const;
export type TextWidth = keyof typeof TEXT_WIDTHS;
export type ReadMode = 'page' | 'scroll';

/** The reader's layout from stored settings; anything missing or unknown falls back to the defaults. */
export function readerDisplay(settings: Record<string, unknown> | undefined) {
  const line = Number(settings?.readerLineHeight);
  const width = settings?.readerWidth as string;
  return {
    lineHeight: (LINE_HEIGHTS as readonly number[]).includes(line) ? line : 2.2,
    width: (width in TEXT_WIDTHS ? width : 'normal') as TextWidth,
    mode: (settings?.readerMode === 'scroll' ? 'scroll' : 'page') as ReadMode,
  };
}

/** Keys that move between pages; typing in a field, or with Ctrl/Alt/Meta, never turns a page. */
export function pageKey(event: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; target?: EventTarget | null }, mode: ReadMode) {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  const target = event.target as HTMLElement | null;
  if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return null;
  // In continuous scrolling the arrows, Page Up/Down, Home and End scroll as usual.
  if (mode === 'scroll') return null;
  const keys: Record<string, 'next' | 'prev' | 'first' | 'last'> = { ArrowRight: 'next', PageDown: 'next', ArrowLeft: 'prev', PageUp: 'prev', Home: 'first', End: 'last' };
  return keys[event.key] ?? null;
}
