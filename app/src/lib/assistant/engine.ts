import type { BookingHold } from '@prisma/client';
import { prisma } from '@/lib/db';
import { addDays, clinicHour, clinicTimeOfDay, clinicTodayKey, type DayKey } from '@/lib/clinic-time';
import { listPractitionerOfferings } from '@/lib/data/offering-repo';
import { createAutoAssignedBookingHold, createPractitionerSelectedBookingHold, releaseBookingHold, type CreateHoldResult } from '@/lib/data/booking-hold-engine';
import { rescheduleBookingHold } from '@/lib/data/reschedule';
import { cancellationTerms, countReschedules, policyForHold, resolvePolicy, rescheduleTerms } from '@/lib/booking/policy';
import { confirmWithoutOnlinePayment, performCancellation } from '@/lib/booking/actions';
import { requestPaymentOnWhatsApp } from '@/lib/payments/checkout';
import { requestApproval } from '@/lib/booking/approval';
import { handOverToHumans } from '@/lib/messaging/handover';
import { sendPatientMessage } from '@/lib/messaging';
import { isLlmConfigured } from '@/lib/llm';
import { env } from '@/lib/env';
import { loadAssistantCatalog, findIdentity, type AssistantCatalog } from './catalog';
import { hasBookingSignal, leftoverWords, parseMessage, parseName, type Change, type Expecting, type Parsed } from './parser';
import { llmParse, mergeParsed } from './llm-parser';
import { R, doctorLabel, slotLabel, type Lang } from './replies';
import { changeFor, changeMenu, followUp, mainMenu, menuChoice, type MenuAction, type MenuState } from './menu';
import { DEFAULT_WINDOW_DAYS, WIDE_WINDOW_DAYS, findSlotOptions, pageOptions, type SlotOption } from './search';
import { expectingFor, loadSession, saveSession, type Draft, type Loaded, type OfferedOption, type Stage } from './session';
import { detectLanguage, hasPhrase, normalize } from './text';

/**
 * The WhatsApp booking assistant.
 *
 * Division of labour: the parser (rules, plus the language model as a second
 * opinion) only *reads* what the patient wrote. Everything that matters —
 * which slots exist, what the booking policy allows, creating the hold,
 * charging, cancelling — is done here by the same functions the website uses,
 * and nothing is booked until the patient answers "yes" to a summary. The
 * replies are fixed text from replies.ts, never model output.
 */

export type Say = (text: string) => Promise<void>;

export type IncomingInput = {
  /** `cw:<conversation id>` for Chatwoot, `sim:<mobile>` for the ops simulator. */
  key: string;
  mobile: string;
  text: string;
  say: Say;
  chatwootConversationId?: number;
  /** Chatwoot message id, used to ignore retried webhooks. */
  messageId?: number;
  contactName?: string;
};

const BOOKING_STAGES: Stage[] = ['ask_branch', 'ask_department', 'ask_doctor', 'ask_when', 'offered', 'confirm', 'ask_name'];

type Ctx = {
  input: IncomingInput;
  loaded: Loaded;
  cat: AssistantCatalog;
  parsed: Parsed;
  lang: Lang;
  today: DayKey;
  say: Say;
  handedOver: boolean;
  unknownStreak: number;
};

/** One message at a time per conversation, in arrival order. */
const queues = new Map<string, Promise<unknown>>();

export function handleIncoming(input: IncomingInput): Promise<void> {
  const previous = queues.get(input.key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => processMessage(input));
  queues.set(input.key, next);
  void next.finally(() => {
    if (queues.get(input.key) === next) queues.delete(input.key);
  });
  return next;
}

async function processMessage(input: IncomingInput): Promise<void> {
  const loaded = await loadSession(input.key, { mobile: input.mobile, chatwootConversationId: input.chatwootConversationId, language: 'ar' });
  const { row } = loaded;
  if (input.messageId && row.lastMessageId && input.messageId <= row.lastMessageId) return; // retried webhook

  const today = clinicTodayKey();
  const cat = await loadAssistantCatalog();
  const sessionLang = (row.language === 'en' ? 'en' : 'ar') as Lang;
  const expecting = expectingFor(loaded.stage);
  const optionCount = loaded.state.options?.length ?? loaded.state.choices?.length ?? loaded.state.menu?.items.length ?? loaded.state.manage?.holds.length;

  let parsed = parseMessage(input.text, { today, catalog: cat.catalog, expecting, optionCount, fallbackLanguage: sessionLang });
  if (needsModel(parsed, input.text, expecting)) {
    const recent = loaded.history.slice(-4).map((t) => `${t.role === 'patient' ? 'Patient' : 'Assistant'}: ${t.text.slice(0, 200)}`);
    parsed = mergeParsed(parsed, await llmParse(input.text, { catalog: cat.catalog, today, expecting, recent }));
  }

  // Short answers ("2", "yes", "نعم") don't change the conversation's language.
  const shortAnswer = (parsed.yes || parsed.no || parsed.option !== undefined) && loaded.history.length > 0;
  const lang: Lang = shortAnswer ? sessionLang : detectLanguage(input.text, sessionLang);

  loaded.history.push({ role: 'patient', text: input.text, at: new Date().toISOString() });
  const ctx: Ctx = {
    input,
    loaded,
    cat,
    parsed,
    lang,
    today,
    handedOver: row.handedOver,
    unknownStreak: row.unknownStreak,
    say: async (text) => {
      loaded.history.push({ role: 'assistant', text, at: new Date().toISOString() });
      await input.say(text);
    },
  };

  // A person has this conversation: stay quiet unless the patient asks for the assistant back.
  if (ctx.handedOver) {
    const wantsBot = /^(?:مساعد|بوت|assistant|bot)$/.test(normalize(input.text));
    if (!wantsBot && parsed.intent !== 'restart' && parsed.intent !== 'menu') {
      await saveSession(loaded, { language: lang, lastMessageId: input.messageId ?? row.lastMessageId });
      return;
    }
    ctx.handedOver = false;
    resetFlow(ctx);
  }

  try {
    await dispatch(ctx);
  } catch (error) {
    console.error('[assistant] failed on message:', error);
    await ctx.say(R.technicalProblem(lang)).catch(() => undefined);
    await handover(ctx, 'technical problem').catch(() => undefined);
  }

  await saveSession(loaded, {
    language: lang,
    handedOver: ctx.handedOver,
    handedOverAt: ctx.handedOver && !row.handedOver ? new Date() : row.handedOverAt,
    lastMessageId: input.messageId ?? row.lastMessageId,
    unknownStreak: ctx.unknownStreak,
  });
}

