import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A disabled staff account must lose access at once, not when its session cookie runs out. */

const state = vi.hoisted(() => ({
  session: { staff: undefined as undefined | { id: string; role: string } },
  account: null as null | { active: boolean },
  useMock: false,
  lookups: 0,
}));

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), cache: <T,>(fn: T) => fn }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock('./session', () => ({ getSession: async () => state.session }));
vi.mock('@/lib/env', () => ({ get useMock() { return state.useMock; } }));
vi.mock('@/lib/db', () => ({
  prisma: { staffUser: { findUnique: async () => { state.lookups += 1; return state.account; } } },
}));

import { requireStaff } from './guards';

beforeEach(() => {
  state.session = { staff: { id: 'u1', role: 'reception' } };
  state.account = { active: true };
  state.useMock = false;
  state.lookups = 0;
});

describe('requireStaff', () => {
  it('lets an active account in', async () => {
    await expect(requireStaff(['reception'])).resolves.toMatchObject({ id: 'u1' });
  });
  it('turns away an account that has been disabled since it signed in', async () => {
    state.account = { active: false };
    await expect(requireStaff()).rejects.toThrow('REDIRECT /login?tab=staff&disabled=1');
  });
  it('turns away an account that no longer exists', async () => {
    state.account = null;
    await expect(requireStaff()).rejects.toThrow('REDIRECT /login?tab=staff&disabled=1');
  });
  it('checks the role first, and not the database for someone who is not signed in', async () => {
    state.session = { staff: undefined };
    await expect(requireStaff()).rejects.toThrow('REDIRECT /login?tab=staff');
    state.session = { staff: { id: 'u1', role: 'finance' } };
    await expect(requireStaff(['admin'])).rejects.toThrow('forbidden=1');
    expect(state.lookups).toBe(0);
  });
  it('skips the lookup for the demo accounts in mock mode', async () => {
    state.useMock = true;
    state.account = null;
    await expect(requireStaff()).resolves.toMatchObject({ id: 'u1' });
    expect(state.lookups).toBe(0);
  });
});
