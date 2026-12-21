import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The grey used for secondary text (`text-muted-foreground`) must stay readable
 * on every surface it can sit on. It was #6B7A76, which is 3.5–4.5:1 depending
 * on the surface — below the 4.5:1 WCAG AA asks for body-size text.
 */

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
type Hsl = [number, number, number];

function token(name: string): Hsl {
  const m = css.match(new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`));
  if (!m) throw new Error(`token --${name} not found in globals.css`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function rgb([h, s, l]: Hsl): [number, number, number] {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

function luminance(c: Hsl): number {
  const [r, g, b] = rgb(c).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Hsl, b: Hsl): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const SURFACES = ['background', 'surface', 'surface-soft', 'muted', 'secondary', 'canvas', 'tint-teal', 'tint-gold'];

describe('secondary text colour', () => {
  for (const surface of SURFACES) {
    it(`is at least 4.5:1 on --${surface}`, () => {
      expect(contrast(token('muted-foreground'), token(surface))).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('gold-brown callout text is at least 4.5:1 on the surfaces it sits on', () => {
    for (const surface of ['tint-gold', 'background', 'surface', 'surface-soft']) {
      expect(contrast(token('accent-foreground'), token(surface))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('stays visibly lighter than body text', () => {
    expect(luminance(token('muted-foreground'))).toBeGreaterThan(luminance(token('foreground')) * 2);
  });
});
