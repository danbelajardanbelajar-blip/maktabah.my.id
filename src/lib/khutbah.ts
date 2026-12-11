// Buat Khutbah: naskah Jumat, Idul Fitri, Idul Adha, dan nikah disusun tanpa teks Arab karangan AI.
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
/** A khutbah on NU Online used only for ideas; its text stays on the server and its link is cited. */
export interface KhutbahReference { url: string; title: string }
export interface KhutbahComposition { ayahTranslation: string; dalilTranslations: string[]; unrelatedDalil?: number[]; first: string; second?: string; reference?: KhutbahReference | null }
export type KhutbahType = 'jumat' | 'fitri' | 'adha' | 'nikah';
export type KhutbahLength = 'ringkas' | 'sedang' | 'panjang';
export type KhutbahLanguage = 'indonesia' | 'jawa';
export const KHUTBAH_TYPES: Record<KhutbahType, string> = { jumat: 'Jumat', fitri: 'Idul Fitri', adha: 'Idul Adha', nikah: 'Nikah' };
export const KHUTBAH_LENGTHS: Record<KhutbahLength, string> = { ringkas: 'Ringkas (±500 kata)', sedang: 'Sedang (±900 kata)', panjang: 'Panjang (±1.400 kata)' };
export const KHUTBAH_LANGUAGES: Record<KhutbahLanguage, string> = { indonesia: 'Bahasa Indonesia', jawa: 'Bahasa Jawa' };
export interface KhutbahDraft {
  type: KhutbahType;
  /** Verses the wedding khutbah always recites, loaded from the database. */
  fixed: KhutbahAyah[];
  savedId?: number;
  theme: string;
  language: KhutbahLanguage;
  openingIndex: number;
  length: KhutbahLength;
  minutes: number;
  ayah: KhutbahAyah | null;
  translation: string;
  dalil: KhutbahDalil[];
  reference: KhutbahReference | null;
  first: string;
  second: string;
  /** The compose request the current text answers; a different request makes the page compose again. */
  composedKey?: string;
  /** NU Online khutbah whose verse and hadith already filled the empty choices; never filled twice. */
  autoFilledFrom?: string;
}
export interface KhutbahBlock {
  kind: 'arabic' | 'latin';
  text: string;
  rukun?: string;
  placeholder?: boolean;
}
export interface KhutbahSection { title: string; blocks: KhutbahBlock[] }

export const KHUTBAH_STORAGE_KEY = 'maktabah-khutbah-draft-v1';
export const KHUTBAH_LOCAL_RECORDS_KEY = 'maktabah-khutbah-records-v1';
export const KHUTBAH_MINUTES = [5, 7, 10, 15, 20];
export interface LocalKhutbahRecord { id: string; title: string; updatedAt: string; draft: KhutbahDraft }
export const khutbahRecordTitle = (draft: Pick<KhutbahDraft, 'type' | 'theme'>) => `${khutbahName(draft)}: ${draft.theme.trim() || 'tanpa tema'}`;
export const KHUTBAH_MAX_VERSES = 5;
export const KHUTBAH_MAX_DALIL = 6;
const WORDS_PER_MINUTE = 120;
const THEME_LIMIT = 150, TEXT_LIMIT = 30000;

