import { getT } from '@/lib/i18n/server';

/** Where the patient is in booking, so a long funnel never feels open-ended. Server component, no client state. */
export async function BookProgress({ step }: { step: 1 | 2 | 3 }) {
  const { t } = await getT();
  const labels = [t('book.progress.choose'), t('book.details.title'), t('book.review.title')];
  return (
    <nav aria-label={t('book.progress')} className="mb-5">
      <p className="sr-only">{t('book.progress.stepOf', { n: step, total: 3 })}</p>
      <ol className="flex items-center gap-2" aria-hidden>
        {labels.map((label, i) => {
          const n = i + 1;
          const state = n < step ? 'done' : n === step ? 'current' : 'todo';
          return (
            <li key={label} className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className={`h-1.5 rounded-full ${state === 'todo' ? 'bg-muted' : 'bg-primary'}`} />
              <span className={`truncate text-[11.5px] ${state === 'current' ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
