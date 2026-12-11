// Text helpers of the reader: finding a saved quotation in the page as shown (for highlights), sharing a
// quotation or a page, and the reading-out (text to speech) order of a page.

/** Whitespace-insensitive comparison: runs of space count as one, and line breaks as a space. */
export const squeeze = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Where `quote` sits across a list of text pieces (the text nodes of a page, in order): the piece and
 * offset of its first and last character, or null. Pieces are joined with a space, as separate lines
 * read; spacing differences between the quote and the page do not matter.
 */
export function locateQuote(pieces: string[], quote: string): { start: [number, number]; end: [number, number] } | null {
  const wanted = squeeze(quote);
  if (!wanted) return null;
  let flat = '';
  const map: [number, number][] = [];
  pieces.forEach((piece, index) => {
    if (flat && !flat.endsWith(' ')) { flat += ' '; map.push([index, 0]); }
    for (let i = 0; i < piece.length; i++) {
      const space = /\s/.test(piece[i]);
      if (space && (!flat || flat.endsWith(' '))) continue;
      flat += space ? ' ' : piece[i];
      map.push([index, i]);
    }
  });
  const at = flat.indexOf(wanted);
  if (at < 0) return null;
  const last = map[at + wanted.length - 1];
  return { start: map[at], end: [last[0], last[1] + 1] };
}

/** DOM ranges of every quote found under `root` (text inside buttons included, e.g. narrator links). */
export function quoteRanges(root: Node, quotes: string[]) {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  const pieces = nodes.map(node => node.data);
  return quotes.map(quote => {
    const found = locateQuote(pieces, quote);
    if (!found) return null;
    const range = document.createRange();
    const [si, so] = found.start, [ei, eo] = found.end;
    // A start mapped to a joining space (offset 0 of the next node) is still valid.
    range.setStart(nodes[si], Math.min(so, nodes[si].length));
    range.setEnd(nodes[ei], Math.min(eo, nodes[ei].length));
    return range;
  });
}

export interface ShareSource { bookTitle: string; part?: number; page?: number; url: string; sourceUrl?: string }
/** The text shared for a quotation (or a whole page when quote is empty): quote, book, place, link. */
export function shareText({ quote, source }: { quote?: string; source: ShareSource }) {
  const place = [source.part !== undefined ? `Jilid ${source.part}` : '', source.page !== undefined ? `Hal. ${source.page}` : ''].filter(Boolean).join(', ');
  return [quote ? `“${squeeze(quote)}”` : '', `— ${source.bookTitle}${place ? `, ${place}` : ''}`, source.sourceUrl ? `Sumber: ${source.sourceUrl}` : '', `Baca di al Maktabah as Sunniyyah: ${source.url}`]
    .filter(Boolean).join('\n\n');
}
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export const telegramLink = (text: string, url: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿ]/g;
/** The language a line is read out in: Arabic when most of its letters are Arabic. */
export function lineLanguage(text: string): 'ar' | 'id' {
  const letters = text.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (!letters) return 'id';
  return (text.match(ARABIC)?.length ?? 0) / letters.length > 0.5 ? 'ar' : 'id';
}
/** Pieces to read out: each non-empty line, long lines split at sentence ends (speech engines stop on very long text). */
export function speechChunks(lines: string[], max = 220) {
  const chunks: { line: number; text: string; lang: 'ar' | 'id' }[] = [];
  lines.forEach((raw, line) => {
    const text = squeeze(raw);
    if (!text) return;
    const lang = lineLanguage(text);
    const sentences = text.match(/[^.!?؟۔]+[.!?؟۔]*\s*/gu) ?? [text];
    let current = '';
    for (const sentence of sentences) {
      if (current && (current + sentence).length > max) { chunks.push({ line, text: current.trim(), lang }); current = ''; }
      current += sentence;
      while (current.length > max * 1.5) { const cut = current.lastIndexOf(' ', max) > 0 ? current.lastIndexOf(' ', max) : max; chunks.push({ line, text: current.slice(0, cut).trim(), lang }); current = current.slice(cut); }
    }
    if (current.trim()) chunks.push({ line, text: current.trim(), lang });
  });
  return chunks;
}