function needsModel(p: Parsed, text: string, expecting?: Expecting): boolean {
  if (!isLlmConfigured() || text.trim().length < 4 || expecting === 'name') return false;
  if (p.yes || p.no || p.option !== undefined) return false;
  if (p.intent === 'unknown') return true;
  if (p.intent === 'book' && !hasBookingSignal(p) && leftoverWords(text) >= 2) return true;
  if (expecting === 'datetime' && !p.dateFrom && !p.timeOfDay && !p.time && !p.anyDate) return true;
  if (expecting === 'department' && !p.department && !p.doctor) return true;
  return false;
}

/* -------------------------------------------------------------------------- */
/* Dispatch                                                                   */
/* -------------------------------------------------------------------------- */

const st = (c: Ctx) => c.loaded.state;
const setStage = (c: Ctx, stage: Stage) => {
  c.loaded.stage = stage;
};

function resetFlow(c: Ctx) {
  c.loaded.state = { draft: { page: 0 }, lastHoldId: c.loaded.state.lastHoldId };
  setStage(c, 'idle');
}

/** Is a booking being put together right now (so "no" / "another doctor" are about it)? */
function inBooking(c: Ctx): boolean {
  const stage = c.loaded.stage;
  return BOOKING_STAGES.includes(stage) || (stage === 'menu' && st(c).menu?.kind === 'change');
}

async function dispatch(c: Ctx): Promise<void> {
  const { parsed: p } = c;
  const stage = c.loaded.stage;

  // Things that override whatever we were doing.
  if (p.intent === 'emergency') {
    await c.say(R.emergency(c.lang));
    return handover(c, 'emergency / urgent symptoms mentioned');
  }
  if (p.intent === 'handover') return handover(c, 'patient asked for a person');
  if (p.intent === 'medical') {
    await c.say(R.medical(c.lang));
    return handover(c, 'medical question — no advice given');
  }
  if (p.intent === 'restart' || p.intent === 'menu') {
    resetFlow(c);
    c.unknownStreak = 0;
    return showMainMenu(c, p.intent === 'restart' ? R.restart(c.lang) : R.menuIntro(c.lang));
  }
  if (p.intent === 'cancel' && (inBooking(c) || stage === 'pick_booking' || stage === 'confirm_cancel')) {
    resetFlow(c);
    return c.say(R.aborted(c.lang));
  }
  // Changing their mind mid-booking ("دكتور ثاني", "another day", "فرع ثاني"): swap that part, keep the rest.
  // "غيره" / "other times" on a list of times is just the next page.
  if (inBooking(c) && stage !== 'ask_name' && (p.change || p.anyDoctor) && !(stage === 'offered' && p.intent === 'more')) {
    return applyChange(c, p.change ?? 'doctor');
  }

  // The stage we're in decides how a short reply is read.
  switch (stage) {
    case 'menu':
      return onMenu(c);
    case 'ask_doctor':
      return onAskDoctor(c);
    case 'ask_branch':
    case 'ask_department':
    case 'ask_when':
      return collectBooking(c);
    case 'offered':
      return onOffered(c);
    case 'confirm':
      return onConfirm(c);
    case 'ask_name':
      return onName(c);
    case 'pick_booking':
      return onPickBooking(c);
    case 'confirm_cancel':
      return onConfirmCancel(c);
  }
  return dispatchIdle(c);
}

/** Nothing on screen to answer: read the intent. */
async function dispatchIdle(c: Ctx): Promise<void> {
  const { parsed: p } = c;
  switch (p.intent) {
    case 'book':
      return startBooking(c);
    case 'cancel':
      return startManage(c, 'cancel');
    case 'reschedule':
      return startManage(c, 'reschedule');
    case 'list':
      return listBookings(c);
    case 'pay':
      return resendPaymentLink(c);
    case 'info':
      return answerInfo(c);
    case 'thanks':
      return showMenu(c, followUp([], 'main'), R.thanks(c.lang));
    case 'greeting': {
      const identity = await findIdentity(c.input.mobile);
      return showMainMenu(c, R.greeting(c.lang, identity?.firstName));
    }
  }
  // No clear intent, but details a booking needs ("باجر الصبح عند دكتور عمر").
  if (hasBookingSignal(p)) return startBooking(c);
  // A bare number with no list on screen: show the menu it was probably meant for.
  if (p.option !== undefined) return showMainMenu(c, R.menuIntro(c.lang));
  return didNotUnderstand(c);
}

/* -------------------------------------------------------------------------- */
/* Menus                                                                      */
/* -------------------------------------------------------------------------- */

async function showMenu(c: Ctx, menu: MenuState, text: string): Promise<void> {
  st(c).menu = menu;
  setStage(c, 'menu');
  return c.say(text);
}

function showMainMenu(c: Ctx, intro: string): Promise<void> {
  return showMenu(c, mainMenu(), R.mainMenu(c.lang, intro));
}

/** Mid-booking "what would you like to change?", keeping the draft. */
async function showChangeMenu(c: Ctx, exclude?: Change, before?: string): Promise<void> {
  const s = st(c);
  const menu = changeMenu({
    reschedule: Boolean(s.rescheduleHoldId),
    // Only offer "another doctor" when there is one to choose.
    doctorChoice: (await choosableDoctors(c)).length > 1,
    branchCount: c.cat.branches.length,
    exclude,
  });
  s.selected = undefined;
  return showMenu(c, menu, `${before ? `${before}\n\n` : ''}${R.whatToChange(c.lang, menu.items)}`);
}

