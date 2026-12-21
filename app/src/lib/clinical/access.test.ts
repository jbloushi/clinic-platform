import { beforeEach, describe, expect, it, vi } from 'vitest';

const appointments = vi.fn();
vi.mock('@/lib/data', () => ({ getDataProvider: () => ({ getAppointments: appointments }) }));
vi.mock('@/lib/db', () => ({ prisma: { chartAccessLog: { create: vi.fn() } } }));

import { canOpenChart } from './access';

const doctor = { id: 'd1', role: 'doctor', firstName: 'A', lastName: 'B', practitionerId: 'prac-1' };

describe('canOpenChart', () => {
  beforeEach(() => appointments.mockReset());

  it('lets a doctor open a patient they have an appointment with', async () => {
    appointments.mockResolvedValue([{ practitionerId: 'prac-1', status: 'confirmed' }]);
    expect(await canOpenChart(doctor, 'p1')).toBe(true);
  });

  it('refuses a doctor with no relationship, or only a cancelled appointment', async () => {
    appointments.mockResolvedValue([{ practitionerId: 'prac-2', status: 'confirmed' }, { practitionerId: 'prac-1', status: 'cancelled' }]);
    expect(await canOpenChart(doctor, 'p1')).toBe(false);
  });

  it('refuses a doctor who is not linked to a practitioner', async () => {
    expect(await canOpenChart({ ...doctor, practitionerId: null }, 'p1')).toBe(false);
  });

  it('allows admins and refuses reception and finance', async () => {
    expect(await canOpenChart({ ...doctor, role: 'admin', practitionerId: null }, 'p1')).toBe(true);
    expect(await canOpenChart({ ...doctor, role: 'reception' }, 'p1')).toBe(false);
    expect(await canOpenChart({ ...doctor, role: 'finance' }, 'p1')).toBe(false);
  });
});
