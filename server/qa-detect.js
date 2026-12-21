// Tanya Jawab: finds question/answer pairs in a book's pages.
// Rule (requested by the site owner): a line that starts with "pertanyaan", followed later in the book
// (same page or a following page) by a line that starts with "jawaban", is one question/answer pair.
// Leading numbering or punctuation ("1.", "b.", "**", "-") before the keyword is allowed; the keyword must be a
// whole word ("pertanyaannya" does not count). Case is ignored.

/** Bump when the rule changes: every book is scanned again under the new version. */
export const QA_INDEX_VERSION = 'qa-1';
export const MAX_ITEMS_PER_BOOK = 200;
const MAX_QUESTION = 280;

const QUESTION_LINE = /^[^\p{L}]*(?:\p{L}[.)]\s*)?pertanyaan(?!\p{L})/iu;
const ANSWER_LINE = /^[^\p{L}]*(?:\p{L}[.)]\s*)?jawaban(?!\p{L})/iu;
const KEYWORD_REST = /^[^\p{L}]*(?:\p{L}[.)]\s*)?(?:pertanyaan|jawaban)[\s:：.)\-–—]*/iu;

/** Page text as plain lines: <br> and block tags become line breaks, other tags are removed. */
export function pageLines(nass) {
  return String(nass || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|h[1-6]|li|tr|blockquote)(?:\s[^>]*)?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .split(/\r\n?|\n/)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export const isQuestionLine = line => QUESTION_LINE.test(line);
export const isAnswerLine = line => ANSWER_LINE.test(line);

const clip = text => text.length > MAX_QUESTION ? `${text.slice(0, MAX_QUESTION - 1).trimEnd()}…` : text;

/**
 * Scans pages in reading order ({id, nass}) and returns the number of pairs and the questions
 * (page id and the question text, at most MAX_ITEMS_PER_BOOK). A question with no answer after it is not counted.
 */
export function findQaPairs(pages) {
  const items = [];
  let pairs = 0;
  let pending = null; // the latest question waiting for an answer: {pageId, text, collecting}
  for (const page of pages) {
    const raw = String(page?.nass || '');
    // Fast path: a page with neither keyword cannot start or finish a pair, but it may continue a question text.
    if (!pending && !/pertanyaan/i.test(raw)) continue;
    for (const line of pageLines(raw)) {
      if (isQuestionLine(line)) {
        const text = line.replace(KEYWORD_REST, '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
        pending = { pageId: page.id, text, collecting: text.length < 40 };
      } else if (isAnswerLine(line)) {
        if (pending) {
          pairs += 1;
          if (items.length < MAX_ITEMS_PER_BOOK) items.push({ pageId: pending.pageId, question: clip(pending.text || 'Pertanyaan') });
          pending = null;
        }
      } else if (pending?.collecting) {
        // A heading on its own line ("Pertanyaan:"): the question is the text below it.
        pending.text = pending.text ? `${pending.text} ${line}` : line;
        if (pending.text.length >= 120) pending.collecting = false;
      }
    }
  }
  return { pairs, items };
}
