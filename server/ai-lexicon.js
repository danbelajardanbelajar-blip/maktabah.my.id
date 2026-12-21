/**
 * Domain lexicon for AI retrieval & topic locking.
 * Aliases constrain search terms and biography disambiguation only; no religious ruling is encoded here.
 */
export const AI_TOPICS = [
  ['witir', 'witr', 'وتر', 'الوتر'],
  ['tarawih', 'taraweh', 'تراويح', 'التراويح'],
  ['tahajud', 'tahajjud', 'تهجد', 'التهجد'],
  ['dhuha', 'duha', 'ضحى', 'الضحى'],
  ['zakat', 'zakah', 'زكاة', 'الزكاة'],
  ['wudhu', 'wudu', 'wudlu', 'وضوء', 'الوضوء'],
  ['puasa', 'shaum', 'saum', 'صوم', 'الصوم', 'صيام', 'الصيام'],
  ['itikaf', 'iktikaf', 'tikaf', 'اعتكاف', 'الاعتكاف', 'معتكف', 'المعتكف'],
  ['haji', 'hajj', 'حج', 'الحج'],
  ['umrah', 'umroh', 'عمرة', 'العمرة'],
  ['nikah', 'menikah', 'pernikahan', 'نكاح', 'النكاح', 'زواج', 'الزواج'],
  ['talak', 'talaq', 'cerai', 'طلاق', 'الطلاق'],
  ['riba', 'ربا', 'الربا'],
  ['tayamum', 'tayammum', 'تيمم', 'التيمم'],
  ['qunut', 'قنوت', 'القنوت'],
  ['qurban', 'kurban', 'udhiyah', 'أضحية', 'الأضحية', 'اضحية', 'الاضحية'],
  ['haid', 'haidh', 'حيض', 'الحيض'],
  ['jumat', 'jumuah', 'jum\'at', 'جمعة', 'الجمعة'],
  ['jenazah', 'janaiz', 'mayit', 'جنازة', 'الجنازة', 'جنائز', 'الجنائز'],
];

/**
 * Well-known scholars whose nisba (e.g. الشافعي, البخاري) also appears in thousands of later scholars'
 * names. Biography queries first look for the full name next to the nisba.
 */
