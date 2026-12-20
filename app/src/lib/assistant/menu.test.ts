import { describe, expect, it } from 'vitest';
import { changeFor, changeMenu, followUp, mainMenu, menuChoice } from './menu';
import { R, menuLines, setReplyRandom } from './replies';

describe('menus', () => {
  it('maps numbers to main menu actions', () => {
    const m = mainMenu();
    expect(menuChoice(m, { option: 1, yes: false })).toBe('book');
    expect(menuChoice(m, { option: 7, yes: false })).toBe('handover');
    expect(menuChoice(m, { option: 8, yes: false })).toBeUndefined();
    expect(menuChoice(m, { yes: true })).toBeUndefined();
  });

  it('"yes" answers a follow-up question', () => {
    expect(menuChoice(followUp([], 'book'), { yes: true })).toBe('book');
    expect(menuChoice(followUp(['reschedule', 'cancel']), { option: 2, yes: false })).toBe('cancel');
  });

  it('the change menu fits the booking', () => {
    expect(changeMenu({ reschedule: false, doctorChoice: true, branchCount: 2 }).items).toEqual(['change_time', 'change_doctor', 'change_branch', 'change_department']);
    expect(changeMenu({ reschedule: false, doctorChoice: false, branchCount: 1 }).items).toEqual(['change_time', 'change_department']);
    // Moving an existing booking keeps its service and branch.
    expect(changeMenu({ reschedule: true, doctorChoice: true, branchCount: 2 }).items).toEqual(['change_time', 'change_doctor', 'keep']);
    // After "no other doctor", don't offer the doctor again.
    expect(changeMenu({ reschedule: false, doctorChoice: true, branchCount: 2, exclude: 'doctor' }).items).not.toContain('change_doctor');
    expect(changeFor('change_doctor')).toBe('doctor');
    expect(changeFor('book')).toBeUndefined();
  });

  it('renders numbered menus in both languages, with 0 for the main menu', () => {
    expect(menuLines('ar', ['change_time', 'change_doctor'])).toBe('1️⃣ يوم أو وقت ثاني\n2️⃣ دكتور ثاني\n0️⃣ القائمة الرئيسية');
    expect(menuLines('en', ['book'], false)).toBe('1️⃣ Book an appointment');
    setReplyRandom(() => 0);
    const main = R.mainMenu('ar', R.greeting('ar', 'فهد'));
    expect(main).toContain('هلا والله فهد');
    expect(main).toContain('7️⃣ أكلم أحد من الموظفين');
    setReplyRandom(() => 0.999);
    expect(R.greeting('en')).toContain('Hey');
    setReplyRandom(Math.random);
  });
});
