import { redirect } from 'next/navigation';

/** Old address — staff now sign in on the shared /login screen. */
export default async function StaffLoginRedirect({ searchParams }: { searchParams: Promise<{ forbidden?: string }> }) {
  const { forbidden } = await searchParams;
  redirect(forbidden ? '/login?tab=staff&forbidden=1' : '/login?tab=staff');
}
