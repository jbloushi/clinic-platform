import { describe, expect, it } from 'vitest';
import { parseActivationCommand } from './activation';

const parse = (text: string) => parseActivationCommand(text, '/clinic', '/stop');

describe('parseActivationCommand', () => {
  it('starts on the phrase alone or followed by a request', () => {
    expect(parse('/clinic')).toEqual({ kind: 'start', rest: '' });
    expect(parse('  /Clinic  ')).toEqual({ kind: 'start', rest: '' });
    expect(parse('/clinic أبي موعد بكرة')).toEqual({ kind: 'start', rest: 'أبي موعد بكرة' });
  });

  it('stops on the stop phrase', () => {
    expect(parse('/stop')).toEqual({ kind: 'stop' });
    expect(parse('/STOP ')).toEqual({ kind: 'stop' });
  });

  it('ignores everything else, including lookalikes', () => {
    expect(parse('hello')).toEqual({ kind: 'other' });
    expect(parse('/clinics')).toEqual({ kind: 'other' });
    expect(parse('please /clinic')).toEqual({ kind: 'other' });
    expect(parse('/stop now')).toEqual({ kind: 'other' });
    expect(parse('')).toEqual({ kind: 'other' });
  });

  it('works with an Arabic phrase', () => {
    expect(parseActivationCommand('مساعد العيادة احجز لي', 'مساعد العيادة', '/stop')).toEqual({ kind: 'start', rest: 'احجز لي' });
  });
});