export const FIRST_OPENINGS: KhutbahBlock[][] = [
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'إِنَّ الْحَمْدَ لِلّٰهِ، نَحْمَدُهُ وَنَسْتَعِينُهُ وَنَسْتَغْفِرُهُ، وَنَعُوذُ بِاللّٰهِ مِنْ شُرُورِ أَنْفُسِنَا وَمِنْ سَيِّئَاتِ أَعْمَالِنَا، مَنْ يَهْدِهِ اللّٰهُ فَلَا مُضِلَّ لَهُ، وَمَنْ يُضْلِلْ فَلَا هَادِيَ لَهُ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ، فَقَدْ فَازَ الْمُتَّقُونَ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ، نَحْمَدُهُ وَنَشْكُرُهُ عَلَى نِعَمِهِ الظَّاهِرَةِ وَالْبَاطِنَةِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، شَهَادَةَ مَنْ يُؤْمِنُ بِالْغَيْبِ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى نَبِيِّنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَأَصْحَابِهِ وَمَنْ تَبِعَهُمْ بِإِحْسَانٍ إِلَى يَوْمِ الدِّينِ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْمُسْلِمُونَ، أُوصِيكُمْ وَإِيَّايَ بِتَقْوَى اللّٰهِ عَزَّ وَجَلَّ، وَطَاعَتِهِ فِي السِّرِّ وَالْعَلَنِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي هَدَانَا لِهٰذَا، وَمَا كُنَّا لِنَهْتَدِيَ لَوْلَا أَنْ هَدَانَا اللّٰهُ.' },
    { kind: 'arabic', text: 'وَأَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا وَنَبِيَّنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ خَاتَمِ الْأَنْبِيَاءِ وَالْمُرْسَلِينَ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، اِتَّقُوا اللّٰهَ حَقَّ تُقَاتِهِ وَلَا تَمُوتُنَّ إِلَّا وَأَنْتُمْ مُسْلِمُونَ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي أَنْعَمَ عَلَيْنَا بِنِعْمَةِ الْإِيمَانِ وَالْإِسْلَامِ، وَجَعَلَنَا مِنْ خَيْرِ أُمَّةٍ أُخْرِجَتْ لِلنَّاسِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ الْمَلِكُ الْحَقُّ الْمُبِينُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ الصَّادِقُ الْأَمِينُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَأَصْحَابِهِ الطَّاهِرِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْحَاضِرُونَ رَحِمَكُمُ اللّٰهُ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ، فَإِنَّ تَقْوَى اللّٰهِ خَيْرُ الزَّادِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ حَمْدًا كَثِيرًا طَيِّبًا مُبَارَكًا فِيهِ كَمَا يُحِبُّ رَبُّنَا وَيَرْضَى.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا وَمَوْلَانَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ صَلَاةً تَرْضَاهَا، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، اِتَّقُوا اللّٰهَ تَعَالَى وَأَطِيعُوهُ، فَإِنَّ اللّٰهَ مَعَ الَّذِينَ اتَّقَوْا وَالَّذِينَ هُمْ مُحْسِنُونَ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي جَعَلَ التَّقْوَى خَيْرَ لِبَاسٍ، وَأَمَرَ بِالْعَدْلِ وَالْإِحْسَانِ بَيْنَ النَّاسِ.' },
    { kind: 'arabic', text: 'نَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَنَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ، كَمَا صَلَّيْتَ عَلَى سَيِّدِنَا إِبْرَاهِيمَ وَعَلَى آلِ سَيِّدِنَا إِبْرَاهِيمَ، إِنَّكَ حَمِيدٌ مَجِيدٌ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْمُؤْمِنُونَ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ فِي كُلِّ حِينٍ وَأَوَانٍ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي خَلَقَ السَّمَاوَاتِ وَالْأَرْضَ وَجَعَلَ الظُّلُمَاتِ وَالنُّورَ، ثُمَّ الَّذِينَ كَفَرُوا بِرَبِّهِمْ يَعْدِلُونَ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ، نَبِيِّ الرَّحْمَةِ وَشَفِيعِ الْأُمَّةِ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ، وَالْتِزَامِ طَاعَتِهِ وَمَرْضَاتِهِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ حَمْدًا يُوَافِي نِعَمَهُ وَيُكَافِئُ مَزِيدَهُ، يَا رَبَّنَا لَكَ الْحَمْدُ كَمَا يَنْبَغِي لِجَلَالِ وَجْهِكَ وَعَظِيمِ سُلْطَانِكَ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ صَلَاةً تُنْجِينَا بِهَا مِنْ جَمِيعِ الْأَهْوَالِ وَالْآفَاتِ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْمُسْلِمُونَ، أُوصِيكُمْ وَإِيَّايَ بِتَقْوَى اللّٰهِ، فَاتَّقُوا اللّٰهَ لَعَلَّكُمْ تُفْلِحُونَ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي بِنِعْمَتِهِ تَتِمُّ الصَّالِحَاتُ، وَبِفَضْلِهِ تَتَنَزَّلُ الْخَيْرَاتُ وَالْبَرَكَاتُ.' },
    { kind: 'arabic', text: 'نَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَنَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ سَيِّدِ الْأَوَّلِينَ وَالْآخِرِينَ، وَعَلَى آلِهِ وَأَصْحَابِهِ الطَّيِّبِينَ الطَّاهِرِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، اِتَّقُوا اللّٰهَ وَرَاقِبُوهُ فِي السِّرِّ وَالْعَلَنِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ، الرَّحْمٰنِ الرَّحِيمِ، مَالِكِ يَوْمِ الدِّينِ، نَحْمَدُهُ وَنَسْتَعِينُهُ وَنَسْتَهْدِيهِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ الْبَشِيرُ النَّذِيرُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِهِ وَصَحْبِهِ، وَمَنِ اهْتَدَى بِهَدْيِهِ إِلَى يَوْمِ الدِّينِ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْحَاضِرُونَ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ الْعَلِيِّ الْعَظِيمِ.' },
  ],
];
export const FIRST_OPENING: KhutbahBlock[] = FIRST_OPENINGS[0];
const AYAH_INTRO = 'قَالَ اللّٰهُ تَعَالَى فِي الْقُرْآنِ الْكَرِيمِ:';
export const FIRST_CLOSING: KhutbahBlock = { kind: 'arabic', text: 'بَارَكَ اللّٰهُ لِي وَلَكُمْ فِي الْقُرْآنِ الْعَظِيمِ، وَنَفَعَنِي وَإِيَّاكُمْ بِمَا فِيهِ مِنَ الْآيَاتِ وَالذِّكْرِ الْحَكِيمِ. أَقُولُ قَوْلِي هٰذَا وَأَسْتَغْفِرُ اللّٰهَ الْعَظِيمَ لِي وَلَكُمْ، إِنَّهُ هُوَ الْغَفُورُ الرَّحِيمُ.' };
export const SECOND_OPENINGS: KhutbahBlock[][] = [
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ حَمْدًا كَثِيرًا كَمَا أَمَرَ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَأَصْحَابِهِ وَمَنْ تَبِعَهُمْ بِإِحْسَانٍ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْمُسْلِمُونَ، اِتَّقُوا اللّٰهَ فِيمَا أَمَرَ، وَانْتَهُوا عَمَّا نَهَى عَنْهُ وَزَجَرَ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي هَدَانَا لِهٰذَا، وَالصَّلَاةُ وَالسَّلَامُ عَلَى رَسُولِهِ الْمُصْطَفَى.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ خَاتَمِ النَّبِيِّينَ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ، فَقَدْ فَازَ الْمُتَّقُونَ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ، وَلِيِّ الصَّالِحِينَ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ الْمَلِكُ الْحَقُّ الْمُبِينُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَأَصْحَابِهِ الطَّاهِرِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْحَاضِرُونَ، اِتَّقُوا اللّٰهَ حَقَّ تُقَاتِهِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ حَمْدًا يَلِيقُ بِجَلَالِهِ وَعَظِيمِ سُلْطَانِهِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ وَطَاعَتِهِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ عَلَى إِحْسَانِهِ، وَالشُّكْرُ لَهُ عَلَى تَوْفِيقِهِ وَامْتِنَانِهِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ، وَسَلِّمْ تَسْلِيمًا كَثِيرًا.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْمُؤْمِنُونَ، أُوصِيكُمْ وَإِيَّايَ بِتَقْوَى اللّٰهِ عَزَّ وَجَلَّ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي أَمَرَنَا بِالصَّلَاةِ وَالسَّلَامِ عَلَى خَيْرِ الْأَنَامِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَأَصْحَابِهِ أَجْمَعِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، اِتَّقُوا اللّٰهَ وَاعْلَمُوا أَنَّ اللّٰهَ شَدِيدُ الْعِقَابِ وَأَنَّ اللّٰهَ غَفُورٌ رَحِيمٌ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ نَحْمَدُهُ وَنَسْتَعِينُهُ وَنَسْتَغْفِرُهُ، وَنَتُوبُ إِلَيْهِ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِهِ وَصَحْبِهِ، صَلَاةً دَائِمَةً مُتَلَازِمَةً إِلَى يَوْمِ الدِّينِ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْمُسْلِمُونَ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ وَطَاعَتِهِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ وَكَفَى، وَالصَّلَاةُ وَالسَّلَامُ عَلَى نَبِيِّنَا الْمُصْطَفَى.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ سَيِّدَنَا مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِهِ وَصَحْبِهِ وَمَنْ تَبِعَهُمْ بِإِحْسَانٍ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا عِبَادَ اللّٰهِ، أُوصِيكُمْ وَنَفْسِي بِتَقْوَى اللّٰهِ فِي السِّرِّ وَالْعَلَنِ.' },
  ],
  [
    { kind: 'arabic', rukun: 'Hamdalah', text: 'اَلْحَمْدُ لِلّٰهِ الَّذِي خَتَمَ بِالْبَاقِيَاتِ الصَّالِحَاتِ أَعْمَالَ الْمُتَّقِينَ.' },
    { kind: 'arabic', text: 'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ.' },
    { kind: 'arabic', rukun: 'Shalawat', text: 'اَللّٰهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِهِ وَأَصْحَابِهِ الطَّاهِرِينَ.' },
    { kind: 'arabic', rukun: 'Wasiat takwa', text: 'أَمَّا بَعْدُ، فَيَا أَيُّهَا الْحَاضِرُونَ، اِتَّقُوا اللّٰهَ حَقَّ التَّقْوَى.' },
  ],
];
export const SECOND_OPENING: KhutbahBlock[] = SECOND_OPENINGS[0];
export const SECOND_CLOSING: KhutbahBlock[] = [
  { kind: 'arabic', rukun: 'Doa untuk kaum mukminin', text: 'اَللّٰهُمَّ اغْفِرْ لِلْمُسْلِمِينَ وَالْمُسْلِمَاتِ، وَالْمُؤْمِنِينَ وَالْمُؤْمِنَاتِ، الْأَحْيَاءِ مِنْهُمْ وَالْأَمْوَاتِ.' },
  { kind: 'arabic', text: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً، وَفِي الْآخِرَةِ حَسَنَةً، وَقِنَا عَذَابَ النَّارِ.' },
  { kind: 'arabic', text: 'عِبَادَ اللّٰهِ، فَاذْكُرُوا اللّٰهَ الْعَظِيمَ يَذْكُرْكُمْ، وَاشْكُرُوهُ عَلَى نِعَمِهِ يَزِدْكُمْ، وَلَذِكْرُ اللّٰهِ أَكْبَرُ.' },
];

// The verses customarily recited in a wedding khutbah: [surah, first, last].
export const NIKAH_VERSES: [number, number, number][] = [[3, 102, 102], [4, 1, 1], [33, 70, 71]];
const takbir = (count: number): KhutbahBlock => ({ kind: 'arabic', text: Array(count).fill('اَللّٰهُ أَكْبَرُ').join('، ') + '، وَلِلّٰهِ الْحَمْدُ.' });
export const khutbahName = (draft: Pick<KhutbahDraft, 'type'>) => `Khutbah ${KHUTBAH_TYPES[draft.type]}`;

export const emptyKhutbah = (): KhutbahDraft => ({ type: 'jumat', fixed: [], theme: '', language: 'indonesia', openingIndex: 0, length: 'sedang', minutes: 10, ayah: null, translation: '', dalil: [], reference: null, first: '', second: '' });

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

const quoted = (ayah: KhutbahAyah): KhutbahBlock[] => [
  { kind: 'arabic', text: ayahText(ayah) },
  { kind: 'latin', text: `(${ayahLabel(ayah)})` },
];

const TASHKEEL = '[\\u064B-\\u065F\\u0670\\u0640]*';
const SANAD_START = new RegExp(`^(?:[وف]?${TASHKEEL}(?:ح${TASHKEEL}د${TASHKEEL}ث${TASHKEEL}ن${TASHKEEL}[اي]|أ${TASHKEEL}خ${TASHKEEL}ب${TASHKEEL}ر${TASHKEEL}ن${TASHKEEL}[اي]|ا${TASHKEEL}خ${TASHKEEL}ب${TASHKEEL}ر${TASHKEEL}ن${TASHKEEL}[اي]))`, 'u');
const MATAN_START = new RegExp(`(?:ق${TASHKEEL}ا${TASHKEEL}ل${TASHKEEL}|ي${TASHKEEL}ق${TASHKEEL}و${TASHKEEL}ل${TASHKEEL}|س${TASHKEEL}م${TASHKEEL}ع${TASHKEEL}ت${TASHKEEL}|أ${TASHKEEL}ن${TASHKEEL}|ا${TASHKEEL}ن${TASHKEEL}|ع${TASHKEEL}ن${TASHKEEL})\\s+(?:ر${TASHKEEL}س${TASHKEEL}و${TASHKEEL}ل${TASHKEEL}\\s+ا${TASHKEEL}ل${TASHKEEL}ل${TASHKEEL}ه|ا${TASHKEEL}ل${TASHKEEL}ن${TASHKEEL}ب${TASHKEEL}ي)`, 'u');

/** Trims a leading narrator chain (sanad) so the quoted hadith starts at the matan. */
export function stripHadithSanad(text: string): string {
  const trimmed = text.trim();
  if (!SANAD_START.test(trimmed)) return trimmed;
  const match = MATAN_START.exec(trimmed);
  if (!match || match.index === 0 || match.index > 360) return trimmed;
  return trimmed.slice(match.index).trim();
}

const renderDalilBlocks = (item: KhutbahDalil, artPrefix: string): KhutbahBlock[] => [
  { kind: 'arabic', text: stripHadithSanad(item.text) },
  { kind: 'latin', text: item.translation?.trim() ? `${artPrefix}: “${item.translation.trim()}” (${dalilLabel(item)})` : `(${dalilLabel(item)})` },
];

const renderAyahBlocks = (ayah: KhutbahAyah, translation: string, artPrefix: string): KhutbahBlock[] => [
  { kind: 'arabic', text: ayahText(ayah) },
  { kind: 'latin', text: translation.trim() ? `${artPrefix}: “${translation.trim()}” (${ayahLabel(ayah)})` : `(${ayahLabel(ayah)})` },
];

function bodyWithDalil(text: string, placeholder: string, dalil: KhutbahDalil[], ayah: KhutbahAyah | null, translation: string, artPrefix: string): KhutbahBlock[] {
  const inlineAyah = ayah ? renderAyahBlocks(ayah, translation, artPrefix) : [];
  if (!text.trim()) {
    return [
      { kind: 'latin', text: placeholder, placeholder: true },
      ...(translation.trim() ? inlineAyah : []),
      ...dalil.flatMap(item => renderDalilBlocks(item, artPrefix)),
    ];
  }
  const blocks: KhutbahBlock[] = [];
  const usedDalil = new Set<number>();
  let usedAyah = false;
  const marker = /\[\[(AYAT|DALIL:(\d+))\]\]/g;
  let last = 0;
  for (const match of text.matchAll(marker)) {
    const before = text.slice(last, match.index).trim();
    if (before) blocks.push({ kind: 'latin', text: before });
    if (match[1] === 'AYAT') {
      if (ayah && !usedAyah) { usedAyah = true; blocks.push(...inlineAyah); }
    } else {
      const idx = Number(match[2]);
      if (idx >= 1 && idx <= dalil.length && !usedDalil.has(idx)) {
        usedDalil.add(idx);
        blocks.push(...renderDalilBlocks(dalil[idx - 1], artPrefix));
      }
    }
    last = match.index + match[0].length;
  }
  const tail = text.slice(last).trim();
  if (tail) blocks.push({ kind: 'latin', text: tail });
  const unplacedAyah = !usedAyah && ayah && translation.trim() ? inlineAyah : [];
  const remaining = [
    ...unplacedAyah,
    ...dalil.flatMap((item, i) => usedDalil.has(i + 1) ? [] : renderDalilBlocks(item, artPrefix)),
  ];
  if (remaining.length) {
    if (!usedDalil.size && !usedAyah && blocks.length === 1 && blocks[0].text.includes('\n\n')) {
      const splitAt = blocks[0].text.indexOf('\n\n');
      const firstPara = blocks[0].text.slice(0, splitAt).trim();
      const restParas = blocks[0].text.slice(splitAt + 2).trim();
      return [{ kind: 'latin', text: firstPara }, ...remaining, ...(restParas ? [{ kind: 'latin' as const, text: restParas }] : [])];
    }
    blocks.push(...remaining);
  }
  return blocks;
}

type ScriptToken = { type: 'text'; text: string } | { type: 'ayah' } | { type: 'dalil'; n: number };
/** A part of the AI script the khatib may keep or drop: the opening, the verse, one dalil with its explanation, the closing. */
export interface KhutbahSegment { kind: 'intro' | 'ayah' | 'dalil' | 'closing'; dalil?: number; tokens: ScriptToken[]; blocks: KhutbahBlock[] }

function scriptTokens(text: string): ScriptToken[] {
  const tokens: ScriptToken[] = [];
  const pushText = (chunk: string) => chunk.split(/\n{2,}/).map(part => part.trim()).filter(Boolean).forEach(part => tokens.push({ type: 'text', text: part }));
  let last = 0;
  for (const match of text.matchAll(/\[\[(AYAT|DALIL:(\d+))\]\]/g)) {
    pushText(text.slice(last, match.index));
    tokens.push(match[1] === 'AYAT' ? { type: 'ayah' } : { type: 'dalil', n: Number(match[2]) });
    last = match.index + match[0].length;
  }
  pushText(text.slice(last));
  return tokens;
}
const serializeTokens = (tokens: ScriptToken[]) => tokens.map(token => token.type === 'text' ? token.text : token.type === 'ayah' ? '[[AYAT]]' : `[[DALIL:${token.n}]]`).join('\n\n');

/**
 * The first khutbah split into parts: a lead-in ending with a colon goes with the dalil it introduces,
 * explanation after a dalil stays with it, and the last paragraph of a longer part is the closing.
 * Dalil the text never places are listed last, as in the script.
 */
export function khutbahSegments(draft: KhutbahDraft): KhutbahSegment[] {
  const segments: Omit<KhutbahSegment, 'blocks'>[] = [{ kind: 'intro', tokens: [] }];
  const placed = new Set<number>();
  let ayahPlaced = false;
  for (const token of scriptTokens(draft.first)) {
    const current = segments[segments.length - 1];
    if (token.type === 'text') { current.tokens.push(token); continue; }
    if (token.type === 'ayah' ? !draft.ayah || ayahPlaced : token.n < 1 || token.n > draft.dalil.length || placed.has(token.n)) continue;
    if (token.type === 'ayah') ayahPlaced = true; else placed.add(token.n);
    const leadIn = current.tokens.at(-1);
    const moved = leadIn?.type === 'text' && /:\s*$/.test(leadIn.text) ? [current.tokens.pop()!] : [];
    segments.push({ kind: token.type === 'ayah' ? 'ayah' : 'dalil', ...(token.type === 'dalil' ? { dalil: token.n } : {}), tokens: [...moved, token] });
  }
  const tail = segments[segments.length - 1];
  if (tail.kind !== 'intro' && tail.tokens.filter(token => token.type === 'text').length > 1 && tail.tokens.at(-1)?.type === 'text')
    segments.push({ kind: 'closing', tokens: [tail.tokens.pop()!] });
  draft.dalil.forEach((_, i) => { if (!placed.has(i + 1)) segments.push({ kind: 'dalil', dalil: i + 1, tokens: [{ type: 'dalil', n: i + 1 }] }); });
  const artPrefix = draft.language === 'jawa' ? 'Tegesipun' : 'Artinya';
  return segments.filter(segment => segment.tokens.length).map(segment => ({
    ...segment,
    blocks: segment.tokens.flatMap((token): KhutbahBlock[] => token.type === 'text' ? [{ kind: 'latin', text: token.text }]
      : token.type === 'ayah' ? renderAyahBlocks(draft.ayah!, draft.translation, artPrefix)
      : renderDalilBlocks(draft.dalil[token.n - 1], artPrefix)),
  }));
}

/** Drops one dalil with its explanation, renumbering the markers of the dalil after it. */
export function removeDalilSegment(draft: KhutbahDraft, n: number): KhutbahDraft {
  const segments = khutbahSegments(draft);
  const target = segments.find(item => item.kind === 'dalil' && item.dalil === n);
  if (!target) return draft;
  const placed = new Set(scriptTokens(draft.first).flatMap(token => token.type === 'dalil' ? [token.n] : []));
  const kept = segments.filter(item => item !== target).flatMap(item => item.tokens)
    // Dalil the text never placed are listed but not written into it.
    .filter(token => token.type !== 'dalil' || placed.has(token.n))
    .map(token => token.type === 'dalil' && token.n > n ? { ...token, n: token.n - 1 } : token);
  const next = { ...draft, first: serializeTokens(kept), dalil: draft.dalil.filter((_, i) => i !== n - 1) };
  return draft.composedKey ? { ...next, composedKey: composeKey(next) } : next;
}

/** Cited after the script, not read aloud: the NU Online khutbah the ideas came from. */
const referenceSection = (draft: KhutbahDraft): KhutbahSection[] => draft.reference ? [{
  title: 'Rujukan',
  blocks: [{ kind: 'latin', text: `Sebagian gagasan uraian merujuk pada naskah NU Online: “${draft.reference.title}”, ${draft.reference.url}` }],
}] : [];

export function buildKhutbah(draft: KhutbahDraft): KhutbahSection[] {
  const nikah = draft.type === 'nikah';
  const artPrefix = draft.language === 'jawa' ? 'Tegesipun' : 'Artinya';
  const firstOpening = FIRST_OPENINGS[draft.openingIndex] ?? FIRST_OPENINGS[0];
  const secondOpening = SECOND_OPENINGS[draft.openingIndex] ?? SECOND_OPENINGS[0];
  // Before the first Indonesian/Javanese text: keep only the Arabic verse (rukun) without translation.
  const ayah: KhutbahBlock[] = draft.ayah ? [
    { kind: 'arabic', text: AYAH_INTRO },
    { kind: 'arabic', rukun: 'Ayat Al-Qur’an', text: ayahText(draft.ayah) },
    { kind: 'latin', text: `(${ayahLabel(draft.ayah)})` },
  ] : nikah ? [] : [{ kind: 'latin', text: '[Ayat Al-Qur’an belum dipilih]', placeholder: true }];
  if (nikah) {
    // A wedding khutbah is a single sunnah khutbah: no pillar labels and no second part.
    const opening = [...firstOpening.slice(0, 3), secondOpening[3], { kind: 'arabic' as const, text: AYAH_INTRO }];
    const verses = draft.fixed.length ? draft.fixed.flatMap(quoted) : [{ kind: 'latin' as const, text: '[Ayat khutbah nikah belum dimuat]', placeholder: true }];
    const blocks = [...opening, ...verses, ...ayah, ...bodyWithDalil(draft.first, '[Isi khutbah nikah belum ditulis]', draft.dalil, draft.ayah, draft.translation, artPrefix),
      { kind: 'arabic' as const, text: 'أَقُولُ قَوْلِي هٰذَا وَأَسْتَغْفِرُ اللّٰهَ الْعَظِيمَ لِي وَلَكُمْ، إِنَّهُ هُوَ الْغَفُورُ الرَّحِيمُ.' }];
    return [{ title: 'Khutbah Nikah', blocks: blocks.map(({ rukun: _rukun, ...block }: KhutbahBlock) => block) }, ...referenceSection(draft)];
  }
  const eid = draft.type !== 'jumat';
  return [
    { title: 'Khutbah Pertama', blocks: [...(eid ? [takbir(9)] : []), ...firstOpening, ...ayah, ...bodyWithDalil(draft.first, '[Isi khutbah pertama belum ditulis]', draft.dalil, draft.ayah, draft.translation, artPrefix), FIRST_CLOSING] },
    { title: 'Khutbah Kedua', blocks: [...(eid ? [takbir(7)] : []), ...secondOpening, ...SECOND_CLOSING] },
    ...referenceSection(draft),
  ];
}

/** The script as previewed, for the Word and print outputs. */
export function khutbahDocument(draft: KhutbahDraft) {
  return {
    title: draft.theme.trim() ? `${khutbahName(draft)}: ${draft.theme.trim()}` : khutbahName(draft),
    sections: buildKhutbah(draft).map(section => ({ title: section.title, blocks: section.blocks.map(({ kind, text }) => ({ kind, text })) })),
  };
}
const escapeHtml = (value: string) => value.replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
export function khutbahPrintHtml(draft: KhutbahDraft) {
  const { title, sections } = khutbahDocument(draft);
  const body = sections.map(section => `<h2>${escapeHtml(section.title)}</h2>${section.blocks.map(block => block.kind === 'arabic'
    ? `<p dir="rtl" lang="ar">${escapeHtml(block.text)}</p>` : `<p dir="auto" class="latin">${escapeHtml(block.text)}</p>`).join('')}`).join('');
  return `<!doctype html><html lang="id"><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title><style>@page{margin:18mm}body{font:12pt/1.6 Calibri,Arial,sans-serif;color:#000}h1{font-size:16pt;text-align:center}h2{font-size:13pt;border-bottom:1px solid #999;break-after:avoid}p[lang=ar]{font:19pt/2 "Traditional Arabic",Amiri,"Noto Naskh Arabic",serif;text-align:justify}.latin{white-space:pre-wrap;text-align:justify}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
}

export function khutbahText(draft: KhutbahDraft) {
  const sections = buildKhutbah(draft).map(section => `${section.title.toUpperCase()}\n\n${section.blocks.map(block => block.text).join('\n\n')}`);
  return [draft.theme.trim() ? `${khutbahName(draft)}: ${draft.theme.trim()}` : khutbahName(draft), ...sections].join('\n\n');
}

export function missingParts(draft: KhutbahDraft) {
  const missing: string[] = [];
  if (draft.type === 'nikah') {
    if (!draft.fixed.length) missing.push('ayat khutbah nikah');
    if (!draft.first.trim()) missing.push('isi khutbah');
    return missing;
  }
  if (!draft.ayah) missing.push('ayat Al-Qur’an (rukun)');
  if (!draft.first.trim()) missing.push('isi khutbah pertama');
  return missing;
}

/** Words the khatib wrote, compared with the room the chosen duration leaves for them. */
export function wordEstimate(draft: KhutbahDraft) {
  const cleanFirst = draft.first.replace(/\[\[(?:AYAT|DALIL:\d+)\]\]/g, ' ');
  const words = [draft.translation, ...draft.dalil.map(item => item.translation || ''), cleanFirst].join(' ').split(/\s+/).filter(Boolean).length;
  return { words, minutes: Math.round(words / WORDS_PER_MINUTE), target: draft.minutes * WORDS_PER_MINUTE };
}

/** What the server needs to compose: references only, it reloads every text itself. Null until theme and verse exist. */
export function composeRequest(draft: KhutbahDraft) {
  if (draft.theme.trim().length < 3 || !draft.ayah) return null;
  const { surah, from, verses } = draft.ayah;
  return { type: draft.type, theme: draft.theme.trim(), language: draft.language, length: draft.length, minutes: draft.minutes, ayah: { surah, from, to: from + verses.length - 1 }, dalil: draft.dalil.map(({ bkid, pageId, text }) => ({ bkid, pageId, text })), ...(draft.reference ? { reference: { url: draft.reference.url } } : {}) };
}

/** Raised when matching improves, so a draft whose earlier attempt found nothing is tried once more. */
const FILL_VERSION = 3;
export const filledMark = (url: string) => `${url}#v${FILL_VERSION}`;
/** The NU Online khutbah to take verse and hadith from when the khatib chose none; null when nothing is missing. */
export function referenceToFill(draft: KhutbahDraft): KhutbahReference | null {
  if (!draft.reference || draft.autoFilledFrom === filledMark(draft.reference.url)) return null;
  return !draft.ayah || !draft.dalil.length ? draft.reference : null;
}

/** Fills only what is empty; the verse and hadith come from the databases, matched to the NU Online quotations. */
export function fillFromReference(draft: KhutbahDraft, url: string, found: { ayah: KhutbahAyah | null; dalil: KhutbahDalil[] }): KhutbahDraft {
  const ayah = draft.ayah ?? found.ayah;
  return {
    ...draft,
    ayah,
    translation: draft.ayah ? draft.translation : '',
    dalil: draft.dalil.length ? draft.dalil : found.dalil.slice(0, KHUTBAH_MAX_DALIL).map(({ bkid, pageId, title, juz, page, text }) => ({ bkid, pageId, title, juz, page, text })),
    autoFilledFrom: filledMark(url),
  };
}

/** Identifies what a script was composed from, so a changed verse, dalil, reference or length composes again. */
export const composeKey = (draft: KhutbahDraft) => {
  const request = composeRequest(draft);
  return request ? JSON.stringify(request) : '';
};

/** True when verse, dalil, reference or length changed after the AI script was written (or none exists yet). */
export function scriptOutdated(draft: KhutbahDraft) {
  const key = composeKey(draft);
  return Boolean(key) && (draft.composedKey ? draft.composedKey !== key : !draft.first.trim());
}

/** Dalil (1-based) the explanation never places: they would follow the text with no explanation. */
export function undiscussedDalil(draft: KhutbahDraft): number[] {
  if (!draft.first.trim()) return [];
  const placed = new Set([...draft.first.matchAll(/\[\[DALIL:(\d+)\]\]/g)].map(match => Number(match[1])));
  return draft.dalil.flatMap((_, i) => placed.has(i + 1) ? [] : [i + 1]);
}

/** Drops the given dalil (1-based) from the draft, renumbering the markers of the rest. */
export function removeDalil(draft: KhutbahDraft, numbers: number[]): KhutbahDraft {
  return [...numbers].sort((a, b) => b - a).reduce((current, n) => removeDalilSegment(current, n), draft);
}

/** Asks the Naskah AI step to write a new script even though nothing changed. */
export const requestRecompose = (draft: KhutbahDraft): KhutbahDraft => ({ ...draft, composedKey: 'susun-ulang' });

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
    second: '',
  };
}