export const AI_PEOPLE = [
  { test: /الشافعي|\b(?:asy[-\s]?)?s[yh]afi['’\u02bc]?i[iy]?\b|\bshafi['’\u02bc]?i\b/iu, match: 'NEAR("محمد بن إدريس" "الشافعي", 5)', words: ['محمد بن إدريس', 'الشافعي'] },
  { test: /[أا]ب[وي] حنيفة|\babu\s+hanifa?h?\b/iu, match: 'NEAR("النعمان بن ثابت" "حنيفة", 8)', words: ['النعمان بن ثابت', 'حنيفة'] },
  { test: /مالك بن [أا]نس|الإمام مالك|\bimam\s+malik\b/iu, match: '"مالك بن أنس"', words: ['مالك بن أنس'] },
  { test: /ابن حنبل|بن حنبل|الإمام [أا]حمد|\bimam\s+ahmad\b|\bahmad\s+bin\s+hanbal\b/iu, match: '("أحمد بن حنبل" OR "أحمد بن محمد بن حنبل")', words: ['أحمد بن حنبل', 'أحمد بن محمد بن حنبل'] },
  { test: /البخاري|\bbukhari\b/iu, match: 'NEAR("محمد بن إسماعيل" "البخاري", 5)', words: ['محمد بن إسماعيل', 'البخاري'] },
  { test: /مسلم بن الحجاج|الإمام مسلم|\bimam\s+muslim\b/iu, match: '"مسلم بن الحجاج"', words: ['مسلم بن الحجاج'] },
  { test: /النووي|\bnawawi\b/iu, match: 'NEAR("يحيى بن شرف" "النووي", 6)', words: ['يحيى بن شرف', 'النووي'] },
  { test: /الغزالي|\bghazal[iy]\b/iu, match: '("أبو حامد الغزالي" OR NEAR("محمد بن محمد" "الغزالي", 6))', words: ['أبو حامد', 'الغزالي'] },
  { test: /الترمذي|\btirmidzi\b|\btirmidhi\b/iu, match: 'NEAR("محمد بن عيسى" "الترمذي", 6)', words: ['محمد بن عيسى', 'الترمذي'] },
  { test: /[أا]ب[وي] داود|\babu\s+da[wu]u?d\b/iu, match: 'NEAR("سليمان بن الأشعث" "داود", 6)', words: ['سليمان بن الأشعث', 'أبو داود'] },
  { test: /النسائي|\bnasa['’\u02bc]?i\b/iu, match: 'NEAR("أحمد بن شعيب" "النسائي", 6)', words: ['أحمد بن شعيب', 'النسائي'] },
  { test: /ابن ماجه|ابن ماجة|\bibnu?\s+majah\b/iu, match: 'NEAR("محمد بن يزيد" "ماجه", 6)', words: ['محمد بن يزيد', 'ابن ماجه'] },
  { test: /البيهقي|\bbaihaqi\b/iu, match: 'NEAR("أحمد بن الحسين" "البيهقي", 6)', words: ['أحمد بن الحسين', 'البيهقي'] },
  { test: /ابن حجر العسقلاني|العسقلاني|\bibnu?\s+hajar\b|\basqalani\b/iu, match: 'NEAR("أحمد بن علي" "حجر", 6)', words: ['أحمد بن علي', 'ابن حجر'] },
  { test: /السيوطي|\bsuyut[hi]i?\b/iu, match: 'NEAR("عبد الرحمن" "السيوطي", 6)', words: ['عبد الرحمن', 'السيوطي'] },
  { test: /ابن القيم|ابن قيم الجوزية|\bibnul?\s+qayyim\b/iu, match: 'NEAR("محمد بن أبي بكر" "القيم", 8)', words: ['محمد بن أبي بكر', 'ابن القيم'] },
];

/**
 * Popular Latin book title aliases mapped to their Arabic titles in books_meta.
 * Allows queries like "menurut fathul muin ..." to lock retrieval to فتح المعين.
 */
export const AI_BOOK_ALIASES = [
  { test: /\bfathul\s+mu['’\u02bc]?in\b/iu, title: 'فتح المعين' },
  { test: /\bfathul\s+qarib\b|\bfath\s+al-?qarib\b/iu, title: 'فتح القريب' },
  { test: /\bsafinatun\s+najah\b|\bsafinah\b/iu, title: 'سفينة النجاة' },
  { test: /\bihya\s+ulum[iu]ddin\b/iu, title: 'إحياء علوم الدين' },
  { test: /\briyadhus\s+shalihin\b|\briyad\s+al-?salihin\b/iu, title: 'رياض الصالحين' },
  { test: /\bsh?ahih\s+bukhari\b/iu, title: 'صحيح البخاري' },
  { test: /\bsh?ahih\s+muslim\b/iu, title: 'صحيح مسلم' },
  { test: /\bkifayatul\s+akhyar\b/iu, title: 'كفاية الأخيار' },
  { test: /\bta['’\u02bc]?limul\s+muta['’\u02bc]?allim\b/iu, title: 'تعليم المتعلم' },
  { test: /\bbulughul\s+maram\b/iu, title: 'بلوغ المرام' },
  { test: /\barba['’\u02bc]?in\s+nawawi\b/iu, title: 'الأربعون النووية' },
  { test: /\btafsir\s+ibnu?\s+katsir\b/iu, title: 'تفسير ابن كثير' },
  { test: /\btafsir\s+(?:al-?)?jalalain\b/iu, title: 'تفسير الجلالين' },
  { test: /\bbidayatul\s+mujtahid\b/iu, title: 'بداية المجتهد' },
  { test: /\bnihayatul\s+muhtaj\b/iu, title: 'نهاية المحتاج' },
  { test: /\btuhfatul\s+muhtaj\b/iu, title: 'تحفة المحتاج' },
  { test: /\bnashaihul\s+ibad\b/iu, title: 'نصائح العباد' },
];
