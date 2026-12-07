// Buat Khutbah: naskah khutbah Jumat disusun tanpa teks karangan AI.
// Rukun mengikuti mazhab Syafi'i. Teks Arab di sini tetap (tidak dapat diubah dari halaman);
// ayat dan dalil selalu diambil dari database, tidak diketik di sini.

export interface KhutbahAyah {
  surah: number;
  surahName: string;
  from: number;
  verses: { no: number; text: string }[];
}
export interface KhutbahDalil {
  bkid: number;
  pageId: number;
  title: string;
  juz: number | string | null;
  page: number | string | null;
  text: string;
  translation?: string;
}
export interface KhutbahComposition { ayahTranslation: string; dalilTranslations: string[]; unrelatedDalil?: number[]; first: string; second: string }
export interface KhutbahDraft {
  theme: string;
  minutes: number;
  ayah: KhutbahAyah | null;
  translation: string;
  dalil: KhutbahDalil[];
  first: string;
  second: string;
}
export interface KhutbahBlock {
  kind: 'arabic' | 'latin';
  text: string;
  rukun?: string;
  placeholder?: boolean;
}
export interface KhutbahSection { title: string; blocks: KhutbahBlock[] }

export const KHUTBAH_STORAGE_KEY = 'maktabah-khutbah-draft-v1';
export const KHUTBAH_MINUTES = [7, 10, 15];
export const KHUTBAH_MAX_VERSES = 5;
export const KHUTBAH_MAX_DALIL = 6;
const WORDS_PER_MINUTE = 120;
const THEME_LIMIT = 150, TEXT_LIMIT = 30000;

