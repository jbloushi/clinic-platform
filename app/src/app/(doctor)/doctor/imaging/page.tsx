import { OrdersList } from '@/components/domain/orders-list';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <OrdersList type="imaging" title="Imaging requests" description="Scans and X-rays you ordered while signing visits." emptyTitle="No imaging requests yet" />;
}
