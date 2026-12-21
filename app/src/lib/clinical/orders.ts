import { prisma } from '@/lib/db';
import { normalizeOrders, type OrderStatus, type OrderType, type RawOrder } from './orders-core';

export type OrderStaff = { id: string; firstName?: string | null; lastName?: string | null; role: string };

export type SavedOrders = { saved: number; rejected: string[] };

/**
 * Writes the orders from a signed visit. Everything the clinician entered is
 * saved or reported: a line is never dropped without it appearing in `rejected`.
 */
export async function saveOrders(input: {
  patientId: string;
  encounterId?: string | null;
  appointmentId?: string | null;
  staff: OrderStaff;
  orders: RawOrder[];
}): Promise<SavedOrders> {
  const { orders, rejected } = normalizeOrders(input.orders);
  if (orders.length === 0) return { saved: 0, rejected };
  const name = [input.staff.firstName, input.staff.lastName].filter(Boolean).join(' ') || null;
  await prisma.chartOrder.createMany({
    data: orders.map((o) => ({
      patientId: input.patientId,
      encounterId: input.encounterId ?? null,
      appointmentId: input.appointmentId ?? null,
      type: o.type,
      text: o.text,
      orderedBy: `staff:${input.staff.id}`,
      orderedByName: name,
    })),
  });
  return { saved: orders.length, rejected };
}

/** Orders for one kind, newest first. A doctor sees their own; an admin sees all. */
export async function listOrders(staff: { id: string; role: string }, type: OrderType | OrderType[], limit = 200) {
  return prisma.chartOrder.findMany({
    where: {
      type: Array.isArray(type) ? { in: type } : type,
      ...(staff.role === 'admin' ? {} : { orderedBy: `staff:${staff.id}` }),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

/** Orders on one patient's chart (the caller has already been authorised to open it). */
export async function listPatientOrders(patientId: string) {
  return prisma.chartOrder.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' }, take: 200 });
}

/** Mark an order done or cancelled. Only its author or an admin may. */
export async function setOrderStatus(staff: { id: string; role: string }, orderId: string, status: OrderStatus): Promise<boolean> {
  const order = await prisma.chartOrder.findUnique({ where: { id: orderId } });
  if (!order) return false;
  if (staff.role !== 'admin' && order.orderedBy !== `staff:${staff.id}`) return false;
  await prisma.chartOrder.update({ where: { id: orderId }, data: { status } });
  return true;
}