const text = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';
function readAyah(value: any): KhutbahAyah | null {
  if (!value || !Number.isInteger(value.surah) || value.surah < 1 || value.surah > 114 || !Number.isInteger(value.from) || !Array.isArray(value.verses)) return null;
  if (!value.verses.length || value.verses.length > KHUTBAH_MAX_VERSES || !value.verses.every((v: any, i: number) => v && v.no === value.from + i && typeof v.text === 'string' && v.text)) return null;
  return { surah: value.surah, surahName: text(value.surahName, 60), from: value.from, verses: value.verses.map((v: any) => ({ no: v.no, text: v.text })) };
}

const reference = (value: unknown) => typeof value === 'number' || typeof value === 'string' ? value : null;
const NU_HOSTS = new Set(['islam.nu.or.id', 'nu.or.id', 'www.nu.or.id']);
function readReference(value: any): KhutbahReference | null {
  if (!value || typeof value.url !== 'string' || typeof value.title !== 'string' || !value.title.trim()) return null;
  try {
    const url = new URL(value.url);
    return url.protocol === 'https:' && NU_HOSTS.has(url.hostname) ? { url: url.toString().slice(0, 500), title: text(value.title, 300) } : null;
  } catch { return null; }
}
function readDalil(value: unknown): KhutbahDalil[] {
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && Number.isSafeInteger(item.bkid) && Number.isSafeInteger(item.pageId) && typeof item.text === 'string' && item.text)
    .slice(0, KHUTBAH_MAX_DALIL)
    .map(item => ({ bkid: item.bkid, pageId: item.pageId, title: text(item.title, 300), juz: reference(item.juz), page: reference(item.page), text: text(item.text, 2000), ...(item.translation ? { translation: text(item.translation, TEXT_LIMIT) } : {}) }));
}

