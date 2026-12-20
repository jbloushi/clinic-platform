import { getT } from '@/lib/i18n/server';

/** Every booking step had the bare site name as its tab title. */
export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('nav.bookAppointment') };
}

export default function BookLayout({ children }: { children: React.ReactNode }) {
  return children;
}