async function onMenu(c: Ctx): Promise<void> {
  const s = st(c);
  const p = c.parsed;
  const menu = s.menu;
  const action = menu ? menuChoice(menu, p) : undefined;
  if (action) return runMenuAction(c, action);

  if (menu?.kind === 'change') {
    if (p.no) {
      resetFlow(c);
      return c.say(R.aborted(c.lang));
    }
    // "الخميس العصر" / "دكتور نور" typed instead of a number: carry on with the booking.
    if (mergeDraft(c)) {
      s.menu = undefined;
      c.unknownStreak = 0;
      return advanceBooking(c);
    }
  } else if (p.no) {
    s.menu = undefined;
    setStage(c, 'idle');
    return c.say(R.bye(c.lang));
  }

  // A number that isn't on the menu.
  if (p.option !== undefined && menu && menu.items.length > 0) return c.say(R.askRepeatChoice(c.lang));

  // Mid-booking and still nothing usable: ask again, then a person.
  if (menu?.kind === 'change' && (p.intent === 'unknown' || p.intent === 'book' || p.intent === 'more')) {
    c.unknownStreak += 1;
    if (c.unknownStreak >= 2) {
      await c.say(R.didNotUnderstand(c.lang, 2));
      return handover(c, 'could not tell what to change in the booking');
    }
    return c.say(R.askRepeatChoice(c.lang));
  }

  // Anything else: read it as a fresh message (the menu was only a suggestion).
  s.menu = undefined;
  setStage(c, 'idle');
  return dispatchIdle(c);
}

async function runMenuAction(c: Ctx, action: MenuAction): Promise<void> {
  const s = st(c);
  s.menu = undefined;
  c.unknownStreak = 0;
  const change = changeFor(action);
  if (change) return applyChange(c, change);
  setStage(c, 'idle');
  switch (action) {
    case 'book':
      return startBooking(c);
    case 'list':
      return listBookings(c);
    case 'reschedule':
      return startManage(c, 'reschedule');
    case 'cancel':
      return startManage(c, 'cancel');
    case 'pay':
      return resendPaymentLink(c);
    case 'info':
      return answerInfo(c, true);
    case 'handover':
      return handover(c, 'patient chose "talk to our team" from the menu');
    case 'keep':
      resetFlow(c);
      return c.say(R.cancelKept(c.lang));
    case 'main':
      resetFlow(c);
      return showMainMenu(c, R.menuIntro(c.lang));
  }
}

const PRICE_WORDS = ['سعر', 'اسعار', 'كم', 'تكلفه', 'رسوم', 'تكلف', 'price', 'prices', 'cost', 'how much', 'fee', 'fees'];

/** Prices when asked, otherwise where the branches are (both from the menu); then offer to book. */
async function answerInfo(c: Ctx, all = false): Promise<void> {
  const parts: string[] = [];
  const askedPrice = hasPhrase(normalize(c.input.text), PRICE_WORDS);
  if (all || askedPrice) {
    const offerings = await listPractitionerOfferings({ activeOnly: true, publishedOnly: true });
    const seen = new Map<string, { name: string; nameAr: string; priceMinor: number; minutes: number }>();
    for (const o of offerings) {
      if (!seen.has(o.serviceId)) seen.set(o.serviceId, { name: o.service.name, nameAr: o.service.nameAr ?? o.service.name, priceMinor: o.service.priceMinor, minutes: o.service.durationMinutes });
    }
    if (seen.size > 0) parts.push(R.prices(c.lang, [...seen.values()]));
  }
  if (all || parts.length === 0) parts.push(R.info(c.lang, c.cat.branches));
  parts.push(R.offerToBook(c.lang));
  return showMenu(c, followUp([], 'book'), parts.join('\n\n'));
}

async function didNotUnderstand(c: Ctx): Promise<void> {
  c.unknownStreak += 1;
  if (c.unknownStreak >= 2) {
    await c.say(R.didNotUnderstand(c.lang, c.unknownStreak));
    return handover(c, 'assistant could not understand the request twice');
  }
  return showMainMenu(c, R.didNotUnderstand(c.lang, c.unknownStreak));
}

async function handover(c: Ctx, reason: string): Promise<void> {
  const draft = st(c).draft;
  const department = c.cat.departments.find((d) => d.slug === draft.departmentSlug);
  const lastLines = c.loaded.history.filter((t) => t.role === 'patient').slice(-3).map((t) => `• ${t.text.slice(0, 160)}`);
  await handOverToHumans({
    conversationId: c.input.chatwootConversationId,
    mobile: c.input.mobile,
    departmentId: department?.id,
    language: c.lang,
    summary: `Reason: ${reason}.\nPatient wrote:\n${lastLines.join('\n')}`,
    say: c.say,
  });
  resetFlow(c);
  c.handedOver = true;
}

/* -------------------------------------------------------------------------- */
/* Booking                                                                    */
/* -------------------------------------------------------------------------- */

function mergeDraft(c: Ctx): boolean {
  const d = st(c).draft;
  const before = JSON.stringify(d);
  const p = c.parsed;
  if (p.branch) d.branchSlug = p.branch;
  if (p.department) {
    d.departmentSlug = p.department;
    d.serviceId = undefined;
  }
  if (p.doctor && p.doctor !== d.doctorUuid) {
    d.doctorUuid = p.doctor;
    // A new booking follows the doctor into their department; a reschedule keeps its service.
    if (!st(c).rescheduleHoldId && !p.department) {
      d.departmentSlug = undefined;
      d.serviceId = undefined;
    }
  }
  if (p.dateFrom) {
    d.dateFrom = p.dateFrom;
    d.dateTo = p.dateTo ?? p.dateFrom;
    d.anyDate = p.anyDate;
    d.page = 0;
  }
  if (p.timeOfDay) {
    d.timeOfDay = p.timeOfDay;
    d.page = 0;
  }
  if (p.time) d.time = p.time;
  // "الصبح" with no day: look this week.
  if (!d.dateFrom && (d.timeOfDay || d.time)) {
    d.dateFrom = c.today;
    d.dateTo = addDays(c.today, DEFAULT_WINDOW_DAYS);
  }
  return JSON.stringify(d) !== before;
}

