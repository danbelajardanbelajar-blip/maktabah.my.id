// Turns what a visitor typed into FTS5 and LIKE patterns that accept Arabic spelling variants.
export const stripHarakat = (text) => text ? text.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]/g, '') : '';

const ALEFS = ['ا', 'أ', 'إ', 'آ'];
const YA = ['ي', 'ى'];
const HA = ['ه', 'ة'];
// Every alef multiplies the variants by four. Real words stay far below these limits; without them a word of
// a dozen alefs built millions of strings and stalled the server for every visitor.
export const MAX_WORD_VARIATIONS = 512;
export const MAX_QUERY_VARIATIONS = 2048;
const MAX_PHRASE_VARIATIONS = 128;

/** Spelling variants of a word. Once `max` is reached the remaining letters are kept as typed. */
export const generateWordVariations = (word, max = MAX_WORD_VARIATIONS) => {
  if (!word) return [''];
  let current = [''];
  for (let i = 0; i < word.length; i++) {
    const c = word[i];
    let options = [c];
    if (ALEFS.includes(c)) options = ALEFS;
    else if (i === word.length - 1) {
      if (YA.includes(c)) options = YA;
      else if (HA.includes(c)) options = HA;
    }
    if (current.length * options.length > max) options = [c];
    current = current.flatMap(prefix => options.map(option => prefix + option));
  }
  return current;
};

const phraseVariations = (variants) => {
  let current = [''];
  for (const options of variants) {
    if (current.length * options.length > MAX_PHRASE_VARIATIONS) return []; // Too many: the phrase is searched as typed.
    current = current.flatMap(prefix => options.map(option => prefix ? prefix + ' ' + option : option));
  }
  return current;
};

const anyOf = (list) => '(' + list.map(item => '"' + item + '"').join(' OR ') + ')';

export const buildFtsMatch = (query) => {
  const cleanQuery = stripHarakat(query);
  const isQuoted = cleanQuery.includes('"');
  const safeQuery = cleanQuery.replace(/"/g, '');
  const words = safeQuery.split(/\s+/).filter(w => w.length > 0);
  if (words.length === 0) return { exactPhrase: '', andMatch: '', cleanQuery };

  let budget = MAX_QUERY_VARIATIONS;
  const variants = words.map(word => {
    const list = generateWordVariations(word, Math.max(1, Math.min(MAX_WORD_VARIATIONS, budget)));
    budget -= list.length;
    return list;
  });
  const phrases = phraseVariations(variants);
  const single = isQuoted || words.length === 1;
  const exactPhrase = phrases.length > 0 && (single || phrases.length <= 64) ? anyOf(phrases) : '"' + safeQuery + '"';
  const andMatch = single ? '' : '(' + variants.map(anyOf).join(' AND ') + ') NOT ' + exactPhrase;
  return { exactPhrase, andMatch, cleanQuery };
};

export const buildLikeMatch = (query) => {
  let clean = stripHarakat(query);
  clean = clean.replace(/[اأإآ]/g, '_');
  clean = clean.replace(/[يى](?=\s|$)/g, '_');
  clean = clean.replace(/[هة](?=\s|$)/g, '_');
  return clean;
};
