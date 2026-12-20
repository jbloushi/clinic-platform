import { addDays, weekdayOfDayKey, type DayKey } from '@/lib/clinic-time';
import { detectLanguage, hasPhrase, hasWord, latinForArabicWord, normalize } from './text';

/**
 * Rule-based reading of one WhatsApp message in Kuwaiti Arabic, Gulf-flavoured
 * Modern Arabic, English, or Arabic typed in Latin letters ("abi maw3ed bukra").
 *
 * It works without a language model, which makes the assistant dependable and
 * testable; the model (llm-parser.ts) is only asked when this finds nothing
 * usable. Pure function: no database, no clock — `today` and the catalogue come
 * from the caller.
 */

export type Catalog = {
  branches: { slug: string; nameEn: string; nameAr: string }[];
  departments: { slug: string; nameEn: string; nameAr: string }[];
  doctors: { id: string; firstName: string; lastName: string }[];
};

export type TimeOfDay = 'morning' | 'noon' | 'afternoon' | 'evening';

export type Intent =
  | 'book'
  | 'reschedule'
  | 'cancel'
  | 'list'
  | 'pay'
  | 'handover'
  | 'emergency'
  | 'medical'
  | 'info'
  | 'restart'
  | 'more'
  | 'thanks'
  | 'greeting'
  | 'menu'
  | 'unknown';

/** Mid-booking "a different …": the patient wants to swap one part of the booking and keep the rest. */
export type Change = 'doctor' | 'time' | 'branch' | 'department';

export type Parsed = {
  language: 'ar' | 'en';
  intent: Intent;
  yes: boolean;
  no: boolean;
  /** 1-based choice from a numbered list ("2", "الثاني"). */
  option?: number;
  branch?: string;
  department?: string;
  doctor?: string;
  dateFrom?: DayKey;
  dateTo?: DayKey;
  /** "earliest", "any time" — no particular day. */
  anyDate?: boolean;
  timeOfDay?: TimeOfDay;
  /** Exact time, 24h "HH:MM". */
  time?: string;
  name?: string;
  /** "دكتور ثاني", "another day", "فرع ثاني": swap this part of the booking. */
  change?: Change;
  /** "أي دكتور", "any doctor", or "ما يفرق" when asked which doctor. */
  anyDoctor?: boolean;
  source: 'rules' | 'llm';
};

export type Expecting = 'option' | 'yesno' | 'name' | 'branch' | 'department' | 'doctor' | 'datetime';

export type ParseContext = {
  today: DayKey;
  catalog: Catalog;
  expecting?: Expecting;
  optionCount?: number;
  fallbackLanguage?: 'ar' | 'en';
};

/* -------------------------------------------------------------------------- */
/* Lexicon (matched against normalised text — see text.ts)                    */
/* -------------------------------------------------------------------------- */

