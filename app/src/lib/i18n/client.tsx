'use client';

import { createContext, useContext, useMemo } from 'react';
import type { Locale } from '../i18n';
import { makeT, type TFunction } from './translate';

const LocaleContext = createContext<Locale>('en');

/** Mounted once in the root layout so client components know the language without prop-drilling. */
export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useT(): TFunction {
  const locale = useContext(LocaleContext);
  return useMemo(() => makeT(locale), [locale]);
}
