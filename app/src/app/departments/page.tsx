import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PatientShell } from '@/components/domain/patient-shell';
import { EmptyState } from '@/components/domain/states';
import { listDepartments } from '@/lib/data/reference-repo';
import { getT } from '@/lib/i18n/server';

export const revalidate = 300;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('nav.departments') };
}

export default async function DepartmentsPage() {
  const [{ t, locale }, departments] = await Promise.all([
    getT(),
    listDepartments({ publishedOnly: true }),
  ]);

  return (
    <PatientShell>
      <div className="mx-auto max-w-5xl px-5 py-10 md:px-8 md:py-12">
        <p className="text-sm font-semibold text-primary">{t('browse.dept.eyebrow')}</p>
        <h1 className="mt-2 font-editorial text-[28px] font-semibold tracking-tight md:text-4xl">
          {t('browse.dept.title')}
        </h1>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-muted-foreground">
          {t('browse.dept.desc')}
        </p>

        {departments.length === 0 ? (
          <div className="mt-8 rounded-card border bg-surface">
            <EmptyState
              title={t('browse.dept.none')}
              description={t('browse.dept.noneDesc')}
            />
          </div>
        ) : (
          <div className="mt-8 divide-y rounded-card border bg-surface">
            {departments.map((department) => (
              <Link
                key={department.id}
                href={`/departments/${department.slug}`}
                className="grid gap-2 p-5 hover:bg-muted sm:grid-cols-[1fr_1.5fr_auto] sm:items-center md:p-6"
              >
                <h2 className="font-semibold">
                  {locale === 'ar' ? department.nameAr : department.nameEn}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {locale === 'ar' ? department.summaryAr : department.summaryEn}
                </p>
                <ArrowRight className="h-4 w-4 text-primary rtl:rotate-180" aria-hidden />
              </Link>
            ))}
          </div>
        )}
      </div>
    </PatientShell>
  );
}
