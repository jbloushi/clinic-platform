import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/domain/page-header';
import { requirePatient } from '@/lib/auth/guards';
import { getWalletBalance, listWalletTransactions } from '@/lib/data/platform-repo';
import { formatDateTime, formatPrice } from '@/lib/utils';
import { getT } from '@/lib/i18n/server';
import { prisma } from '@/lib/db';
import { CivilIdCard } from './civil-id-card';
import { NameField } from './name-field';
import { canChangeName } from '@/lib/patient/names';

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const { t, locale } = await getT();
  const patient = await requirePatient();
  const civil = await prisma.patientIdentity.findUnique({ where: { id: patient.id }, select: { civilIdLast4: true, openemrPatientUuid: true, firstName: true, lastName: true } });
  const [balance, tx] = await Promise.all([getWalletBalance(patient.id), listWalletTransactions(patient.id)]);

  return (
    <div>
      <PageHeader title={t('profile.title')} description={t('profile.desc')} />

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">{t('profile.contact')}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{t('profile.name')}</p>
              <NameField firstName={civil?.firstName ?? ''} lastName={civil?.lastName ?? ''} canChange={canChangeName(civil ?? {})} />
            </div>
            <Field label={t('profile.mobile')} value={patient.mobile} dir="ltr" />
          </CardContent>
        </Card>

        <CivilIdCard initialLast4={civil?.civilIdLast4 ?? null} />

        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">{t('profile.wallet')}</CardTitle>
            <p className="text-3xl font-semibold">{formatPrice(balance, 'KWD', locale)}</p>
          </CardHeader>
          <CardContent>
            {tx.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('profile.noWallet')}</p>
            ) : (
              <ul className="divide-y text-sm">
                {tx.slice(0, 8).map((tx_) => (
                  <li key={tx_.id} className="flex items-center justify-between py-2">
                    <span className="capitalize">{tx_.source.replace(/_/g, ' ')}</span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(tx_.createdAt.toISOString(), locale)}</span>
                    <span className={`text-sm font-medium ${tx_.amountMinor >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {tx_.amountMinor >= 0 ? '+' : ''}{formatPrice(tx_.amountMinor, tx_.currency, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Field({ label, value, dir }: { label: string; value?: string | null; dir?: 'ltr' | 'rtl' }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-medium" dir={dir}>{value || '—'}</p>
    </div>
  );
}
