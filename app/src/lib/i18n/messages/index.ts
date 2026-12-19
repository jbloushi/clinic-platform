import { common } from './common';
import { book } from './book';
import { flow } from './flow';
import { account } from './account';
import { browse } from './browse';
import { components } from './components';
import { home } from './home';
import { shell } from './shell';
import type { Message } from '../define';

/**
 * Every patient-site message. Split by area so each file stays readable; the
 * merged table is what `translate` reads. (Keys are namespaced `area.name`, and
 * a unit test fails on a duplicate key or an Arabic text missing a placeholder
 * the English has.)
 */
const parts = [common, shell, home, components, book, flow, account, browse] as const;

export const allMessages: Record<string, Message> = Object.assign({}, ...parts);
export const messageParts = parts;

type Merged<T extends readonly Record<string, Message>[]> = T extends readonly [infer H, ...infer R]
  ? H & (R extends readonly Record<string, Message>[] ? Merged<R> : unknown)
  : unknown;
export type MessageKey = keyof Merged<typeof parts> & string;