async function startBooking(c: Ctx): Promise<void> {
  st(c).draft = { page: 0 };
  st(c).options = undefined;
  st(c).selected = undefined;
  mergeDraft(c);
  return advanceBooking(c);
}

/** Answer to "which branch / department / when?" — apply the choice, then carry on. */
async function collectBooking(c: Ctx): Promise<void> {
  const s = st(c);
  const { parsed: p } = c;
  const stage = c.loaded.stage;
  if (p.no && p.option === undefined && !hasBookingSignal(p)) {
    if (s.draft.branchSlug || s.rescheduleHoldId) return showChangeMenu(c);
    resetFlow(c);
    return c.say(R.aborted(c.lang));
  }
  if (p.option !== undefined && s.choices) {
    const pick = s.choices[p.option - 1];
    if (pick && stage === 'ask_branch') s.draft.branchSlug = pick;
    else if (pick && stage === 'ask_department') {
      s.draft.departmentSlug = pick;
      s.draft.serviceId = undefined;
    } else return c.say(R.askRepeatChoice(c.lang));
  }
  const changed = mergeDraft(c) || (p.option !== undefined && Boolean(s.choices?.[p.option - 1]));
  if (!changed) {
    c.unknownStreak += 1;
    if (c.unknownStreak >= 2) {
      await c.say(R.didNotUnderstand(c.lang, 2));
      return handover(c, 'could not get booking details after repeated questions');
    }
  } else {
    c.unknownStreak = 0;
  }
  return advanceBooking(c);
}

async function advanceBooking(c: Ctx): Promise<void> {
  const s = st(c);
  const d = s.draft;
  const { cat, lang } = c;

  // Branch.
  let branch = cat.branches.find((b) => b.slug === d.branchSlug);
  if (!branch && cat.branches.length === 1) {
    branch = cat.branches[0];
    d.branchSlug = branch.slug;
  }
  if (!branch) {
    s.choices = cat.branches.map((b) => b.slug);
    setStage(c, 'ask_branch');
    return c.say(R.askBranch(lang, cat.branches));
  }

  // What: a doctor, a department or a service.
  const atBranch = await listPractitionerOfferings({ branchId: branch.id, activeOnly: true, publishedOnly: true });
  const bookable = atBranch.filter((o) => o.allowAutoAssignment || o.allowPatientChoice);
  if (!d.doctorUuid && !d.departmentSlug && !d.serviceId) {
    const deptIds = new Set(bookable.map((o) => o.departmentId));
    const departments = cat.departments.filter((dep) => deptIds.has(dep.id));
    if (departments.length === 0) {
      setStage(c, 'idle');
      return c.say(R.noOfferings(lang));
    }
    s.choices = departments.map((dep) => dep.slug);
    setStage(c, 'ask_department');
    return c.say(R.askDepartment(lang, departments));
  }

  let departmentId: string | undefined;
  if (d.doctorUuid) {
    const doctorOfferings = bookable.filter((o) => o.specialistId === d.doctorUuid && o.allowPatientChoice);
    if (doctorOfferings.length === 0) {
      const doctor = cat.doctors.find((x) => x.id === d.doctorUuid);
      d.doctorUuid = undefined;
      const deptIds = new Set(bookable.map((o) => o.departmentId));
      const departments = cat.departments.filter((dep) => deptIds.has(dep.id));
      s.choices = departments.map((dep) => dep.slug);
      setStage(c, 'ask_department');
      await c.say(R.doctorUnavailableAtBranch(lang, doctor ? doctorLabel(doctor, lang) : '', lang === 'ar' ? branch.nameAr : branch.nameEn));
      return c.say(R.askDepartment(lang, departments));
    }
    departmentId = doctorOfferings[0].departmentId;
    d.departmentSlug ??= cat.departments.find((dep) => dep.id === departmentId)?.slug;
  } else if (d.departmentSlug) {
    departmentId = cat.departments.find((dep) => dep.slug === d.departmentSlug)?.id;
    if (departmentId && !bookable.some((o) => o.departmentId === departmentId)) {
      // Keep the branch and day; let them pick another department or branch.
      d.departmentSlug = undefined;
      d.serviceId = undefined;
      return showChangeMenu(c, 'time', R.noOfferings(lang));
    }
  }

  // When.
  if (!d.dateFrom && !d.anyDate) {
    setStage(c, 'ask_when');
    return c.say(R.askWhen(lang));
  }
  return searchAndOffer(c, branch.id, departmentId);
}