export function sanitizeKhutbahDraft(saved: unknown): KhutbahDraft {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return emptyKhutbah();
  const s = saved as Record<string, unknown>;
  return {
    type: Object.hasOwn(KHUTBAH_TYPES, String(s.type)) ? (s.type as KhutbahType) : 'jumat',
    fixed: (Array.isArray(s.fixed) ? s.fixed.slice(0, NIKAH_VERSES.length) : []).map(readAyah).filter((item: KhutbahAyah | null): item is KhutbahAyah => item !== null),
    ...(Number.isSafeInteger(s.savedId) ? { savedId: s.savedId as number } : {}),
    theme: text(s.theme, THEME_LIMIT),
    language: Object.hasOwn(KHUTBAH_LANGUAGES, String(s.language)) ? (s.language as KhutbahLanguage) : 'indonesia',
    openingIndex: Number.isInteger(s.openingIndex) && (s.openingIndex as number) >= 0 && (s.openingIndex as number) < FIRST_OPENINGS.length ? (s.openingIndex as number) : 0,
    length: Object.hasOwn(KHUTBAH_LENGTHS, String(s.length)) ? (s.length as KhutbahLength) : 'sedang',
    minutes: KHUTBAH_MINUTES.includes(s.minutes as number) ? (s.minutes as number) : 10,
    ayah: readAyah(s.ayah),
    translation: text(s.translation, TEXT_LIMIT),
    dalil: readDalil(s.dalil),
    reference: readReference(s.reference),
    ...(typeof s.composedKey === 'string' && s.composedKey ? { composedKey: s.composedKey.slice(0, 5000) } : {}),
    ...(typeof s.autoFilledFrom === 'string' && s.autoFilledFrom ? { autoFilledFrom: s.autoFilledFrom.slice(0, 500) } : {}),
    first: text(s.first, TEXT_LIMIT),
    second: text(s.second, TEXT_LIMIT),
  };
}

