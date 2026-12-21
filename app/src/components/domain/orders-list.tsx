import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';
import { getDataProvider } from '@/lib/data';
import { requireStaff } from '@/lib/auth/guards';
import { listOrders, setOrderStatus } from '@/lib/clinical/orders';
import type { OrderStatus, OrderType } from '@/lib/clinical/orders-core';
import { formatDateTime } from '@/lib/utils';

async function changeStatus(formData: FormData) {
  'use server';
  const staff = await requireStaff(['doctor', 'admin']);
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '') as OrderStatus;
  if (!id || !['done', 'cancelled', 'ordered'].includes(status)) return;
  await setOrderStatus(staff, id, status);
  revalidatePath('/doctor', 'layout');
}

const STATUS_LABEL: Record<string, string> = { ordered: 'Ordered', done: 'Done', cancelled: 'Cancelled' };
const STATUS_STYLE: Record<string, string> = {
  ordered: 'bg-tint-gold text-accent-foreground border-tint-gold-border',
  done: 'bg-tint-teal text-primary border-tint-teal-border',
  cancelled: 'bg-muted text-muted-foreground border-tint-neutral-border',
};

/**
 * One page per kind of order (labs, imaging, follow-ups, prescriptions): what
 * this doctor ordered while signing visits, with a way to mark each done or cancel it.
 */
export async function OrdersList({ type, title, description, emptyTitle }: { type: OrderType; title: string; description: string; emptyTitle: string }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const orders = await listOrders(staff, type);
  const dp = getDataProvider();
  const ids = [...new Set(orders.map((o) => o.patientId))];
  const names = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      const p = await dp.getPatientById(id).catch(() => null);
      names.set(id, p ? `${p.firstName} ${p.lastName}`.trim() : 'Unknown patient');
    }),
  );

  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      {orders.length === 0 ? (
        <Card>
          <EmptyState title={emptyTitle} description="Orders appear here when you add them while signing a visit." />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-4">
                <div className="min-w-[12rem] flex-1">
                  <Link href={`/doctor/patients/${o.patientId}`} className="font-medium hover:underline">
                    {names.get(o.patientId)}
                  </Link>
                  <p className="mt-0.5 break-words text-sm">{o.text}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{formatDateTime(o.createdAt.toISOString())}</span>
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 font-semibold ${STATUS_STYLE[o.status] ?? STATUS_STYLE.ordered}`}>
                      {STATUS_LABEL[o.status] ?? o.status}
                    </span>
                  </p>
                </div>
                {o.status === 'ordered' || type === 'prescription' ? (
                  <div className="flex flex-wrap gap-1">
                    {type === 'prescription' && o.status !== 'cancelled' && (
                      <Button asChild size="sm" variant="ghost" className="min-h-[44px]">
                        <Link href={`/prescription/${o.id}`}>Print</Link>
                      </Button>
                    )}
                    {o.status === 'ordered' &&
                      ([['done', 'Mark done', 'outline'], ['cancelled', 'Cancel', 'ghost']] as const).map(([status, label, variant]) => (
                        <form key={status} action={changeStatus}>
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="status" value={status} />
                          <Button type="submit" size="sm" variant={variant} className="min-h-[44px]">
                            {label}
                          </Button>
                        </form>
                      ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
