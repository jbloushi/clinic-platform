import Link from 'next/link';
import { CalendarDays, LayoutDashboard, LogIn, Menu, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { ClinicBrand, CLINIC_NAME } from './brand-mark';
import { LanguageSwitcher } from './language-switcher';
import { PublicNavLinks, PublicNavMenuLinks } from './public-nav-links';
import { Button } from '@/components/ui/button';
import { getT } from '@/lib/i18n/server';
import { getSession } from '@/lib/auth/session';
import type { MessageKey } from '@/lib/i18n/translate';

/**
 * Where the header's account button goes. A signed-in visitor was being offered
 * "Sign in" on every marketing page; send them to their own area instead.
 */
async function accountLink(): Promise<{ href: string; label: MessageKey; icon: typeof LogIn }> {
  const session = await getSession().catch(() => null);
  if (session?.patient) return { href: '/account/appointments', label: 'nav.myVisits', icon: UserRound };
  if (session?.staff) {
    return {
      href: session.staff.role === 'doctor' ? '/doctor' : '/ops',
      label: 'nav.staffPortal',
      icon: LayoutDashboard,
    };
  }
  return { href: '/login', label: 'nav.signIn', icon: LogIn };
}

/**
 * Marketing header and footer for the patient site.
 *
 * Kept apart from `PatientShell` so the shell can compose them without the two
 * modules importing each other.
 */
export async function PublicHeader() {
  const [{ t, locale }, account] = await Promise.all([getT(), accountLink()]);
  const AccountIcon = account.icon;

  return (
    <header className="sticky top-0 z-40 border-b bg-surface-soft/95 backdrop-blur">
      <div className="mx-auto flex min-h-16 max-w-6xl items-center gap-3 px-4 py-2">
        <Link href="/" aria-label={`${CLINIC_NAME} · ${t('shell.home')}`} className="flex min-h-11 min-w-0 items-center">
          <ClinicBrand size={34} />
        </Link>

        <nav className="ms-auto hidden items-center gap-1 md:flex" aria-label={t('shell.mainNav')}>
          <PublicNavLinks />
        </nav>

        <div className="ms-auto flex items-center gap-2 md:ms-1">
          <LanguageSwitcher locale={locale} />
          <Button asChild size="sm" variant="outline" className="hidden rounded-control sm:inline-flex">
            <Link href={account.href}>
              <AccountIcon />
              {t(account.label)}
            </Link>
          </Button>
          <Button asChild size="sm" className="hidden rounded-control sm:inline-flex">
            <Link href="/book/v2">
              <CalendarDays />
              {t('nav.bookAppointment')}
            </Link>
          </Button>
          <details className="relative md:hidden">
            <summary
              className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-control border"
              aria-label={t('shell.openNav')}
            >
              <Menu className="h-5 w-5" />
            </summary>
            <nav
              className="absolute end-0 top-12 w-64 rounded-card border bg-surface p-2 shadow-lg"
              aria-label={t('shell.mobileNav')}
            >
              <Link
                href="/book/v2"
                className="mb-1 flex min-h-11 items-center gap-2 rounded-control bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground"
              >
                <CalendarDays className="h-4 w-4" />
                {t('nav.bookAppointment')}
              </Link>
              <PublicNavMenuLinks />
              <Link href={account.href} className="mt-1 flex min-h-11 items-center gap-2 rounded-control border px-3 py-3 text-sm font-medium">
                <AccountIcon className="h-4 w-4" />
                {t(account.label)}
              </Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

/** Footer links are 20px of text; the padding makes them a 44px target (DESIGN.md) without touching the typography. */
const FOOTER_LINK = 'flex min-h-11 items-center';

export async function PublicFooter() {
  const { t } = await getT();
  return (
    <footer className="border-t bg-surface">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div>
          <ClinicBrand size={32} />
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            {t('footer.tagline')}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold">{t('footer.patientInfo')}</h2>
          <div className="mt-3 grid gap-2 text-sm text-muted-foreground">
            <Link href="/branches" className={FOOTER_LINK}>{t('footer.branches')}</Link>
            <Link href="/insurance" className={FOOTER_LINK}>{t('footer.insurance')}</Link>
            <Link href="/contact" className={FOOTER_LINK}>{t('footer.contact')}</Link>
          </div>
        </div>
        <div className="space-y-3 text-sm text-muted-foreground">
          <p className="flex gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            {t('footer.record')}
          </p>
          <p className="flex gap-2">
            <Phone className="h-4 w-4 shrink-0" />
            {t('footer.urgent')}
          </p>
        </div>
      </div>
    </footer>
  );
}
