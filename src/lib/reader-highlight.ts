// Highlighting of search words in book text.
// Words are matched on the visible text only (DOM text nodes), never on tag names, attributes or entities,
// so a query such as "class", "span" or "amp" can no longer corrupt the page HTML.

/** One look for every search hit in the reader, its side panel and Kutub Hadis results. */
export const HIGHLIGHT_MARK_CLASS = 'reader-hit bg-amber-200 text-amber-950 rounded px-0.5';

const MAX_TERMS = 12;
const MAX_TERM_LENGTH = 64;
// Harakat, superscript alif, hamza above/below and tatweel may appear between letters of the text.
const IGNORED_MARKS = '[\\u064B-\\u065F\\u0670\\u0640]*';
const STRIP_MARKS = /[ً-ٰٟـ]/g;
const LETTER_VARIANTS: Record<string, string> = {
  'ا': '[اأإآٱ]', 'أ': '[اأإآٱ]', 'إ': '[اأإآٱ]', 'آ': '[اأإآٱ]', 'ٱ': '[اأإآٱ]',
  'ة': '[ةه]', 'ه': '[ةه]',
  // Same letter groups as the in-book search (server/book-search.js), so every page it finds is highlighted.
  'ي': '[يىئ]', 'ى': '[يىئ]', 'ئ': '[يىئ]',
  'و': '[وؤ]', 'ؤ': '[وؤ]',
};
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Words to highlight: search syntax (quotes, *, parentheses…) and harakat removed, longest first. */
export function highlightTerms(query: unknown): string[] {
  if (typeof query !== 'string') return [];
  const words = query.replace(STRIP_MARKS, '').replace(/["'“”«»*()[\]{}+^~:]/g, ' ').split(/\s+/)
    .map(word => word.trim().slice(0, MAX_TERM_LENGTH)).filter(Boolean);
  const unique = [...new Set(words.map(word => word.toLocaleLowerCase()))];
  // A one-letter word (e.g. the conjunction و) would light up the whole page; keep it only if it is all we have.
  const meaningful = unique.filter(word => [...word].length > 1);
  return (meaningful.length ? meaningful : unique).sort((a, b) => b.length - a.length).slice(0, MAX_TERMS);
}

export function highlightPattern(term: string): string {
  return [...term].map(char => (LETTER_VARIANTS[char] || escapeRegex(char)) + IGNORED_MARKS).join('');
}

/** One case-insensitive regex for all words, or null when there is nothing to highlight. */
export function highlightRegex(query: unknown): RegExp | null {
  const terms = highlightTerms(query);
  return terms.length ? new RegExp(terms.map(highlightPattern).join('|'), 'giu') : null;
}

/** Non-overlapping [start, end) ranges of hits in plain text. */
export function highlightRanges(text: string, regex: RegExp | null): Array<[number, number]> {
  if (!regex || !text) return [];
  const ranges: Array<[number, number]> = [];
  regex.lastIndex = 0;
  for (const match of text.matchAll(regex)) {
    if (!match[0]) continue;
    const start = match.index ?? 0;
    ranges.push([start, start + match[0].length]);
    if (ranges.length >= 2000) break;
  }
  return ranges;
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'TD', 'TH', 'TR', 'TABLE', 'TBODY', 'THEAD', 'UL', 'OL', 'BLOCKQUOTE', 'HR', 'BR']);
const blockOf = (node: Node, root: Node) => {
  for (let element = node.parentNode; element && element !== root; element = element.parentNode) {
    if (element.nodeType === 1 && BLOCK_TAGS.has((element as Element).tagName)) return element;
  }
  return root;
};

function wrap(node: Text, start: number, end: number) {
  if (end < node.length) node.splitText(end);
  const hit = start > 0 ? node.splitText(start) : node;
  const mark = node.ownerDocument.createElement('mark');
  mark.className = HIGHLIGHT_MARK_CLASS;
  hit.replaceWith(mark);
  mark.append(hit);
}

/**
 * Wraps hits in <mark> inside a parsed fragment. Text that runs across inline tags (<b>, <font>…) in the
 * same block is matched as one string; a line break or block boundary always ends a run.
 * Text already inside <mark> or a button is left alone.
 */
export function highlightNodes(root: Node, query: unknown) {
  const regex = highlightRegex(query);
  if (!regex) return;
  const document = root.ownerDocument || (root as Document);
  const walker = document.createTreeWalker(root, 1 | 4); // elements and text
  const runs: Text[][] = [];
  let run: Text[] = [], block: Node | null = null;
  const close = () => { if (run.length) runs.push(run); run = []; block = null; };
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === 1) { if (BLOCK_TAGS.has((node as Element).tagName)) close(); continue; }
    const text = node as Text;
    if (text.parentElement?.closest('mark,button,script,style')) { close(); continue; }
    const owner = blockOf(text, root);
    if (block !== null && owner !== block) close();
    block = owner;
    run.push(text);
  }
  close();
  for (const nodes of runs) {
    const starts: number[] = [];
    let joined = '';
    for (const node of nodes) { starts.push(joined.length); joined += node.data; }
    const ranges = highlightRanges(joined, regex);
    // Last hit first, last node first: splitting keeps the earlier part in the original node, so offsets stay valid.
    for (let r = ranges.length - 1; r >= 0; r--) {
      const [from, to] = ranges[r];
      for (let i = nodes.length - 1; i >= 0; i--) {
        const offset = starts[i], length = nodes[i].data.length;
        const start = Math.max(from, offset), end = Math.min(to, offset + length);
        if (start < end) wrap(nodes[i], start - offset, end - offset);
      }
    }
  }
}
