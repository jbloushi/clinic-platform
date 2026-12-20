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

/** 'ar' when most letters are Arabic script, else 'en'. Digits and symbols don't count. */
export function detectLanguage(text: string, fallback: 'ar' | 'en' = 'ar'): 'ar' | 'en' {
  const arabic = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (arabic === 0 && latin === 0) return fallback;
  return arabic >= latin ? 'ar' : 'en';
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
