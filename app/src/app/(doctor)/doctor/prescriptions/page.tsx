import { OrdersList } from '@/components/domain/orders-list';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <OrdersList type="prescription" title="Prescriptions" description="Everything you prescribed while signing visits." emptyTitle="No prescriptions yet" />;
}
