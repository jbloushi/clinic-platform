import type { Change } from './parser';

/**
 * Numbered menus the assistant puts on screen. A menu is a list of actions; the
 * patient answers with the number (or just writes what they want — free text
 * always works too). The wording of each item lives in replies.ts.
 *
 * Kinds:
 * - main:      the home menu (book, my appointments, change, cancel, pay, info, staff).
 * - change:    mid-booking "what would you like to change?" — the booking draft is kept.
 * - follow_up: a short follow-up after an answer ("Shall I book one for you?"), where
 *              "yes" means `yes` and the numbered items are optional.
 */

export type MenuAction =
  | 'book'
  | 'list'
  | 'reschedule'
  | 'cancel'
  | 'pay'
  | 'info'
  | 'handover'
  | 'main'
  | 'change_time'
  | 'change_doctor'
  | 'change_branch'
  | 'change_department'
  | 'keep';

export type MenuKind = 'main' | 'change' | 'follow_up';

export type MenuState = { kind: MenuKind; items: MenuAction[]; yes?: MenuAction };

export const MAIN_MENU_ITEMS: MenuAction[] = ['book', 'list', 'reschedule', 'cancel', 'pay', 'info', 'handover'];

export const mainMenu = (): MenuState => ({ kind: 'main', items: [...MAIN_MENU_ITEMS] });

export const followUp = (items: MenuAction[], yes?: MenuAction): MenuState => ({ kind: 'follow_up', items, yes });

/**
 * "What would you like to change?" for a booking in progress. Moving an existing booking keeps its
 * service, so only the time and the doctor can change there (plus "keep it as it is").
 */
export function changeMenu(opts: { reschedule: boolean; doctorChoice: boolean; branchCount: number; exclude?: Change }): MenuState {
  const items: MenuAction[] = ['change_time'];
  if (opts.doctorChoice) items.push('change_doctor');
  if (!opts.reschedule) {
    if (opts.branchCount > 1) items.push('change_branch');
    items.push('change_department');
  } else {
    items.push('keep');
  }
  const excluded = opts.exclude ? (`change_${opts.exclude}` as MenuAction) : undefined;
  return { kind: 'change', items: items.filter((i) => i !== excluded) };
}

/** Which action did the patient pick? A number from the list, or "yes" when the menu has a yes-action. */
export function menuChoice(menu: MenuState, p: { option?: number; yes: boolean }): MenuAction | undefined {
  if (p.option !== undefined && p.option >= 1 && p.option <= menu.items.length) return menu.items[p.option - 1];
  if (p.yes && menu.yes) return menu.yes;
  return undefined;
}

/** The change a menu action stands for, if any. */
export function changeFor(action: MenuAction): Change | undefined {
  return action.startsWith('change_') ? (action.slice('change_'.length) as Change) : undefined;
}
