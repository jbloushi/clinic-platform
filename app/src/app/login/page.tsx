import { Suspense } from 'react';
import Link from 'next/link';
import { ClinicBrand } from '@/components/domain/brand-mark';
import { getT } from '@/lib/i18n/server';
import { LoginTabs } from './login-tabs';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, { t }] = await Promise.all([searchParams, getT()]);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-4">
      {/* The only way off this screen used to be the browser's back button. */}
      <Link href="/" aria-label={t('shell.home')} className="flex min-h-11 items-center">
        <ClinicBrand size={34} />
      </Link>
      <Suspense fallback={null}>
        <LoginTabs initialTab={tab === 'staff' ? 'staff' : 'patient'} />
      </Suspense>
    </main>
  );
}
