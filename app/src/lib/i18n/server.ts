import { directionFor, type Locale } from '../i18n';
import { getLocale } from '../i18n-server';
import { makeT, type TFunction } from './translate';

/** For server components: `const { t, locale } = await getT();` */
export async function getT(): Promise<{ t: TFunction; locale: Locale; dir: 'ltr' | 'rtl' }> {
  const locale = await getLocale();
  return { t: makeT(locale), locale, dir: directionFor(locale) };
}