const EMERGENCY = ['طوارئ', 'اسعاف', 'نزيف', 'ينزف', 'ما اقدر اتنفس', 'ماقدر اتنفس', 'الم في الصدر', 'الم بالصدر', 'emergency', 'ambulance', 'bleeding', 'chest pain', "can t breathe", 'cant breathe', 'heart attack', 'unconscious'];
const HANDOVER_WORDS = ['موظف', 'موظفه', 'موظفين', 'ممثل', 'مسؤول', 'مسئول', 'ريسبشن', 'استقبال', 'خدمه العملاء', 'خدمه عملاء', 'human', 'agent', 'staff', 'reception', 'receptionist', 'representative', 'operator', 'manager', 'supervisor'];
const HANDOVER_PHRASES = ['اكلم احد', 'كلم احد', 'ابي احد', 'ابغي احد', 'ابي اكلم', 'ابغي اكلم', 'اكلم شخص', 'اكلم انسان', 'كلموني', 'كلمني', 'اتصلوا', 'تتصلون', 'اتصل بي', 'وصلني', 'حولني', 'تواصلوا معي', 'real person', 'speak to someone', 'talk to someone', 'speak to a person', 'talk to a person', 'speak with someone', 'call me', 'phone me', 'a person', 'someone from', 'speak to a human', 'talk to a human', 'talk to staff', 'speak to staff', 'talk to a real'];
const MEDICAL = ['الم', 'وجع', 'يعورني', 'يوجعني', 'حراره', 'حرارتي', 'دوخه', 'غثيان', 'استفراغ', 'دواء', 'ادويه', 'جرعه', 'اعراض', 'مضاعفات', 'نتيجه', 'نتايج', 'نتائج', 'تحليل', 'تحاليل', 'تقرير', 'اشعه', 'pain', 'hurts', 'fever', 'symptom', 'symptoms', 'medication', 'medicine', 'dose', 'prescription', 'side effect', 'side effects', 'results', 'result', 'report', 'dizzy', 'nausea', 'vomiting', 'infection'];
const CANCEL = ['الغي', 'الغيه', 'الغاء', 'الغيلي', 'كنسل', 'كنسلي', 'احذف', 'cancel', 'cancelling', 'cancellation', 'cancelled'];
const RESCHEDULE_STRONG = ['تاجيل', 'اجل', 'اوجل', 'اؤجل', 'تبديل', 'ابدل', 'انقل', 'تقديم', 'reschedule', 'postpone', 'rebook', 'shift'];
const RESCHEDULE_WEAK = ['غير', 'غيري', 'اغير', 'تغيير', 'تعديل', 'عدل', 'change', 'move', 'switch', 'modify'];
const APPOINTMENT_WORDS = ['موعد', 'موعدي', 'مواعيد', 'مواعيدي', 'حجز', 'حجزي', 'appointment', 'booking', 'visit', 'time', 'date', 'slot', 'وقت', 'يوم', 'تاريخ'];
const LIST = ['عندي موعد', 'عندي حجز', 'do i have', 'check my', 'مواعيدي', 'حجوزاتي', 'حجوزات', 'موعدي القادم', 'my appointments', 'my appointment', 'my bookings', 'my booking', 'upcoming', 'show my', 'when is my', 'متى موعدي', 'وش موعدي', 'شنو موعدي', 'شنو مواعيدي', 'وقت موعدي'];
const PAY = ['ادفع', 'ادفعه', 'الدفع', 'دفع', 'رابط الدفع', 'لينك الدفع', 'لينك', 'pay', 'paying', 'payment', 'payment link', 'pay link', 'paylink', 'knet', 'كي نت', 'كينت'];
/** Words that name a booking outright. */
const BOOK_STRONG = ['احجز', 'احجزلي', 'حجز', 'موعد', 'مواعيد', 'book', 'booking', 'reserve', 'schedule', 'appointment', 'ahjez', 'ahjiz', 'hajz', '7ajz', 'maw3ed', 'maw3id', 'mawid', 'mw3ed'];
/** "I want…" — a booking only when nothing more specific (price, payment, location) was asked. */
const BOOK_WEAK = ['ابي', 'ابيه', 'ابغي', 'ابغا', 'ابا', 'ابى', 'بغيت', 'ابغيت', 'اريد', 'ارغب', 'ودي', 'محتاج', 'محتاجه', 'اشوف', 'استشاره', 'كشف', 'consultation', 'i want', 'i need', 'i d like', 'would like', 'wanna', 'can i book', 'need to see', 'see a doctor', 'see dr', 'see doctor', 'abi', 'abgha', 'abga', 'abghi', 'abee', 'wedi', 'widdi'];
const BOOK = [...BOOK_STRONG, ...BOOK_WEAK];
const RESTART = ['ابدا من جديد', 'ابدا من الاول', 'نبدا من جديد', 'من جديد', 'من الاول', 'اعد', 'start over', 'restart', 'reset', 'begin again', 'from the start', 'new request', 'forget it', 'خلاص انسى', 'انسى'];
const MORE = ['غيره', 'غيرها', 'مواعيد ثانيه', 'اوقات ثانيه', 'اوقات اخري', 'مواعيد اخري', 'ثانيه', 'المزيد', 'more', 'other times', 'others', 'any other', 'something else', 'later ones', 'show more', 'earlier'];
const THANKS = ['شكرا', 'شكرا جزيلا', 'مشكور', 'مشكوره', 'مشكورين', 'تسلم ايدك', 'تسلمين', 'الله يخليك', 'الله يحفظك', 'ثانكس', 'ثانكيو', 'thnx', 'thanks a lot', 'mashkoor', 'tislam', 'يعطيك العافيه', 'الله يعطيك العافيه', 'تسلم', 'يسلمو', 'جزاك الله خير', 'يجزاك الله خير', 'ما قصرت', 'thanks', 'thank you', 'thx', 'ty', 'cheers', 'appreciate'];
const GREETING = ['هلا', 'هلا والله', 'اهلين', 'اهلا', 'اهلا وسهلا', 'مرحبا', 'مرحبتين', 'هاي', 'السلام عليكم', 'سلام عليكم', 'سلام', 'صباح الخير', 'مساء الخير', 'يا هلا', 'حياك', 'حياكم', 'شلونك', 'شلونكم', 'شخبارك', 'شخباركم', 'كيفك', 'شكو ماكو', 'صباح النور', 'مساء النور', 'هلو', 'how are you', 'shlonik', 'shlonk', 'shloonik', 'shakhbarik', 'hi', 'hello', 'hey', 'good morning', 'good evening', 'good afternoon', 'salam', 'assalam', 'marhaba', 'hala'];
const INFO = ['وين', 'موقع', 'عنوان', 'لوكيشن', 'دوام', 'ساعات', 'متى تفتحون', 'متى تداومون', 'كم سعر', 'كم تكلف', 'سعر', 'اسعار', 'تكلفه', 'رسوم', 'تامين', 'where', 'address', 'location', 'hours', 'open', 'opening', 'price', 'prices', 'cost', 'how much', 'fee', 'fees', 'insurance', 'directions'];

