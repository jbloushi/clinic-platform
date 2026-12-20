import { PublicShell } from '@/components/domain/public-shell';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('browse.insurance.eyebrow') };
}

export default async function InsurancePage() {
  const { t } = await getT();
  return (
    <PublicShell>
      <div className="mx-auto max-w-4xl px-4 py-12">
        <p className="text-sm font-semibold text-primary">{t('browse.insurance.eyebrow')}</p>
        <h1 className="mt-2 text-4xl font-semibold">{t('browse.insurance.title')}</h1>
        <p className="mt-5 max-w-2xl text-lg text-muted-foreground">{t('browse.insurance.body')}</p>
        <div className="mt-8 rounded-xl border bg-card p-6">
          <h2 className="font-semibold">{t('browse.insurance.ready')}</h2>
          <ul className="mt-3 list-disc space-y-2 ps-5 text-sm text-muted-foreground">
            <li>{t('browse.insurance.r1')}</li>
            <li>{t('browse.insurance.r2')}</li>
            <li>{t('browse.insurance.r3')}</li>
          </ul>
        </div>
      </div>
    </PublicShell>
  );
}