export function loadKhutbah(storage: Pick<Storage, 'getItem'>): KhutbahDraft {
  try {
    return sanitizeKhutbahDraft(JSON.parse(storage.getItem(KHUTBAH_STORAGE_KEY) || 'null'));
  } catch { return emptyKhutbah(); }
}
export function saveKhutbah(storage: Pick<Storage, 'setItem'>, draft: KhutbahDraft) {
  try { storage.setItem(KHUTBAH_STORAGE_KEY, JSON.stringify(draft)); return true; } catch { return false; }
}

const hasDraftContent = (draft: KhutbahDraft) => Boolean(draft.theme.trim() || draft.first.trim() || draft.ayah || draft.dalil.length);

export function loadLocalKhutbahRecords(storage: Pick<Storage, 'getItem'>): LocalKhutbahRecord[] {
  try {
    const raw = storage.getItem(KHUTBAH_LOCAL_RECORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(item => item && typeof item === 'object' && typeof item.id === 'string' && item.id)
          .slice(0, 50)
          .map(item => {
            const draft = sanitizeKhutbahDraft(item.draft);
            return {
              id: item.id,
              title: typeof item.title === 'string' && item.title.trim() ? item.title.slice(0, 200) : khutbahRecordTitle(draft),
              updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
              draft,
            };
          });
      }
    }
    const legacy = loadKhutbah(storage);
    if (hasDraftContent(legacy)) {
      return [{ id: 'local-legacy', title: khutbahRecordTitle(legacy), updatedAt: new Date().toISOString(), draft: legacy }];
    }
    return [];
  } catch { return []; }
}

export function saveLocalKhutbahRecords(storage: Pick<Storage, 'setItem'>, records: LocalKhutbahRecord[]) {
  try { storage.setItem(KHUTBAH_LOCAL_RECORDS_KEY, JSON.stringify(records.slice(0, 50))); return true; } catch { return false; }
}

export function upsertLocalKhutbahRecord(records: LocalKhutbahRecord[], id: string | undefined, draft: KhutbahDraft): { id: string; records: LocalKhutbahRecord[] } {
  const nextId = id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const entry: LocalKhutbahRecord = { id: nextId, title: khutbahRecordTitle(draft), updatedAt: new Date().toISOString(), draft };
  return { id: nextId, records: [entry, ...records.filter(item => item.id !== nextId)].slice(0, 50) };
}

export function deleteLocalKhutbahRecord(records: LocalKhutbahRecord[], id: string): LocalKhutbahRecord[] {
  return records.filter(item => item.id !== id);
}