const YES = ['نعم', 'ايوه', 'ايوا', 'ايو', 'اي', 'ايه', 'اكيد', 'تمام', 'زين', 'اوكي', 'اوك', 'ok', 'okay', 'yes', 'yep', 'yeah', 'yup', 'sure', 'confirm', 'confirmed', 'اكد', 'اكدي', 'ابشر', 'ماشي', 'يلا', 'صح', 'موافق', 'اوافق', 'تم', 'ايوه اكد', 'go ahead', 'sounds good', 'ay', 'aywa', 'aiwa', 'zain', 'zeen', 'tamam', 'ahlan yes', 'اوكيه', 'يب', 'اي نعم', 'na3am', 'ee', 'yalla', 'okk'];
const NO = ['لا', 'لاء', 'كلا', 'مب', 'مو', 'no', 'nope', 'nah', 'not now', 'dont', 'don t', 'مب الحين', 'ما ابي', 'ما ابغي', 'مابي', 'مابغي', 'لا مشكور', 'la2', 'laa', 'la'];

const TODAY = ['اليوم', 'الحين', 'today', 'alyoum', 'elyom', 'el yom', 'tonight', 'الليله'];
const TOMORROW = ['باجر', 'بكره', 'بكرا', 'بكر', 'غدا', 'غدا', 'tomorrow', 'tmrw', 'tomorow', 'bukra', 'bokra', 'bkra', 'baker', 'bajer', 'bajir', 'bacher'];
const DAY_AFTER_RE = /(?:^|\s)(?:عقب|بعد|وبعد|و عقب)\s*(?:باجر|بكره|بكرا|غدا|غدا)|day after tomorrow|day after tmrw|(?:^|\s)(?:عقب باجر|بعد باجر)/;
const THIS_WEEK = ['هالاسبوع', 'هذا الاسبوع', 'هالاسبوع', 'هاذا الاسبوع', 'this week'];
const NEXT_WEEK = ['الاسبوع الجاي', 'الاسبوع الجايي', 'الاسبوع القادم', 'الاسبوع الياي', 'اسبوع الجاي', 'next week', 'الاسبوع اللي بعده'];
const ANY_DATE = ['اقرب موعد', 'اقرب وقت', 'اقرب فرصه', 'اقرب', 'اول موعد', 'اي وقت', 'اي يوم', 'ايش وقت', 'اي موعد', 'earliest', 'asap', 'soonest', 'first available', 'any time', 'anytime', 'any day', 'next available', 'as soon as possible', 'whenever'];

const WEEKDAYS: { dow: number; words: string[] }[] = [
  { dow: 0, words: ['الاحد', 'احد', 'sunday', 'sun'] },
  { dow: 1, words: ['الاثنين', 'الاتنين', 'اثنين', 'اثنين', 'monday', 'mon'] },
  { dow: 2, words: ['الثلاثاء', 'الثلاثا', 'ثلاثاء', 'tuesday', 'tue', 'tues'] },
  { dow: 3, words: ['الاربعاء', 'الاربعا', 'اربعاء', 'wednesday', 'wed'] },
  { dow: 4, words: ['الخميس', 'خميس', 'thursday', 'thu', 'thur', 'thurs'] },
  { dow: 5, words: ['الجمعه', 'جمعه', 'friday', 'fri'] },
  { dow: 6, words: ['السبت', 'سبت', 'saturday', 'sat'] },
];

