import { BookShell } from '@/components/domain/book-shell';
import { listBranches } from '@/lib/data/reference-repo';
import { getT } from '@/lib/i18n/server';
import { V2Entry } from './entry';

export const dynamic = 'force-dynamic';

export default async function BookV2Page({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string; department?: string; service?: string }>;
}) {
  const { branch, department, service } = await searchParams;
  const { t, locale } = await getT();
  const branches = await listBranches({ publishedOnly: true });

  return (
    <BookShell
      backHref="/"
      title={t('book.entry.title')}
      description={t('book.entry.description')}
    >
      <V2Entry
        branches={branches.map((item) => ({
          slug: item.slug,
          name: locale === 'ar' ? item.nameAr : item.nameEn,
          area: locale === 'ar' ? item.areaAr : item.areaEn,
        }))}
        initialBranch={branch}
        initialDepartment={department}
        initialService={service}
      />
    </BookShell>
  );
}