async function searchAndOffer(c: Ctx, branchId: string, departmentId?: string): Promise<void> {
  const s = st(c);
  const d = s.draft;
  const { lang } = c;
  const from = d.dateFrom ?? c.today;
  const to = d.dateTo ?? addDays(from, DEFAULT_WINDOW_DAYS);
  const base = { branchId, departmentId, serviceId: d.serviceId, doctorUuid: d.doctorUuid };

  // As asked, then a wider window, then any time of day — telling the patient when we relaxed it.
  let relaxed: 'none' | 'wider' | 'anytime' = 'none';
  let found = await findSlotOptions({ ...base, from, to, timeOfDay: d.timeOfDay, time: d.time });
  if (found.options.length === 0) {
    found = await findSlotOptions({ ...base, from, to: addDays(from, WIDE_WINDOW_DAYS), timeOfDay: d.timeOfDay, time: d.time });
    relaxed = 'wider';
  }
  if (found.options.length === 0 && (d.timeOfDay || d.time)) {
    found = await findSlotOptions({ ...base, from, to: addDays(from, WIDE_WINDOW_DAYS) });
    relaxed = 'anytime';
  }
  if (found.options.length === 0) {
    s.options = undefined;
    setStage(c, 'ask_when');
    d.dateFrom = undefined;
    d.dateTo = undefined;
    return c.say(R.noSlots(lang, true));
  }
  if (found.serviceId) d.serviceId = found.serviceId;

  let { items, more } = pageOptions(found.options, d.page);
  let allShown = false;
  if (items.length === 0 && d.page > 0) {
    d.page = 0;
    ({ items, more } = pageOptions(found.options, 0));
    allShown = true;
  }
  const branch = c.cat.branches.find((b) => b.id === branchId)!;
  s.options = items.map(toOffered);
  s.selected = undefined;
  setStage(c, 'offered');

  const first = items[0];
  if (allShown) await c.say(R.noMore(lang));
  else if (relaxed === 'wider') await c.say(R.relaxedNote(lang, 'wider'));
  else if (relaxed === 'anytime') await c.say(R.relaxedNote(lang, 'anytime'));
  const header = R.optionsHeader(lang, lang === 'ar' ? first.serviceNameAr ?? first.serviceName : first.serviceName, lang === 'ar' ? branch.nameAr : branch.nameEn, first.priceMinor, first.durationMinutes);
  const lines = items.map((o) => `${o.nameVisible ? `${doctorLabel(o.doctor, lang)} — ` : ''}${slotLabel(o.start, lang, c.today)}`);
  const doctorChoice = items.some((o) => o.nameVisible) && (await choosableDoctors(c)).length > 1;
  return c.say(R.options(lang, header, lines, more, doctorChoice));
}

/* -------------------------------------------------------------------------- */
/* Changing one part of a booking in progress                                 */
/* -------------------------------------------------------------------------- */

/** The doctor the patient is looking at now: the chosen one, or the only one on the list of times. */
function currentDoctor(c: Ctx): string | undefined {
  const s = st(c);
  if (s.draft.doctorUuid) return s.draft.doctorUuid;
  if (s.selected?.nameVisible) return s.selected.doctorUuid;
  const shown = new Set((s.options ?? []).filter((o) => o.nameVisible).map((o) => o.doctorUuid));
  return shown.size === 1 ? [...shown][0] : undefined;
}

/** "دكتور ثاني" / "يوم ثاني" / "فرع ثاني" / "قسم ثاني": change that part, keep everything else, carry on. */
async function applyChange(c: Ctx, change: Change): Promise<void> {
  const s = st(c);
  const d = s.draft;
  const p = c.parsed;
  const previousDoctor = currentDoctor(c);
  s.menu = undefined;
  s.selected = undefined;
  s.options = undefined;
  d.page = 0;
  c.unknownStreak = 0;

  const reschedule = Boolean(s.rescheduleHoldId);
  if (reschedule && (change === 'branch' || change === 'department')) {
    return showChangeMenu(c, undefined, R.rescheduleSameService(c.lang));
  }

  switch (change) {
    case 'doctor':
      if (p.doctor) {
        mergeDraft(c);
        return advanceBooking(c);
      }
      if (p.anyDoctor) {
        d.doctorUuid = undefined;
        mergeDraft(c);
        return advanceBooking(c);
      }
      return offerDoctorMenu(c, previousDoctor);
    case 'time':
      d.dateFrom = d.dateTo = undefined;
      d.anyDate = undefined;
      d.timeOfDay = undefined;
      d.time = undefined;
      mergeDraft(c);
      if (!d.dateFrom && !d.anyDate) {
        setStage(c, 'ask_when');
        return c.say(R.anotherTime(c.lang));
      }
      return advanceBooking(c);
    case 'branch':
      if (c.cat.branches.length <= 1) return showChangeMenu(c, 'branch', R.onlyOneBranch(c.lang));
    {
      const previousBranch = d.branchSlug;
      d.branchSlug = undefined;
      mergeDraft(c); // "فرع الجهراء" names the new one
      if (d.branchSlug && d.branchSlug !== previousBranch) return advanceBooking(c);
      // Offer the other branches (the doctor stays if they work there; advanceBooking checks).
      const others = c.cat.branches.filter((b) => b.slug !== previousBranch);
      if (others.length === 1) {
        d.branchSlug = others[0].slug;
        return advanceBooking(c);
      }
      d.branchSlug = undefined;
      s.choices = others.map((b) => b.slug);
      setStage(c, 'ask_branch');
      return c.say(R.askBranch(c.lang, others));
    }
    case 'department':
      d.departmentSlug = undefined;
      d.doctorUuid = undefined;
      d.serviceId = undefined;
      mergeDraft(c);
      return advanceBooking(c);
  }
}

/** Doctors a patient may pick for the draft's department at its branch ([] when not known yet). */
async function choosableDoctors(c: Ctx): Promise<string[]> {
  const d = st(c).draft;
  const branch = c.cat.branches.find((b) => b.slug === d.branchSlug);
  const departmentId = c.cat.departments.find((dep) => dep.slug === d.departmentSlug)?.id;
  if (!branch || !departmentId) return [];
  const offerings = await listPractitionerOfferings({ branchId: branch.id, activeOnly: true, publishedOnly: true });
  const ids = offerings
    .filter((o) => o.departmentId === departmentId && o.allowPatientChoice && (!d.serviceId || o.serviceId === d.serviceId))
    .map((o) => o.specialistId)
    .filter((id): id is string => Boolean(id) && c.cat.doctors.some((x) => x.id === id));
  return [...new Set(ids)];
}