const MONTHS: { n: number; words: string[] }[] = [
  { n: 1, words: ['يناير', 'كانون الثاني', 'january', 'jan'] },
  { n: 2, words: ['فبراير', 'شباط', 'february', 'feb'] },
  { n: 3, words: ['مارس', 'اذار', 'march'] },
  { n: 4, words: ['ابريل', 'نيسان', 'april', 'apr'] },
  { n: 5, words: ['مايو', 'ايار', 'may'] },
  { n: 6, words: ['يونيو', 'حزيران', 'june', 'jun'] },
  { n: 7, words: ['يوليو', 'تموز', 'july', 'jul'] },
  { n: 8, words: ['اغسطس', 'اب', 'august', 'aug'] },
  { n: 9, words: ['سبتمبر', 'ايلول', 'september', 'sept', 'sep'] },
  { n: 10, words: ['اكتوبر', 'تشرين الاول', 'october', 'oct'] },
  { n: 11, words: ['نوفمبر', 'تشرين الثاني', 'november', 'nov'] },
  { n: 12, words: ['ديسمبر', 'كانون الاول', 'december', 'dec'] },
];

const MORNING = ['الصبح', 'صبح', 'صباحا', 'صباح', 'morning', 'sobeh', 'sbah', 'alsobeh', 'am'];
const NOON = ['الظهر', 'ظهر', 'ظهرا', 'noon', 'midday', 'lunch'];
const AFTERNOON = ['بعد الظهر', 'العصر', 'عصر', 'afternoon', '3asr', 'al3asr', 'asr'];
const EVENING = ['الليله', 'tonight', 'المغرب', 'مغرب', 'بعد المغرب', 'المسا', 'مسا', 'مساء', 'الليل', 'ليل', 'العشا', 'evening', 'night', 'maghrib', 'mghrb', 'pm'];

/** Bring back the main menu. Kept to short messages so a word inside a sentence doesn't hijack it. */
const MENU = ['القائمه', 'قائمه', 'القائمه الرئيسيه', 'المنيو', 'منيو', 'الخيارات', 'خيارات', 'رجوع', 'ارجع', 'الرئيسيه', 'menu', 'main menu', 'the menu', 'options', 'back', 'go back', 'home', 'mnu'];
const ZERO = /^(?:0|صفر|zero)$/;

// "a different …" — a subject word plus an "other" word (or a change verb).
const DOCTOR_WORDS = ['دكتور', 'دكتوره', 'دكاتره', 'دختر', 'طبيب', 'طبيبه', 'هالدكتور', 'هالدكتوره', 'هالطبيب', 'doctor', 'doc', 'dr', 'physician', 'daktor', 'dktor'];
const BRANCH_WORDS = ['فرع', 'هالفرع', 'branch', 'location', 'مكان'];
const DEPARTMENT_WORDS = ['قسم', 'عياده', 'تخصص', 'department', 'clinic', 'specialty', 'speciality'];
const DAY_WORDS = ['يوم', 'هاليوم', 'تاريخ', 'day', 'date'];
const TIME_WORDS = ['وقت', 'هالوقت', 'ساعه', 'موعد', 'هالموعد', 'time', 'slot', 'appointment'];
const OTHER_WORDS = ['ثاني', 'ثانيه', 'غير', 'غيره', 'غيرها', 'اخري', 'يديد', 'جديد', 'another', 'other', 'different', 'else', 'new'];
const CHANGE_VERBS = ['غير', 'غيري', 'اغير', 'تغيير', 'بدل', 'ابدل', 'change', 'switch', 'swap'];
const NOT_THIS = ['مو هذا', 'مب هذا', 'مو هذي', 'not this', 'not that', 'مو هالدكتور', 'ما ابي هالدكتور', 'not him', 'not her'];
const ANY_DOCTOR = ['اي دكتور', 'اي دكتوره', 'اي طبيب', 'any doctor', 'any dr', 'any doc', 'whichever doctor', 'any available doctor'];
const NO_PREFERENCE = ['ما يفرق', 'مايفرق', 'ما تفرق', 'مو مهم', 'اي واحد', 'اي احد', 'اللي فاضي', 'الي فاضي', 'whoever', 'anyone', 'any', 'doesn t matter', 'doesnt matter', 'no preference', 'whichever'];

