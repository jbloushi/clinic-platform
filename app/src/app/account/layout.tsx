import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { requirePatient } from '@/lib/auth/guards';
import { ClinicBrand } from '@/components/domain/brand-mark';
import { LanguageSwitcher } from '@/components/domain/language-switcher';
import { PatientMobileNav } from '@/components/domain/patient-mobile-nav';
import { getT } from '@/lib/i18n/server';
import { AccountTopNav } from './account-nav';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('nav.tab.accountFull') };
}

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const [patient, { t, locale }] = await Promise.all([requirePatient(), getT()]);
  const name = patient.firstName
    ? `${patient.firstName} ${patient.lastName ?? ''}`.trim()
    : patient.mobile;

  return (
    <div className="has-mobile-nav min-h-screen bg-background">
      <a
        href="#account-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3"
      >
        {t('shell.skip')}
      </a>

      <header className="sticky top-0 z-30 border-b bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-3 px-5 py-2 md:px-8">
          <Link href="/" aria-label={t('account.homeLabel')} className="flex min-h-11 min-w-0 items-center">
            <ClinicBrand size={32} />
          </Link>
          <div className="ms-auto flex items-center gap-2">
            <AccountTopNav />
            <LanguageSwitcher locale={locale} />
            <div className="flex items-center gap-2 rounded-full border ps-3 pe-1.5 py-1">
              <span className="hidden max-w-[120px] truncate text-xs text-muted-foreground sm:inline">
                {name}
              </span>
              {/* `<form method="POST">`, not a `<Link>` — this sign-out button
                  sits in a `sticky top-0` header, so it's in the viewport on
                  every account page; Next.js's <Link> prefetch would have
                  silently fired the logout request with no click at all. */}
              <form action="/api/auth/patient/logout" method="POST">
                <button
                  type="submit"
                  aria-label={t('account.signOut')}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </header>

      <main id="account-content" className="mx-auto max-w-5xl px-5 py-6 md:px-8 md:py-8">
        {children}
      </main>

      <PatientMobileNav />
    </div>
  );
}