export const FIRST_OPENING: KhutbahBlock[] = [
  { kind: 'arabic', rukun: 'Hamdalah', text: 'إِنَّ الْحَمْدَ لِلّٰهِ، نَحْمَدُهُ وَنَسْتَعِينُهُ وَنَسْتَغْفِرُهُ، وَنَعُوذُ بِاللّٰهِ مِنْ شُرُورِ أَنْفُسِنَا وَمِنْ سَيِّئَاتِ أَعْمَالِنَا، مَنْ يَهْدِهِ اللّٰهُ فَلَا مُضِلَّ لَهُ، وَمَنْ يُضْلِلْ فَلَا هَادِيَ لَهُ.' },
  { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
  { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
  { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ، فَقَدْ فَازَ الْمُتَّقُونَ.' },
];
const AYAH_INTRO = 'قَالَ اللّٰهُ تَعَالَى فِي الْقُرْآنِ الْكَرِيمِ:';
export const FIRST_CLOSING: KhutbahBlock = { kind: 'arabic', text: 'بَارَكَ اللّٰهُ لِي وَلَكُمْ فِي الْقُرْآنِ الْعَظِيمِ، وَنَفَعَنِي وَإِيَّاكُمْ بِمَا فِيهِ مِنَ الْآيَاتِ وَالذِّكْرِ الْحَكِيمِ. أَقُولُ قَوْلِي هٰذَا وَأَسْتَغْفِرُ اللّٰهَ الْعَظِيمَ لِي وَلَكُمْ، إِنَّهُ هُوَ الْغَفُورُ الرَّحِيمُ.' };
export const SECOND_OPENING: KhutbahBlock[] = [
  { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ.' },
  { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
  { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
  { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ.' },
];
export const SECOND_CLOSING: KhutbahBlock[] = [
  { kind: 'arabic', rukun: 'Doa untuk kaum mukminin', text: 'اَللّٰهُمَّ اغْفِرْ لِلْمُسْلِمِينَ وَالْمُسْلِمَاتِ، وَالْمُؤْمِنِينَ وَالْمُؤْمِنَاتِ، الْأَحْيَاءِ مِنْهُمْ وَالْأَمْوَاتِ.' },
  { kind: 'arabic', text: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً، وَفِي الْآخِرَةِ حَسَنَةً، وَقِنَا عَذَابَ النَّارِ.' },
  { kind: 'arabic', text: 'عِبَادَ اللّٰهِ، فَاذْكُرُوا اللّٰهَ الْعَظِيمَ يَذْكُرْكُمْ، وَاشْكُرُوهُ عَلَى نِعَمِهِ يَزِدْكُمْ، وَلَذِكْرُ اللّٰهِ أَكْبَرُ.' },
];

export const emptyKhutbah = (): KhutbahDraft => ({ theme: '', minutes: 10, ayah: null, translation: '', dalil: [], first: '', second: '' });

const arabicDigits = (value: number) => String(value).replace(/\d/g, digit => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
export const ayahText = (ayah: KhutbahAyah) => ayah.verses.map(verse => `${verse.text} ﴿${arabicDigits(verse.no)}﴾`).join(' ');
export const ayahLabel = (ayah: KhutbahAyah) => {
  const last = ayah.verses[ayah.verses.length - 1].no;
  return `QS. ${ayah.surahName} [${ayah.surah}]: ${ayah.from}${last > ayah.from ? `–${last}` : ''}`;
};
/** The requested consecutive verses, or null when the surah does not hold every one of them. */
export function pickVerses(verses: { ayah_no: number; text: string }[], from: number, to: number) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from >= KHUTBAH_MAX_VERSES) return null;
  const picked = verses.filter(v => v.ayah_no >= from && v.ayah_no <= to && v.text.trim()).map(v => ({ no: v.ayah_no, text: v.text.trim() }));
  return picked.length === to - from + 1 ? picked : null;
}

export const dalilKey = (item: Pick<KhutbahDalil, 'bkid' | 'pageId' | 'text'>) => `${item.bkid}:${item.pageId}:${item.text}`;
// The Arabic title is bidi-isolated so "juz" and "hlm." keep their order after it.
export const dalilLabel = (item: KhutbahDalil) => [`⁨${item.title.trim()}⁩`, item.juz ? `juz ${item.juz}` : '', item.page ? `hlm. ${item.page}` : ''].filter(Boolean).join(', ');
/** Adds the sentence, or removes it when it is already chosen. A full list stays unchanged. */
export function toggleDalil(list: KhutbahDalil[], item: KhutbahDalil) {
  const rest = list.filter(other => dalilKey(other) !== dalilKey(item));
  if (rest.length < list.length) return rest;
  return list.length < KHUTBAH_MAX_DALIL ? [...list, item] : list;
}

const body = (text: string, placeholder: string): KhutbahBlock =>
  text.trim() ? { kind: 'latin', text: text.trim() } : { kind: 'latin', text: placeholder, placeholder: true };

export function buildKhutbah(draft: KhutbahDraft): KhutbahSection[] {
  const ayah: KhutbahBlock[] = draft.ayah ? [
    { kind: 'arabic', text: AYAH_INTRO },
    { kind: 'arabic', rukun: 'Ayat Al-Qur’an', text: ayahText(draft.ayah) },
    { kind: 'latin', text: draft.translation.trim() ? `Artinya: “${draft.translation.trim()}” (${ayahLabel(draft.ayah)})` : `(${ayahLabel(draft.ayah)})` },
  ] : [{ kind: 'latin', text: '[Ayat Al-Qur’an belum dipilih]', placeholder: true }];
  const dalil = draft.dalil.flatMap((item): KhutbahBlock[] => [
    { kind: 'arabic', text: item.text },
    { kind: 'latin', text: item.translation?.trim() ? `Artinya: “${item.translation.trim()}” (${dalilLabel(item)})` : `(${dalilLabel(item)})` },
  ]);
  return [
    { title: 'Khutbah Pertama', blocks: [...FIRST_OPENING, ...ayah, ...dalil, body(draft.first, '[Isi khutbah pertama belum ditulis]'), FIRST_CLOSING] },
    { title: 'Khutbah Kedua', blocks: [...SECOND_OPENING, body(draft.second, '[Isi khutbah kedua belum ditulis]'), ...SECOND_CLOSING] },
  ];
}

export function khutbahText(draft: KhutbahDraft) {
  const sections = buildKhutbah(draft).map(section => `${section.title.toUpperCase()}\n\n${section.blocks.map(block => block.text).join('\n\n')}`);
  return [draft.theme.trim() ? `Khutbah Jumat: ${draft.theme.trim()}` : 'Khutbah Jumat', ...sections].join('\n\n');
}

export function missingParts(draft: KhutbahDraft) {
  const missing: string[] = [];
  if (!draft.ayah) missing.push('ayat Al-Qur’an (rukun)');
  if (!draft.first.trim()) missing.push('isi khutbah pertama');
  return missing;
}

/** Indonesian words the khatib wrote, compared with the room the chosen duration leaves for them. */
export function wordEstimate(draft: KhutbahDraft) {
  const words = [draft.translation, ...draft.dalil.map(item => item.translation || ''), draft.first, draft.second].join(' ').split(/\s+/).filter(Boolean).length;
  return { words, minutes: Math.round(words / WORDS_PER_MINUTE), target: draft.minutes * WORDS_PER_MINUTE };
}

/** What the server needs to compose: references only, it reloads every text itself. Null until theme and verse exist. */
export function composeRequest(draft: KhutbahDraft) {
  if (draft.theme.trim().length < 3 || !draft.ayah) return null;
  const { surah, from, verses } = draft.ayah;
  return { theme: draft.theme.trim(), minutes: draft.minutes, ayah: { surah, from, to: from + verses.length - 1 }, dalil: draft.dalil.map(({ bkid, pageId, text }) => ({ bkid, pageId, text })) };
}

/** Puts the result into the draft as it is now: the user may have changed verse or dalil while waiting. */
export function applyComposition(current: KhutbahDraft, sent: KhutbahDraft, result: KhutbahComposition): KhutbahDraft {
  const sameAyah = JSON.stringify(current.ayah) === JSON.stringify(sent.ayah);
  const translations = new Map(sent.dalil.map((item, index) => [dalilKey(item), result.dalilTranslations[index]]));
  return {
    ...current,
    // A translation the khatib typed is never overwritten.
    translation: current.translation.trim() || !sameAyah ? current.translation : result.ayahTranslation,
    dalil: current.dalil.map(item => translations.has(dalilKey(item)) ? { ...item, translation: translations.get(dalilKey(item)) } : item),
    first: result.first,
    second: result.second,
  };
}

const text = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';
function readAyah(value: any): KhutbahAyah | null {
  if (!value || !Number.isInteger(value.surah) || value.surah < 1 || value.surah > 114 || !Number.isInteger(value.from) || !Array.isArray(value.verses)) return null;
  if (!value.verses.length || value.verses.length > KHUTBAH_MAX_VERSES || !value.verses.every((v: any, i: number) => v && v.no === value.from + i && typeof v.text === 'string' && v.text)) return null;
  return { surah: value.surah, surahName: text(value.surahName, 60), from: value.from, verses: value.verses.map((v: any) => ({ no: v.no, text: v.text })) };
}

const reference = (value: unknown) => typeof value === 'number' || typeof value === 'string' ? value : null;
function readDalil(value: unknown): KhutbahDalil[] {
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && Number.isSafeInteger(item.bkid) && Number.isSafeInteger(item.pageId) && typeof item.text === 'string' && item.text)
    .slice(0, KHUTBAH_MAX_DALIL)
    .map(item => ({ bkid: item.bkid, pageId: item.pageId, title: text(item.title, 300), juz: reference(item.juz), page: reference(item.page), text: text(item.text, 2000), ...(item.translation ? { translation: text(item.translation, TEXT_LIMIT) } : {}) }));
}

export function loadKhutbah(storage: Pick<Storage, 'getItem'>): KhutbahDraft {
  try {
    const saved = JSON.parse(storage.getItem(KHUTBAH_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return emptyKhutbah();
    return {
      theme: text(saved.theme, THEME_LIMIT),
      minutes: KHUTBAH_MINUTES.includes(saved.minutes) ? saved.minutes : 10,
      ayah: readAyah(saved.ayah),
      translation: text(saved.translation, TEXT_LIMIT),
      dalil: readDalil(saved.dalil),
      first: text(saved.first, TEXT_LIMIT),
      second: text(saved.second, TEXT_LIMIT),
    };
  } catch { return emptyKhutbah(); }
}
export function saveKhutbah(storage: Pick<Storage, 'setItem'>, draft: KhutbahDraft) {
  try { storage.setItem(KHUTBAH_STORAGE_KEY, JSON.stringify(draft)); return true; } catch { return false; }
}