const ORDINALS: { n: number; words: string[] }[] = [
  { n: 1, words: ['الاول', 'الاولي', 'اولي', 'اول', 'first', '1st'] },
  { n: 2, words: ['الثاني', 'الثانيه', 'ثاني', 'second', '2nd'] },
  { n: 3, words: ['الثالث', 'الثالثه', 'ثالث', 'third', '3rd'] },
  { n: 4, words: ['الرابع', 'الرابعه', 'رابع', 'fourth', '4th'] },
  { n: 5, words: ['الخامس', 'الخامسه', 'خامس', 'fifth', '5th'] },
];

/** Keywords per known department slug, on top of words taken from the department's own names. */
const DEPARTMENT_KEYWORDS: Record<string, string[]> = {
  'bariatric-surgery': ['سمنه', 'تكميم', 'ربط معده', 'تحويل مسار', 'بالون', 'السمنه', 'نزول وزن', 'انزل وزن', 'تنحيف', 'bariatric', 'obesity', 'sleeve', 'gastric band', 'gastric bypass', 'balloon', 'weight loss', 'lose weight', 'weight'],
  gastroenterology: ['معده', 'قولون', 'كبد', 'هضم', 'منظار', 'غاستر', 'قرحه', 'حموضه', 'جهاز هضمي', 'gastro', 'gastroenterology', 'endoscopy', 'colonoscopy', 'liver', 'colon', 'stomach', 'ibs', 'acid reflux', 'reflux', 'digestive'],
  nutrition: ['تغذيه', 'دايت', 'حميه', 'اخصائي تغذيه', 'اخصائيه تغذيه', 'nutrition', 'nutritionist', 'dietitian', 'dietician', 'diet'],
  'plastic-surgery': ['تجميل', 'جراحه تجميل', 'فيلر', 'بوتكس', 'شفط', 'نفخ', 'plastic', 'cosmetic', 'reconstructive', 'botox', 'filler', 'liposuction'],
  'general-surgery': ['جراحه عامه', 'جراحه', 'فتق', 'مراره', 'زايده', 'general surgery', 'surgery', 'hernia', 'gallbladder', 'appendix'],
};
const DEPARTMENT_STOPWORDS = new Set(['and', 'the', 'specialist', 'general', 'clinical', 'surgery', 'endoscopy', 'liver', 'obesity', 'reconstructive', 'plastic', 'bariatric', 'nutrition', 'و', 'في']);

const BRANCH_ALIASES: Record<string, string[]> = {
  hawally: ['حولي', 'حوللي', 'hawally', 'hawalli', 'hawaly', 'hawli'],
  jahra: ['الجهراء', 'جهراء', 'jahra', 'jahraa', 'jahrah', 'jahara'],
};

/* -------------------------------------------------------------------------- */
/* Pieces                                                                     */
/* -------------------------------------------------------------------------- */

function stripPhrases(norm: string, phrases: string[]): string {
  let out = norm;
  for (const p of phrases) out = out.replace(wordsRegexGlobal(p), ' ');
  return out.replace(/\s+/g, ' ').trim();
}
function wordsRegexGlobal(phrase: string): RegExp {
  const n = normalize(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)(?:ال|و|ب|ل)?${n}(?=\\s|$)`, 'g');
}

export function parseYesNo(norm: string): { yes: boolean; no: boolean } {
  const words = norm.split(' ').filter(Boolean);
  if (words.length === 0 || words.length > 7) return { yes: false, no: false };
  const startsNo = hasWord(words[0], NO) || /^(لا|لاء|no|nope|nah)\b/.test(norm);
  if (startsNo) return { yes: false, no: true };
  if (hasWord(norm, NO) && !hasWord(norm, YES)) return { yes: false, no: true };
  if (hasWord(norm, YES)) return { yes: true, no: false };
  return { yes: false, no: false };
}

function parseOption(norm: string): number | undefined {
  const bare = norm.match(/^(?:رقم|number|no|option|اختيار|الخيار|خيار|#)?\s*(\d{1,2})$/);
  if (bare) return Number(bare[1]);
  for (const o of ORDINALS) if (hasWord(norm, o.words) && norm.split(' ').length <= 4) return o.n;
  return undefined;
}

function resolveDayOfMonth(day: number, month: number | undefined, today: DayKey): DayKey | undefined {
  if (day < 1 || day > 31) return undefined;
  const [ty, tm] = today.split('-').map(Number);
  const key = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const valid = (k: string) => {
    const d = new Date(`${k}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.getUTCDate() === day;
  };
  if (month) {
    let k = key(ty, month);
    if (k < today) k = key(ty + 1, month);
    return valid(k) ? k : undefined;
  }
  let k = key(ty, tm);
  if (k < today) k = key(tm === 12 ? ty + 1 : ty, tm === 12 ? 1 : tm + 1);
  return valid(k) ? k : undefined;
}

