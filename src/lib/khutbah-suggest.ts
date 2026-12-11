/** A suggested theme split into parts, the beginnings of words that match what was typed marked as hits. */
export function highlightParts(theme: string, query: string): { text: string; hit: boolean }[] {
  const fold = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const typed = fold(query).split(/[^a-z0-9]+/).filter(word => word.length >= 2);
  const parts: { text: string; hit: boolean }[] = [];
  for (const piece of theme.split(/([^\p{L}\p{N}]+)/u)) {
    if (!piece) continue;
    const lower = fold(piece);
    const length = Math.max(0, ...typed.filter(word => lower.startsWith(word)).map(word => word.length));
    if (length) parts.push({ text: piece.slice(0, length), hit: true });
    if (length < piece.length) parts.push({ text: piece.slice(length), hit: false });
  }
  return parts;
}
