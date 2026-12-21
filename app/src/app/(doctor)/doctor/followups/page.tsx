import { OrdersList } from '@/components/domain/orders-list';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <OrdersList type="followup" title="Follow-ups" description="Follow-up visits you asked for while signing visits." emptyTitle="No follow-ups yet" />;
}