/** The doctors the patient may choose in this department at this branch, other than the one they turned down. */
async function offerDoctorMenu(c: Ctx, previousDoctor?: string): Promise<void> {
  const s = st(c);
  const d = s.draft;
  const branch = c.cat.branches.find((b) => b.slug === d.branchSlug);
  const department = c.cat.departments.find((dep) => dep.slug === d.departmentSlug);
  if (!branch || !department) {
    // Not far enough along to know the department: ask for it (doctor names are accepted there too).
    d.doctorUuid = undefined;
    return advanceBooking(c);
  }
  const all = await choosableDoctors(c);
  const branchName = c.lang === 'ar' ? branch.nameAr : branch.nameEn;
  const others = all.filter((id) => id !== previousDoctor);
  if (all.length <= 1 || others.length === 0) {
    const only = all[0] ?? previousDoctor;
    const doc = only ? c.cat.doctors.find((x) => x.id === only) : undefined;
    return showChangeMenu(c, 'doctor', R.noOtherDoctor(c.lang, doc ? doctorLabel(doc, c.lang) : undefined, branchName));
  }
  const doctors = others.map((id) => c.cat.doctors.find((x) => x.id === id)!);
  s.choices = [...doctors.map((x) => x.id), 'any'];
  setStage(c, 'ask_doctor');
  return c.say(R.askDoctor(c.lang, c.lang === 'ar' ? department.nameAr : department.nameEn, branchName, doctors.map((x) => doctorLabel(x, c.lang))));
}

async function onAskDoctor(c: Ctx): Promise<void> {
  const s = st(c);
  const p = c.parsed;
  const d = s.draft;
  const pick = p.option !== undefined ? s.choices?.[p.option - 1] : undefined;
  if (pick) {
    d.doctorUuid = pick === 'any' ? undefined : pick;
    d.page = 0;
    c.unknownStreak = 0;
    mergeDraft(c); // "2 باجر" keeps the day too
    if (pick !== 'any') d.doctorUuid = pick;
    return advanceBooking(c);
  }
  if (p.no) return showChangeMenu(c, 'doctor');
  if (p.doctor || mergeDraft(c)) {
    if (p.doctor) d.doctorUuid = p.doctor;
    c.unknownStreak = 0;
    return advanceBooking(c);
  }
  return c.say(R.askRepeatChoice(c.lang));
}

function toOffered(o: SlotOption): OfferedOption {
  const { doctor, ...rest } = o;
  return { ...rest, doctorName: doctorLabel(doctor, 'en'), doctorNameAr: doctorLabel(doctor, 'ar') };
}

async function onOffered(c: Ctx): Promise<void> {
  const s = st(c);
  const p = c.parsed;
  const options = s.options ?? [];
  const branch = c.cat.branches.find((b) => b.slug === s.draft.branchSlug);

  let pick: OfferedOption | undefined;
  if (p.option !== undefined && p.option >= 1 && p.option <= options.length) pick = options[p.option - 1];
  // "11" or "3" with five options on screen: read it as an hour.
  else if (p.option !== undefined && p.option > options.length && p.option <= 12) {
    pick = options.find((o) => [p.option!, (p.option! % 12) + 12].includes(clinicHour(o.start)));
  }
  if (!pick && p.time) pick = options.find((o) => clinicTimeOfDay(o.start) === p.time);
  if (pick) return selectOption(c, pick);

  if (p.intent === 'more') {
    s.draft.page += 1;
    return advanceBooking(c);
  }
  if (p.no) return showChangeMenu(c);
  const changed = mergeDraft(c);
  if (changed && branch) {
    s.draft.page = 0;
    return advanceBooking(c);
  }
  return c.say(R.askRepeatChoice(c.lang));
}


async function selectOption(c: Ctx, option: OfferedOption): Promise<void> {
  const s = st(c);
  const branch = c.cat.branches.find((b) => b.slug === s.draft.branchSlug)!;
  s.selected = option;
  setStage(c, 'confirm');
  const policy = await resolvePolicy({ branchId: branch.id, serviceId: option.serviceId, departmentId: option.departmentId });
  const reschedule = Boolean(s.rescheduleHoldId);
  return c.say(
    R.confirm(c.lang, {
      service: c.lang === 'ar' ? option.serviceNameAr ?? option.serviceName : option.serviceName,
      doctor: option.nameVisible ? (c.lang === 'ar' ? option.doctorNameAr : option.doctorName) : undefined,
      when: slotLabel(option.start, c.lang, c.today),
      branch: c.lang === 'ar' ? branch.nameAr : branch.nameEn,
      priceMinor: option.priceMinor,
      policyLines: R.confirmPolicyLines(c.lang, policy).filter((_, i) => !reschedule || i > 0 || !policy.paymentRequired),
      reschedule,
    }),
  );
}

async function onConfirm(c: Ctx): Promise<void> {
  const p = c.parsed;
  if (p.yes) return st(c).rescheduleHoldId ? doReschedule(c) : bookSelected(c);
  if (p.no) return showChangeMenu(c);
  if (mergeDraft(c)) {
    st(c).selected = undefined;
    st(c).draft.page = 0;
    return advanceBooking(c);
  }
  return c.say(R.askYesNo(c.lang));
}

async function bookSelected(c: Ctx): Promise<void> {
  const identity = await findIdentity(c.input.mobile);
  if (!identity?.firstName || !identity.lastName) {
    setStage(c, 'ask_name');
    return c.say(R.askName(c.lang));
  }
  return createBooking(c, identity.id);
}

async function onName(c: Ctx): Promise<void> {
  const name = parseName(c.input.text);
  const words = name?.split(' ') ?? [];
  if (!name || words.length < 2) return c.say(R.badName(c.lang));
  const [firstName, ...rest] = words;
  const identity = await prisma.patientIdentity.upsert({
    where: { mobile: c.input.mobile },
    update: { firstName, lastName: rest.join(' '), preferredLanguage: c.lang },
    create: { mobile: c.input.mobile, firstName, lastName: rest.join(' '), preferredLanguage: c.lang },
  });
  return createBooking(c, identity.id);
}

