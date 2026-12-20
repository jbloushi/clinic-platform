import { Suspense } from 'react';
import { LoginTabs } from './login-tabs';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Suspense fallback={null}>
        <LoginTabs initialTab={tab === 'staff' ? 'staff' : 'patient'} />
      </Suspense>
    </main>
  );
}
