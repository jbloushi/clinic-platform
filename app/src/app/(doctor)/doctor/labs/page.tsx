import { OrdersList } from '@/components/domain/orders-list';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <OrdersList type="lab" title="Lab requests" description="Lab tests you ordered while signing visits." emptyTitle="No lab requests yet" />;
}
