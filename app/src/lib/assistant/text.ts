import { toAsciiDigits } from '@/lib/auth/mobile';

/**
 * Text normalisation for Arabic (Gulf/Kuwaiti) and English chat messages.
 *
 * Arabic is written with optional diacritics, several spellings of the same
 * letter (أ إ آ ا, ى ي, ة ه) and prefixes glued to words (ال, و, ب, ل), so
 * both the message and the keywords we look for are normalised the same way
 * and matched with an optional prefix.
 */

export function normalize(text: string): string {
  return toAsciiDigits(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics, tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}:\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PREFIX = '(?:ال|وال|بال|لل|و|ب|ل|ف|ك)?';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Build a regex matching any of the (already normalisable) words, with Arabic prefixes allowed. */
export function wordsRegex(words: string[]): RegExp {
  const alts = words.map((w) => escape(normalize(w))).filter(Boolean);
  return new RegExp(`(?:^|\\s)${PREFIX}(?:${alts.join('|')})(?=\\s|$)`);
}

/** Does the normalised text contain any of these words? */
export function hasWord(norm: string, words: string[]): boolean {
  return wordsRegex(words).test(norm);
}

/** Does the normalised text contain this phrase (spaces preserved, prefix allowed on the first word)? */
export function hasPhrase(norm: string, phrases: string[]): boolean {
  return wordsRegex(phrases).test(norm);
}

/** Kuwaiti words people type in Latin letters ("abi maw3ed bukra", "shlonik"). */
const ARABIZI_WORDS = new Set([
  'abi', 'abee', 'abgha', 'abga', 'abghi', 'abgy', 'ab6a', 'wedi', 'widdi', 'bukra', 'bokra', 'bkra', 'bajer', 'bajir', 'bacher', 'baachir',
  'shlon', 'shlonik', 'shlonk', 'shloonik', 'shakhbarik', 'shno', 'shnu', 'shino', 'wain', 'wein', 'wayed', 'zain', 'zeen', 'yalla', 'hala',
  'halla', 'marhaba', 'salam', 'mashkoor', 'mashkora', 'tislam', 'inshallah', 'ya3ni', 'ya3ny', 'mabi', 'aywa', 'aiwa',
  'ee', 'la2', 'laa', 'tamam', 'alhin', 'el7een', 'il7in', 'daktor', 'dktor', 'yom', 'elyom', 'alyoum', 'sobeh', 'sbah', '3asr',
  'maghrib', 'hajz', '7ajz', 'maw3ed', 'maw3id', 'mw3d', 'mw3ed', 'mawid', 'ahjez', 'ahjiz', 'alghi', 'algi', 'agayer', 'aghayer', 'mo3ad',
]);
/** Words that only make sense in English sentences — they keep "doctor tomorrow" English. */
const ENGLISH_WORDS = new Set(['i', 'the', 'to', 'a', 'an', 'my', 'me', 'want', 'need', 'please', 'can', 'could', 'would', 'like', 'is', 'are', 'for', 'with', 'tomorrow', 'today', 'book', 'appointment', 'cancel', 'change', 'hi', 'hello', 'thanks', 'thank', 'you', 'yes', 'no', 'ok', 'okay', 'what', 'when', 'where', 'how']);

/** Latin-letter Arabic: a word mixing letters with the digits used for Arabic sounds (3=ع, 7=ح, 2=ء, 6=ط, 5=خ, 9=ص). */
function looksArabizi(word: string): boolean {
  if (/^\d+(?:am|pm|st|nd|rd|th|h|m|min|mins)?$/.test(word)) return false; // 10am, 2nd, 30min
  return /[a-z][2356790]|[2356790][a-z]/.test(word) || ARABIZI_WORDS.has(word);
}

/**
 * 'ar' when most letters are Arabic script, else 'en'. Digits and symbols don't count.
 * Arabic typed in Latin letters ("abi maw3ed bukra") counts as Arabic, so the reply comes in Arabic.
 */
export function detectLanguage(text: string, fallback: 'ar' | 'en' = 'ar'): 'ar' | 'en' {
  const arabic = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (arabic === 0 && latin === 0) return fallback;
  if (arabic >= latin) return 'ar';
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const arabizi = words.filter((w) => !ENGLISH_WORDS.has(w) && looksArabizi(w)).length;
  const english = words.filter((w) => ENGLISH_WORDS.has(w)).length;
  // Strong Arabizi words only; shared ones like "ok"/"doctor" are neutral.
  return arabizi > 0 && arabizi >= english ? 'ar' : 'en';
}

/**
 * Common Arabic given names → their usual Latin spelling, so "دكتور عمر" finds
 * "Omar" in a doctor list that is stored in English. The language model covers
 * names not listed here; this keeps the common ones working without it.
 */
export const ARABIC_NAME_TO_LATIN: Record<string, string[]> = {
  عمر: ['omar', 'umar'],
  مريم: ['mariam', 'maryam', 'miriam'],
  نور: ['noor', 'nour', 'nur'],
  يوسف: ['yousef', 'yusuf', 'youssef', 'yousuf'],
  دانه: ['dana', 'danah'],
  دانا: ['dana', 'danah'],
  فهد: ['fahad', 'fahd'],
  احمد: ['ahmad', 'ahmed'],
  محمد: ['mohammad', 'mohammed', 'muhammad', 'mohamed'],
  علي: ['ali'],
  خالد: ['khaled', 'khalid'],
  فاطمه: ['fatima', 'fatema'],
  سارا: ['sara', 'sarah'],
  سلمان: ['salman'],
  ناصر: ['nasser', 'nasir', 'naser'],
  حمد: ['hamad'],
  بدر: ['badr', 'bader'],
  سعد: ['saad', 'saed'],
  عبدالله: ['abdullah', 'abdallah'],
  عبدالرحمن: ['abdulrahman', 'abdelrahman'],
  هند: ['hind'],
  لولوه: ['lulwa', 'lolwa'],
  ريم: ['reem', 'rim'],
  هدى: ['huda', 'hoda'],
  هدي: ['huda', 'hoda'],
  منى: ['mona', 'muna'],
  مني: ['mona', 'muna'],
  صالح: ['saleh', 'salih'],
  الصباح: ['al-sabah', 'alsabah', 'sabah'],
  حداد: ['haddad'],
  خليل: ['khalil'],
  رحمن: ['rahman'],
  ناصر_: ['nasser'],
  صالح_: ['saleh'],
  جاسم: ['jasem', 'jassim'],
  فيصل: ['faisal', 'faysal'],
  طارق: ['tareq', 'tariq'],
  وليد: ['waleed', 'walid'],
  ماجد: ['majed', 'majid'],
  سامي: ['sami', 'samy'],
  رنا: ['rana'],
  لينا: ['lina'],
  ليلى: ['layla', 'laila', 'leila'],
  ليلي: ['layla', 'laila', 'leila'],
};

const NORMALISED_NAME_MAP: Record<string, string[]> = Object.fromEntries(
  Object.entries(ARABIC_NAME_TO_LATIN).map(([k, v]) => [normalize(k.replace(/_$/, '')), v]),
);

/** Latin spellings for an Arabic word (normalised), or [] if unknown. */
export function latinForArabicWord(normalisedWord: string): string[] {
  return NORMALISED_NAME_MAP[normalisedWord.replace(/^ال/, '')] ?? NORMALISED_NAME_MAP[normalisedWord] ?? [];
}
