import { describe, expect, it } from 'vitest';
import { chooseOffers } from './offers';
import type { SlotOption } from '@/lib/assistant/search';

const opt = (doctorUuid: string, start: string, allowPatientChoice = true) =>
  ({ doctorUuid, start, end: start, allowPatientChoice, doctor: { id: doctorUuid, firstName: doctorUuid, lastName: '', title: 'Dr.' } }) as unknown as SlotOption;

const hold = { practitionerId: 'A', startAt: new Date('2031-05-10T09:00:00Z') };
const now = new Date('2031-05-09T00:00:00Z');

describe('chooseOffers', () => {
  const options = [
    opt('A', '2031-05-10T09:00:00Z'), // the time just lost
    opt('A', '2031-05-10T10:00:00Z'),
    opt('A', '2031-05-10T11:00:00Z'),
    opt('A', '2031-05-11T09:00:00Z'),
    opt('A', '2031-05-12T09:00:00Z'),
    opt('B', '2031-05-10T09:30:00Z'),
    opt('B', '2031-05-10T10:30:00Z'),
    opt('C', '2031-05-10T08:00:00Z'),
    opt('D', '2031-05-10T07:00:00Z'),
    opt('E', '2031-05-09T10:00:00Z', false), // cannot be booked by name
  ];

  it('offers the nearest three times with the same doctor, skipping the one just lost', () => {
    const out = chooseOffers(options, hold, now).filter((o) => o.doctorUuid === 'A');
    expect(out.map((o) => o.start)).toEqual(['2031-05-10T10:00:00Z', '2031-05-10T11:00:00Z', '2031-05-11T09:00:00Z']);
  });

  it('offers the earliest time with two other doctors, one each, and no doctor who cannot be chosen', () => {
    const others = chooseOffers(options, hold, now).filter((o) => o.doctorUuid !== 'A');
    expect(others.map((o) => [o.doctorUuid, o.start])).toEqual([['D', '2031-05-10T07:00:00Z'], ['C', '2031-05-10T08:00:00Z']]);
  });

  it('offers nothing in the past', () => {
    expect(chooseOffers(options, hold, new Date('2031-06-01T00:00:00Z'))).toEqual([]);
  });
});