export function parseDates(rawNorm: string, today: DayKey): Pick<Parsed, 'dateFrom' | 'dateTo' | 'anyDate'> {
  let norm = rawNorm;
  const out: Pick<Parsed, 'dateFrom' | 'dateTo' | 'anyDate'> = {};

  // Day after tomorrow first, then remove it so "باجر" inside doesn't match tomorrow.
  if (DAY_AFTER_RE.test(norm)) {
    norm = norm.replace(DAY_AFTER_RE, ' ');
    out.dateFrom = out.dateTo = addDays(today, 2);
    return out;
  }
  if (hasWord(norm, TOMORROW)) {
    out.dateFrom = out.dateTo = addDays(today, 1);
    return out;
  }
  if (hasWord(norm, TODAY)) {
    out.dateFrom = out.dateTo = today;
    return out;
  }

  if (hasPhrase(norm, NEXT_WEEK)) {
    // The clinic week starts Sunday: "next week" is the coming Sunday onward.
    const toSunday = (7 - weekdayOfDayKey(today)) % 7 || 7;
    out.dateFrom = addDays(today, toSunday);
    out.dateTo = addDays(out.dateFrom, 6);
    return out;
  }
  if (hasPhrase(norm, THIS_WEEK)) {
    out.dateFrom = today;
    out.dateTo = addDays(today, 6);
    return out;
  }

  // "25 ديسمبر", "december 25", "25th", "يوم 25"
  const monthNames = MONTHS.flatMap((m) => m.words.map((w) => ({ n: m.n, w: normalize(w) })));
  for (const { n, w } of monthNames) {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const a = new RegExp(`(?:^|\\s)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?:ال)?${esc}(?=\\s|$)`).exec(norm);
    const b = new RegExp(`(?:^|\\s)${esc}\\s*(\\d{1,2})(?:st|nd|rd|th)?(?=\\s|$)`).exec(norm);
    const m = a ?? b;
    if (m) {
      const k = resolveDayOfMonth(Number(m[1]), n, today);
      if (k) return { dateFrom: k, dateTo: k };
    }
  }
  const dom = /(?:^|\s)(?:يوم|on the|on|بتاريخ|تاريخ)\s*(\d{1,2})(?:st|nd|rd|th)?(?=\s|$)/.exec(norm);
  if (dom) {
    const k = resolveDayOfMonth(Number(dom[1]), undefined, today);
    if (k) return { dateFrom: k, dateTo: k };
  }

  // Weekday names — the next such day strictly after today.
  for (const wd of WEEKDAYS) {
    if (hasWord(norm, wd.words)) {
      let delta = (wd.dow - weekdayOfDayKey(today) + 7) % 7;
      if (delta === 0) delta = 7; // "الأحد" said on a Sunday means the next one
      const k = addDays(today, delta);
      return { dateFrom: k, dateTo: k };
    }
  }

  if (hasPhrase(norm, ANY_DATE)) {
    out.anyDate = true;
    out.dateFrom = today;
    out.dateTo = addDays(today, 14);
  }
  return out;
}

export function parseTime(norm: string): Pick<Parsed, 'timeOfDay' | 'time'> {
  const out: Pick<Parsed, 'timeOfDay' | 'time'> = {};
  if (hasPhrase(norm, AFTERNOON)) out.timeOfDay = 'afternoon';
  else if (hasPhrase(norm, NOON)) out.timeOfDay = 'noon';
  else if (hasPhrase(norm, EVENING.filter((w) => w !== 'pm'))) out.timeOfDay = 'evening';
  else if (hasPhrase(norm, MORNING.filter((w) => w !== 'am'))) out.timeOfDay = 'morning';

  // Exact time: "11:30", "11 am", "الساعة 3", "at 4 pm".
  const explicit =
    /(?:^|\s)(\d{1,2}):(\d{2})\s*(am|pm)?(?=\s|$)/.exec(norm) ??
    /(?:^|\s)(\d{1,2})()\s*(am|pm)(?=\s|$)/.exec(norm) ??
    /(?:^|\s)(?:ال)?(?:ساعه|ساعة|at|around|about|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?=\s|$)/.exec(norm);
  if (explicit) {
    let hour = Number(explicit[1]);
    const minute = Number(explicit[2] || 0);
    const marker = explicit[3] || (hasWord(norm, ['pm']) ? 'pm' : hasWord(norm, ['am']) ? 'am' : '');
    if (hour <= 24 && minute < 60) {
      if (marker === 'pm' && hour < 12) hour += 12;
      else if (marker === 'am' && hour === 12) hour = 0;
      else if (!marker) {
        if (out.timeOfDay === 'afternoon' || out.timeOfDay === 'evening') {
          if (hour < 12) hour += 12;
        } else if (!out.timeOfDay && hour >= 1 && hour <= 6) {
          hour += 12; // clinic hours: "3" means 3 PM, "9" means 9 AM
        }
      }
      if (hour <= 23) {
        out.time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
        if (!out.timeOfDay) out.timeOfDay = hour < 12 ? 'morning' : hour < 14 ? 'noon' : hour < 17 ? 'afternoon' : 'evening';
      }
    }
  }
  return out;
}

