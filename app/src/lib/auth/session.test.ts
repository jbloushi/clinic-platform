import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: vi.fn() }));
vi.mock('@/lib/env', () => ({ env: { AUTH_SESSION_SECRET: 'x'.repeat(40), APP_ENV: 'local' } }));

import { upgradeLegacySession, type SessionData } from './session';

describe('upgradeLegacySession', () => {
  it('reads the keys an older sign-in stored under their new names', () => {
    const session = {
      staff: { id: 's1', email: 'd@x', role: 'doctor', firstName: 'A', lastName: 'B', openemrUserId: 'prac-9' },
      patient: { id: 'p1', mobile: '5000', openemrPatientUuid: 'chart-3' },
    } as unknown as SessionData;
    upgradeLegacySession(session);
    expect(session.staff?.practitionerId).toBe('prac-9');
    expect(session.patient?.chartPatientId).toBe('chart-3');
  });

  it('leaves a current sign-in alone', () => {
    const session = {
      staff: { id: 's1', email: 'd@x', role: 'doctor', firstName: 'A', lastName: 'B', practitionerId: 'new', openemrUserId: 'old' },
    } as unknown as SessionData;
    upgradeLegacySession(session);
    expect(session.staff?.practitionerId).toBe('new');
  });
});
