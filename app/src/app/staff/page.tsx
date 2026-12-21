import { redirect } from 'next/navigation';

/** `/staff` was a dead address (only `/staff/login` existed); send it to the shared sign-in, staff tab. */
export default function StaffIndexRedirect() {
  redirect('/login?tab=staff');
}
