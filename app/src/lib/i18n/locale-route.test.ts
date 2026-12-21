import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/locale/route';

const call = (qs: string, origin = 'http://localhost:3010') => GET(new Request(`${origin}/api/locale?${qs}`));

describe('GET /api/locale', () => {
  it('sets the cookie and redirects with a relative address, never the host the app sees', async () => {
    const res = await call('locale=ar&next=%2Fdoctors');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/doctors');
    expect(res.headers.get('set-cookie')).toContain('=ar');
  });

  it('refuses a redirect to another site', async () => {
    for (const next of ['%2F%2Fevil.example', 'https%3A%2F%2Fevil.example', 'evil']) {
      const res = await call(`locale=en&next=${next}`);
      expect(res.headers.get('location')).toBe('/');
    }
  });

  it('rejects an unknown language', async () => {
    expect((await call('locale=xx')).status).toBe(400);
  });
});
