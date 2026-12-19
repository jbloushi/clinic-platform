import Link from 'next/link';
import { PublicShell } from '@/components/domain/public-shell';
import { Button } from '@/components/ui/button';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('browse.contact.eyebrow') };
}

export default async function ContactPage() {
  const { t } = await getT();
  return (
    <PublicShell>
      <div className="mx-auto max-w-4xl px-4 py-12">
        <p className="text-sm font-semibold text-primary">{t('browse.contact.eyebrow')}</p>
        <h1 className="mt-2 text-4xl font-semibold">{t('browse.contact.title')}</h1>
        <p className="mt-5 max-w-2xl text-lg text-muted-foreground">{t('browse.contact.body')}</p>
        <Button asChild size="lg" className="mt-8">
          <Link href="/book/v2">{t('browse.contact.book')}</Link>
        </Button>
        <p className="mt-8 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          <strong className="text-foreground">{t('browse.contact.emergency')}</strong> {t('browse.contact.emergencyBody')}
        </p>
      </div>
    </PublicShell>
  );
}
