import { holdLabels } from '@/lib/booking/hold-labels';
import Link from 'next/link';
import { PublicShell } from '@/components/domain/public-shell';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { formatPrice } from '@/lib/utils';
import { changeOptions, describePolicy, policyForHold } from '@/lib/booking/policy';
import { commitWarning } from '@/lib/booking/change-notice';
import { formatWhen } from '@/lib/notify';
import { getLocale } from '@/lib/i18n-server';
import { CheckoutActions } from './checkout-actions';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE } from '@/lib/i18n';

export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const lang = (await getLocale()) === 'ar' ? 'ar' : 'en';
  return { title: T[lang].title, robots: { index: false } };
}

const T = {
  en: {
    title: 'Complete your payment',
    test: 'TEST PAYMENT — this is a simulated KNET checkout for the prototype. No card is needed and no money is taken.',
    payBy: 'Pay before',
    amount: 'Amount',
    confirmed: 'Your appointment is already confirmed.',
    view: 'View appointment',
    released: 'This booking was released because payment was not received in time (or it was cancelled).',
    again: 'Book again',
    notFound: 'We could not find this booking.',
    notReal: 'Online payment is not available for this booking.',
  },
  ar: {
    title: 'أكمل الدفع',
    test: 'دفع تجريبي — هذي صفحة KNET محاكاة للنموذج الأولي. ما تحتاج بطاقة وما يتم سحب أي مبلغ.',
    payBy: 'ادفع قبل',
    amount: 'المبلغ',
    confirmed: 'موعدك مؤكد من قبل.',
    view: 'عرض الموعد',
    released: 'انلغى هالحجز لأن الدفع ما وصل في الوقت (أو تم إلغاؤه).',
    again: 'احجز من جديد',
    notFound: 'ما لقينا هالحجز.',
    notReal: 'الدفع الإلكتروني غير متاح لهذا الحجز.',
  },
} as const;

/**
 * The checkout a patient lands on from "Pay" on the website or from the link
 * we send on WhatsApp. Reachable without a website login on purpose (the link
 * opens in a phone browser); the booking id is the capability, and the page
 * shows only what the patient already knows about their own booking.
 */
export default async function PayPage({ params }: { params: Promise<{ holdId: string }> }) {
  const { holdId } = await params;
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  const identity = hold?.patientIdentityId ? await prisma.patientIdentity.findUnique({ where: { id: hold.patientIdentityId } }) : null;
  // This page opens from a WhatsApp link, so the language the patient saved on
  // their account sets it by default. A language they pick here with the toggle
  // (a cookie) wins over that, otherwise the toggle would appear to do nothing.
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  const saved = identity?.preferredLanguage === 'en' || identity?.preferredLanguage === 'ar' ? identity.preferredLanguage : null;
  const lang: 'en' | 'ar' = chosen === 'en' || chosen === 'ar' ? chosen : saved ?? ((await getLocale()) === 'ar' ? 'ar' : 'en');
  const t = T[lang];

  let body: React.ReactNode;
  if (!hold || !hold.patientIdentityId) {
    // A mistyped or stale link: offer the way forward instead of a dead end.
    body = (
      <Notice>
        {t.notFound}{' '}
        <Link className="font-semibold underline" href="/book/v2">
          {t.again}
        </Link>
      </Notice>
    );
  } else if (hold.status === 'confirmed') {
    body = (
      <Notice>
        {t.confirmed}{' '}
        <Link className="font-semibold underline" href={`/book/confirmed?id=${hold.id}`}>
          {t.view}
        </Link>
      </Notice>
    );
  } else if (!['held', 'pending_payment', 'finalization_failed'].includes(hold.status) || (hold.holdExpiresAt < new Date() && hold.status !== 'finalization_failed')) {
    body = (
      <Notice>
        {t.released}{' '}
        <Link className="font-semibold underline" href="/book/v2">
          {t.again}
        </Link>
      </Notice>
    );
  } else if (env.PAYMENTS_PROVIDER !== 'mock') {
    body = <Notice>{t.notReal}</Notice>;
  } else {
    const policy = await policyForHold(hold);
    const labels = await holdLabels(hold, lang);
    const warnings = commitWarning(changeOptions(policy, hold.startAt, 0), lang);
    const amount = formatPrice(hold.servicePriceSnapshot ?? 0, 'KWD', lang);
    body = (
      <div className="space-y-5" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
        <p role="note" className="rounded-control border border-tint-gold-border bg-tint-gold p-3.5 text-[13px] font-medium leading-relaxed text-accent-foreground">
          {t.test}
        </p>
        <div className="rounded-control border bg-surface p-4">
          <p className="text-[15px] font-semibold">{labels.service}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {labels.doctor} · {labels.branch}
          </p>
          <p className="text-[13px] text-muted-foreground">{formatWhen(hold.startAt, lang)}</p>
          <dl className="mt-3 flex items-baseline justify-between border-t pt-3">
            <dt className="text-sm text-muted-foreground">{t.amount}</dt>
            <dd className="font-editorial text-2xl font-semibold tabular-nums">{amount}</dd>
          </dl>
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            {t.payBy} <b>{formatWhen(hold.holdExpiresAt, lang)}</b>
          </p>
        </div>
        {warnings.length > 0 && (
          <div role="note" className="space-y-1 rounded-control border border-tint-gold-border bg-tint-gold p-3.5 text-[13px] font-medium leading-relaxed text-foreground">
            {warnings.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        <CheckoutActions holdId={hold.id} lang={lang} />
        <ul className="list-disc space-y-1 ps-5 text-[12.5px] leading-relaxed text-muted-foreground">
          {describePolicy(policy, lang).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <PublicShell>
      <div className="mx-auto max-w-lg px-4 py-8">
        <h1 className="mb-5 font-editorial text-2xl font-semibold" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          {t.title}
        </h1>
        {body}
      </div>
    </PublicShell>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-control border bg-surface p-4 text-sm leading-relaxed">{children}</p>;
}
