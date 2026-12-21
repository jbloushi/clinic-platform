import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { listOrders, listPatientOrders, saveOrders, setOrderStatus } from '@/lib/clinical/orders';

/**
 * Orders entered while signing a visit must end up on the chart and on the
 * ordering doctor's pages — they used to be written only to the audit log.
 */

const tag = `test-orders-${Date.now()}`;
const doctorA = { id: `${tag}-a`, firstName: 'Omar', lastName: 'Haddad', role: 'doctor' };
const doctorB = { id: `${tag}-b`, firstName: 'Mariam', lastName: 'Sabah', role: 'doctor' };
const admin = { id: `${tag}-admin`, role: 'admin' };
const patientId = `${tag}-patient`;

afterAll(async () => {
  await prisma.chartOrder.deleteMany({ where: { patientId } });
});

describe('visit orders', () => {
  it('keeps every lab, imaging, follow-up and prescription entered at signing', async () => {
    const result = await saveOrders({
      patientId,
      encounterId: 'enc-1',
      appointmentId: 'appt-1',
      staff: doctorA,
      orders: [
        { type: 'lab', text: 'CBC and ferritin' },
        { type: 'imaging', text: 'Abdominal ultrasound' },
        { type: 'followup', text: 'Review in 2 weeks' },
        { type: 'prescription', text: 'Omeprazole — 20 mg daily' },
        { type: 'prescription', text: 'Domperidone — 10 mg before meals' },
      ],
    });
    expect(result).toEqual({ saved: 5, rejected: [] });

    const onChart = await listPatientOrders(patientId);
    expect(onChart).toHaveLength(5);
    expect(onChart.every((o) => o.encounterId === 'enc-1' && o.orderedByName === 'Omar Haddad' && o.status === 'ordered')).toBe(true);
  });

  it('reports a line it cannot keep instead of dropping it silently', async () => {
    const result = await saveOrders({ patientId, staff: doctorA, orders: [{ type: 'physio', text: 'Back exercises' }, { type: 'lab', text: '  ' }] });
    expect(result.saved).toBe(0);
    expect(result.rejected).toEqual(['physio: Back exercises']);
  });

  it('shows a doctor their own orders; an admin sees all', async () => {
    expect((await listOrders(doctorA, 'lab')).filter((o) => o.patientId === patientId)).toHaveLength(1);
    expect((await listOrders(doctorB, 'lab')).filter((o) => o.patientId === patientId)).toHaveLength(0);
    expect((await listOrders(admin, 'lab')).filter((o) => o.patientId === patientId)).toHaveLength(1);
    expect((await listOrders(doctorA, 'prescription')).filter((o) => o.patientId === patientId)).toHaveLength(2);
  });

  it('lets only the author or an admin mark an order done', async () => {
    const lab = (await listOrders(doctorA, 'lab')).find((o) => o.patientId === patientId)!;
    expect(await setOrderStatus(doctorB, lab.id, 'done')).toBe(false);
    expect((await prisma.chartOrder.findUniqueOrThrow({ where: { id: lab.id } })).status).toBe('ordered');
    expect(await setOrderStatus(doctorA, lab.id, 'done')).toBe(true);
    expect((await prisma.chartOrder.findUniqueOrThrow({ where: { id: lab.id } })).status).toBe('done');
    expect(await setOrderStatus(admin, lab.id, 'cancelled')).toBe(true);
    expect(await setOrderStatus(admin, 'does-not-exist', 'done')).toBe(false);
  });
});