async function createBooking(c: Ctx, identityId: string): Promise<void> {
  const s = st(c);
  const option = s.selected!;
  const branch = c.cat.branches.find((b) => b.slug === s.draft.branchSlug)!;
  await prisma.patientIdentity.update({ where: { id: identityId }, data: { preferredLanguage: c.lang } }).catch(() => undefined);

  const input = {
    serviceId: option.serviceId,
    branchId: branch.id,
    startAt: new Date(option.start),
    endAt: new Date(option.end),
    patientIdentityId: identityId,
    bookingEntryPath: (s.draft.doctorUuid ? 'DOCTOR_PATH' : 'SERVICE_PATH') as 'DOCTOR_PATH' | 'SERVICE_PATH',
  };
  const result: CreateHoldResult = option.allowPatientChoice
    ? await createPractitionerSelectedBookingHold({ ...input, specialistId: option.doctorUuid, departmentId: option.departmentId })
    : await createAutoAssignedBookingHold(input);

  if (!result.ok) return onHoldFailure(c, result);

  const hold = result.hold;
  s.lastHoldId = hold.id;
  s.selected = undefined;
  s.options = undefined;
  s.draft = { page: 0 };
  setStage(c, 'idle');
  c.unknownStreak = 0;
  return settleNewHold(c, hold);
}

/** Payment link (default policy) or straight confirmation for a freshly created hold. */
async function settleNewHold(c: Ctx, hold: BookingHold, afterReschedule = false): Promise<void> {
  // A service that needs approval is a request: the patient is told it was received (by the
  // request itself) and nothing is charged until someone approves it.
  if (hold.approvalState === 'required' && hold.patientIdentityId) {
    const asked = await requestApproval(hold.id, hold.patientIdentityId);
    if (!asked.ok) {
      await releaseBookingHold(hold.id, 'cancelled').catch(() => undefined);
      return c.say(asked.reason === 'too_soon' ? R.approvalTooSoon(c.lang) : R.technicalProblem(c.lang));
    }
    return;
  }
  const policy = await policyForHold(hold);
  const price = hold.servicePriceSnapshot ?? 0;
  if (policy.paymentRequired && price > 0) {
    await c.say(afterReschedule ? R.rescheduleNeedsPayment(c.lang) : R.bookedPaymentNext(c.lang));
    const sent = await requestPaymentOnWhatsApp(hold.id);
    if (!sent.ok) {
      await c.say(R.technicalProblem(c.lang));
      return handover(c, `could not create the payment link (${sent.reason})`);
    }
    return;
  }
  // The confirmation message itself is sent by finalizeBooking.
  const done = await confirmWithoutOnlinePayment(hold.id);
  if (!done.ok) {
    await c.say(R.technicalProblem(c.lang));
    return handover(c, `could not confirm the booking (${done.reason})`);
  }
}

async function onHoldFailure(c: Ctx, result: Extract<CreateHoldResult, { ok: false }>): Promise<void> {
  const s = st(c);
  if (result.reason === 'no_availability') {
    await c.say(R.slotTaken(c.lang));
    s.selected = undefined;
    return advanceBooking(c);
  }
  if (result.reason === 'policy_violation') {
    const [code, n] = (result.details[0] ?? '').split(':');
    s.selected = undefined;
    setStage(c, 'ask_when');
    return c.say(R.policyViolation(c.lang, code, Number(n)));
  }
  await c.say(R.technicalProblem(c.lang));
  return handover(c, `booking rejected: ${result.details.join(', ')}`);
}

/* -------------------------------------------------------------------------- */
/* Existing bookings: list, pay, cancel, reschedule                           */
/* -------------------------------------------------------------------------- */

async function upcomingHolds(mobile: string): Promise<BookingHold[]> {
  const identity = await findIdentity(mobile);
  if (!identity) return [];
  return prisma.bookingHold.findMany({
    where: { patientIdentityId: identity.id, status: { in: ['confirmed', 'pending_payment'] }, startAt: { gt: new Date() } },
    orderBy: { startAt: 'asc' },
    take: 5,
  });
}

function describeHold(c: Ctx, h: BookingHold): string {
  const doctor = c.cat.doctors.find((d) => d.id === h.practitionerId);
  const branch = c.cat.branches.find((b) => b.id === h.branchId);
  return R.bookingLine(c.lang, {
    doctor: doctor ? doctorLabel(doctor, c.lang) : h.practitionerNameSnapshot ?? (c.lang === 'ar' ? 'الطبيب' : 'your doctor'),
    when: slotLabel(h.startAt.toISOString(), c.lang, c.today),
    branch: (c.lang === 'ar' ? branch?.nameAr : branch?.nameEn) ?? h.branchNameSnapshot ?? '',
    status: h.status === 'confirmed' ? 'confirmed' : 'awaiting',
  });
}

async function listBookings(c: Ctx): Promise<void> {
  const holds = await upcomingHolds(c.input.mobile);
  if (holds.length === 0) return showMenu(c, followUp([], 'book'), R.noBookings(c.lang));
  const items: MenuAction[] = ['reschedule', 'cancel'];
  if (holds.some((h) => h.status === 'pending_payment')) items.push('pay');
  items.push('book');
  return showMenu(c, followUp(items), R.listBookings(c.lang, holds.map((h) => describeHold(c, h)), items));
}

async function startManage(c: Ctx, action: 'cancel' | 'reschedule'): Promise<void> {
  const holds = await upcomingHolds(c.input.mobile);
  if (holds.length === 0) return showMenu(c, followUp([], 'book'), R.noBookings(c.lang));
  st(c).manage = { action, holds: holds.map((h) => h.id) };
  if (holds.length === 1) return selectManaged(c, holds[0]);
  setStage(c, 'pick_booking');
  return c.say(R.pickBooking(c.lang, action, holds.map((h) => describeHold(c, h))));
}

async function onPickBooking(c: Ctx): Promise<void> {
  const m = st(c).manage;
  const p = c.parsed;
  if (!m) return resetFlow(c);
  if (p.option === undefined || p.option < 1 || p.option > m.holds.length) {
    if (p.no) {
      resetFlow(c);
      return c.say(R.aborted(c.lang));
    }
    return c.say(R.askRepeatChoice(c.lang));
  }
  const hold = await prisma.bookingHold.findUnique({ where: { id: m.holds[p.option - 1] } });
  if (!hold) return resetFlow(c);
  return selectManaged(c, hold);
}