function departmentWords(d: Catalog['departments'][number]): string[] {
  const own = [...d.nameEn.toLowerCase().split(/[^a-z]+/), ...normalize(d.nameAr).split(' ')].filter((w) => w.length > 3 && !DEPARTMENT_STOPWORDS.has(w));
  return [...(DEPARTMENT_KEYWORDS[d.slug] ?? []), ...own];
}

function matchDepartment(norm: string, catalog: Catalog): string | undefined {
  let best: { slug: string; score: number } | undefined;
  for (const d of catalog.departments) {
    for (const w of departmentWords(d)) {
      if (hasPhrase(norm, [w])) {
        const score = normalize(w).length;
        if (!best || score > best.score) best = { slug: d.slug, score };
      }
    }
  }
  return best?.slug;
}

function matchBranch(norm: string, catalog: Catalog): string | undefined {
  for (const b of catalog.branches) {
    const words = [...(BRANCH_ALIASES[b.slug] ?? []), b.nameEn.split(' ')[0], b.nameAr.split(' ').find((w) => w.length > 2 && w !== 'فرع') ?? ''].filter(Boolean);
    if (hasPhrase(norm, words)) return b.slug;
  }
  return undefined;
}

function matchDoctor(norm: string, catalog: Catalog): string | undefined {
  const tokens = norm.split(' ').filter(Boolean);
  const latin = new Set<string>();
  for (const t of tokens) {
    if (/^[a-z]+$/.test(t)) latin.add(t);
    else for (const l of latinForArabicWord(t.replace(/^(?:ال|و|ل)/, '')).concat(latinForArabicWord(t))) latin.add(l);
  }
  if (latin.size === 0) return undefined;
  const scored = catalog.doctors
    .map((d) => {
      const parts = [d.firstName, d.lastName].flatMap((n) => n.toLowerCase().split(/[^a-z]+/)).filter((p) => p.length >= 3);
      const joined = parts.join('');
      let score = 0;
      for (const p of parts) if (latin.has(p)) score += 1;
      for (const l of latin) if (l.length >= 4 && joined.includes(l.replace(/-/g, ''))) score += 0.5;
      return { id: d.id, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return undefined;
  if (scored.length > 1 && scored[0].score === scored[1].score) return undefined; // ambiguous: ask
  return scored[0].id;
}

/** "دكتور ثاني" → doctor, "يوم ثاني" → time, "فرع ثاني" → branch… or undefined. */
export function parseChange(norm: string): Change | undefined {
  const swap = hasWord(norm, OTHER_WORDS) || hasWord(norm, CHANGE_VERBS) || hasPhrase(norm, NOT_THIS);
  if (!swap) return undefined;
  if (hasWord(norm, DOCTOR_WORDS)) return 'doctor';
  if (hasWord(norm, BRANCH_WORDS)) return 'branch';
  if (hasWord(norm, DEPARTMENT_WORDS)) return 'department';
  if (hasWord(norm, DAY_WORDS) || hasWord(norm, TIME_WORDS)) return 'time';
  return undefined;
}

/** "اسمي فهد العلي" / "my name is Fahad Ali" / "Fahad" → a plausible name, or undefined. */
export function parseName(raw: string): string | undefined {
  const cleaned = raw
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/^(?:اسمي|اسمى|انا|أنا|معك|معاك|الاسم|my name is|i am|i'm|im|this is|it's|its|name:?)\s+/i, '')
    .replace(/[.,!؟?،]+$/g, '')
    .trim();
  if (!cleaned || /\d/.test(cleaned) || cleaned.length > 40) return undefined;
  const words = cleaned.split(/\s+/);
  if (words.length > 4) return undefined;
  if (words.some((w) => w.length < 2)) return undefined;
  return words.map((w) => (/[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w)).join(' ');
}

/* -------------------------------------------------------------------------- */

export function parseMessage(text: string, ctx: ParseContext): Parsed {
  const norm = normalize(text);
  const language = detectLanguage(text, ctx.fallbackLanguage ?? 'ar');
  const base: Parsed = { language, intent: 'unknown', yes: false, no: false, source: 'rules' };
  if (!norm) return base;

  const yn = parseYesNo(norm);
  base.yes = yn.yes;
  base.no = yn.no;

  if (ZERO.test(norm)) {
    base.intent = 'menu';
    return base;
  }

  const option = parseOption(norm);
  if (option !== undefined && (ctx.expecting === 'option' || ctx.expecting === 'branch' || ctx.expecting === 'department' || ctx.expecting === 'doctor')) {
    base.option = option;
  } else if (option !== undefined && ctx.expecting === undefined) {
    base.option = option;
  }

  // Entities, whatever the intent.
  const dates = parseDates(norm, ctx.today);
  Object.assign(base, dates, parseTime(norm));
  base.branch = matchBranch(norm, ctx.catalog);
  base.doctor = matchDoctor(norm, ctx.catalog);
  base.department = matchDepartment(norm, ctx.catalog);
  // A bare number must not become a time or a date.
  if (/^\d{1,2}$/.test(norm)) {
    delete base.time;
    delete base.timeOfDay;
  }

  // "دكتور ثاني" is a different doctor, not option 2 ("ثاني"); "أي دكتور" is no preference.
  base.change = parseChange(norm);
  if (base.change) delete base.option;
  if (hasPhrase(norm, ANY_DOCTOR) || (ctx.expecting === 'doctor' && hasPhrase(norm, NO_PREFERENCE))) {
    base.anyDoctor = true;
    base.change ??= 'doctor';
    base.yes = false; // "اي" is also "yes"
    delete base.option;
  }

  if (ctx.expecting === 'name') {
    base.name = parseName(text);
    return base;
  }

  // Intent, most specific first.
  const bookStrong = hasPhrase(norm, BOOK_STRONG);
  const book = bookStrong || hasPhrase(norm, BOOK_WEAK);
  const apptWord = hasPhrase(norm, APPOINTMENT_WORDS);
  if (hasPhrase(norm, EMERGENCY)) base.intent = 'emergency';
  else if (hasWord(norm, HANDOVER_WORDS) || hasPhrase(norm, HANDOVER_PHRASES)) base.intent = 'handover';
  else if (hasPhrase(norm, MENU) && norm.split(' ').length <= 4) base.intent = 'menu';
  else if (hasPhrase(norm, CANCEL)) base.intent = 'cancel';
  else if (hasPhrase(norm, RESCHEDULE_STRONG) || (hasPhrase(norm, RESCHEDULE_WEAK) && apptWord)) base.intent = 'reschedule';
  else if (hasPhrase(norm, LIST)) base.intent = 'list';
  else if (hasPhrase(norm, RESTART)) base.intent = 'restart';
  else if (hasPhrase(norm, PAY) && !bookStrong) base.intent = 'pay';
  else if (hasPhrase(norm, INFO) && !bookStrong) base.intent = 'info';
  else if (book) base.intent = 'book';
  else if (hasPhrase(norm, MEDICAL)) base.intent = 'medical';
  else if (hasPhrase(norm, MORE) && ctx.expecting === 'option') base.intent = 'more';
  else if (hasPhrase(norm, THANKS) && !base.yes) base.intent = 'thanks';
  else if (hasPhrase(norm, GREETING) && norm.split(' ').length <= 5) base.intent = 'greeting';

  // "Emergency/medical" words inside a booking request don't take it over.
  if (base.intent === 'medical' && (base.department || base.doctor)) base.intent = 'book';
  return base;
}

/** Does this parse carry anything usable for booking (so an LLM second opinion isn't needed)? */
export function hasBookingSignal(p: Parsed): boolean {
  return Boolean(p.branch || p.department || p.doctor || p.dateFrom || p.timeOfDay || p.time || p.anyDate || p.change || p.anyDoctor);
}

/** Text left after removing words we understood — used to decide whether the model should look. */
export function leftoverWords(text: string): number {
  const norm = normalize(text);
  const stripped = stripPhrases(norm, [...BOOK, ...GREETING, ...THANKS, ...YES, ...NO]);
  return stripped.split(' ').filter((w) => w.length > 2).length;
}