async function selectManaged(c: Ctx, hold: BookingHold): Promise<void> {
  const s = st(c);
  const action = s.manage!.action;
  s.manage!.holdId = hold.id;
  const policy = await policyForHold(hold);

  if (action === 'cancel') {
    const terms = cancellationTerms(policy, hold.startAt);
    if (!terms.allowed) return refuse(c, terms);
    const paid = Boolean(await prisma.payment.findFirst({ where: { bookingHoldId: hold.id, status: 'succeeded', method: { not: 'cash' } } }));
    setStage(c, 'confirm_cancel');
    return c.say(R.cancelConfirm(c.lang, describeHold(c, hold), R.refundNote(c.lang, terms.refundPercent, paid)));
  }

  const terms = rescheduleTerms(policy, hold.startAt, await countReschedules(hold));
  if (!terms.allowed) return refuse(c, terms);
  const branch = c.cat.branches.find((b) => b.id === hold.branchId);
  const offering = hold.practitionerOfferingId ? await prisma.practitionerOffering.findUnique({ where: { id: hold.practitionerOfferingId } }) : null;
  s.rescheduleHoldId = hold.id;
  s.draft = {
    page: 0,
    branchSlug: branch?.slug,
    serviceId: hold.serviceId,
    departmentSlug: c.cat.departments.find((d) => d.id === offering?.departmentId)?.slug,
    // Keep the same doctor when patients may choose one; otherwise the pool re-assigns.
    doctorUuid: offering?.allowPatientChoice ? hold.practitionerId : undefined,
  };
  mergeDraft(c);
  return advanceBooking(c);
}

async function refuse(c: Ctx, terms: Extract<ReturnType<typeof cancellationTerms>, { allowed: false }>): Promise<void> {
  const code = terms.reason;
  const n = terms.reason === 'past_cutoff' ? terms.cutoffHours : terms.reason === 'too_many_reschedules' ? terms.maxReschedules : 0;
  resetFlow(c);
  return c.say(R.policyViolation(c.lang, code, n));
}

async function onConfirmCancel(c: Ctx): Promise<void> {
  const holdId = st(c).manage?.holdId;
  if (c.parsed.no) {
    resetFlow(c);
    return c.say(R.cancelKept(c.lang));
  }
  if (!c.parsed.yes || !holdId) return c.say(R.askYesNo(c.lang));
  const hold = await prisma.bookingHold.findUnique({ where: { id: holdId } });
  const identity = await findIdentity(c.input.mobile);
  if (!hold || !identity || hold.patientIdentityId !== identity.id) {
    resetFlow(c);
    return c.say(R.technicalProblem(c.lang));
  }
  // Re-check: time may have passed since the question was asked.
  const terms = cancellationTerms(await policyForHold(hold), hold.startAt);
  if (!terms.allowed) return refuse(c, terms);
  await performCancellation(hold, `patient:${identity.id}`);
  resetFlow(c);
  // A confirmed booking's cancellation message (with refund details) is sent by performCancellation.
  if (hold.status !== 'confirmed') return c.say(R.cancelDoneNoNotice(c.lang));
}

async function doReschedule(c: Ctx): Promise<void> {
  const s = st(c);
  const option = s.selected!;
  const holdId = s.rescheduleHoldId!;
  const identity = await findIdentity(c.input.mobile);
  const branch = c.cat.branches.find((b) => b.slug === s.draft.branchSlug);
  if (!identity || !branch) {
    resetFlow(c);
    return c.say(R.technicalProblem(c.lang));
  }
  const result = await rescheduleBookingHold({
    currentHoldId: holdId,
    branchId: branch.id,
    serviceId: option.serviceId,
    departmentId: option.departmentId,
    specialistId: option.allowPatientChoice ? option.doctorUuid : null,
    startAt: new Date(option.start),
    endAt: new Date(option.end),
    actor: `patient:${identity.id}`,
  });

  if (!result.ok) {
    s.selected = undefined;
    if (result.reason === 'no_availability') {
      await c.say(R.slotTaken(c.lang));
      return advanceBooking(c);
    }
    if (result.reason === 'policy_violation') {
      const [code, n] = (result.details[0] ?? '').split(':');
      resetFlow(c);
      return c.say(R.policyViolation(c.lang, code, Number(n)));
    }
    await c.say(R.technicalProblem(c.lang));
    return handover(c, `reschedule failed: ${result.reason}`);
  }

  const newHold = result.hold;
  resetFlow(c);
  st(c).lastHoldId = newHold.id;
  c.unknownStreak = 0;
  // Already paid and finalized: the confirmation message with the new time was just sent.
  if (!result.paymentRequired) return;
  return settleNewHold(c, newHold, true);
}

async function resendPaymentLink(c: Ctx): Promise<void> {
  const identity = await findIdentity(c.input.mobile);
  if (!identity) return c.say(R.payNothing(c.lang));
  const waiting = await prisma.bookingHold.findFirst({
    where: { patientIdentityId: identity.id, status: 'pending_payment', startAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (waiting && waiting.holdExpiresAt > new Date()) {
    await c.say(R.payResent(c.lang));
    const sent = await requestPaymentOnWhatsApp(waiting.id);
    if (!sent.ok) return c.say(R.technicalProblem(c.lang));
    return;
  }
  const recentlyExpired = await prisma.bookingHold.findFirst({
    where: { patientIdentityId: identity.id, status: 'expired', updatedAt: { gt: new Date(Date.now() - 24 * 3_600_000) } },
  });
  if (recentlyExpired) return showMenu(c, followUp([], 'book'), R.payExpired(c.lang));
  return c.say(R.payNothing(c.lang));
}

export function assistantEnabled(): boolean {
  return env.ASSISTANT_ENABLED === 'true';
}

/** Used by the webhook: send assistant replies through the patient messaging module. */
export function whatsappSay(mobile: string, conversationId: number | undefined): Say {
  return async (text) => {
    const result = await sendPatientMessage({ mobile, kind: 'bot_reply', params: { text }, language: detectLanguage(text), conversationId });
    if (!result.ok) console.error('[assistant] reply not delivered:', result.error);
  };
}
