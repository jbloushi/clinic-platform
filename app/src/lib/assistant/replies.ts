import { formatInClinic, type DayKey, addDays, clinicDayKey } from '@/lib/clinic-time';
import { humanDuration, type PolicyRules } from '@/lib/booking/policy-rules';
import type { Parsed } from './parser';
import type { MenuAction } from './menu';

/**
 * Everything the assistant says, in Kuwaiti Arabic and in English.
 * All wording lives here (and only here) so a Kuwaiti reviewer can read and
 * adjust it in one place. The model never writes replies — it only reads the
 * patient's message — so what patients see is exactly what's in this file.
 *
 * Tone: like a friendly receptionist on WhatsApp — warm, short, everyday
 * Kuwaiti ("هلا والله", "أبشر", "تامر", "ولا يهمك", "من عيوني"), no medical
 * advice. Common lines have a few variants so the chat doesn't feel robotic;
 * facts (times, prices, policy) are never varied.
 */

export type Lang = 'ar' | 'en';
const t = (lang: Lang, ar: string, en: string) => (lang === 'ar' ? ar : en);

let random: () => number = Math.random;
/** Tests pin the variant: setReplyRandom(() => 0) always picks the first. */
export function setReplyRandom(fn: () => number): void {
  random = fn;
}
const pick = (xs: string[]) => xs[Math.min(xs.length - 1, Math.floor(random() * xs.length))];
/** One of several equivalent phrasings. */
const v = (lang: Lang, ar: string[], en: string[]) => pick(lang === 'ar' ? ar : en);

export const ASSISTANT_NAME = { ar: 'مساعد clinic.mawthook.io', en: 'the clinic.mawthook.io assistant' };

/* ---------------------------- formatting helpers --------------------------- */

/** "باجر · الأحد ٢٠ ديسمبر · ١١:٠٠ ص" */
export function slotLabel(startIso: string, lang: Lang, today: DayKey): string {
  const locale = lang === 'ar' ? 'ar-KW' : 'en-GB';
  const day = clinicDayKey(startIso);
  const rel =
    day === today ? t(lang, 'اليوم', 'Today') : day === addDays(today, 1) ? t(lang, 'باجر', 'Tomorrow') : day === addDays(today, 2) ? t(lang, 'عقب باجر', 'Day after tomorrow') : '';
  const date = formatInClinic(startIso, { weekday: 'long', day: 'numeric', month: 'long' }, locale);
  const time = formatInClinic(startIso, { hour: 'numeric', minute: '2-digit', hour12: true }, lang === 'ar' ? 'ar-KW' : 'en-US');
  return `${rel ? `${rel} · ` : ''}${date} · ${time}`;
}

export function doctorLabel(d: { title?: string; firstName: string; lastName: string }, lang: Lang): string {
  return lang === 'ar' ? `د. ${d.firstName} ${d.lastName}` : `${d.title ?? 'Dr.'} ${d.firstName} ${d.lastName}`.trim();
}

const KEYCAPS = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const num = (n: number) => KEYCAPS[n] ?? `${n}.`;
const numbered = (lines: string[]) => lines.map((l, i) => `${num(i + 1)} ${l}`).join('\n');
const bullets = (lines: string[]) => lines.map((l) => `• ${l}`).join('\n');
const money = (minor: number, lang: Lang) => (lang === 'ar' ? `${(minor / 1000).toFixed(3)} د.ك` : `KD ${(minor / 1000).toFixed(minor % 1000 === 0 ? 0 : 3)}`);

/* ---------------------------------- menus ---------------------------------- */

const MENU_LABELS: Record<MenuAction, [ar: string, en: string]> = {
  book: ['أحجز موعد جديد', 'Book an appointment'],
  list: ['مواعيدي', 'My appointments'],
  reschedule: ['أغيّر موعد', 'Change an appointment'],
  cancel: ['ألغي موعد', 'Cancel an appointment'],
  pay: ['رابط الدفع', 'Payment link'],
  info: ['الأسعار والفروع', 'Prices & locations'],
  handover: ['أكلم أحد من الموظفين', 'Talk to our team'],
  main: ['القائمة الرئيسية', 'Main menu'],
  change_time: ['يوم أو وقت ثاني', 'A different day or time'],
  change_doctor: ['دكتور ثاني', 'A different doctor'],
  change_branch: ['فرع ثاني', 'A different branch'],
  change_department: ['قسم ثاني', 'A different department'],
  keep: ['خلّ موعدي مثل ما هو', 'Keep my appointment as it is'],
};

export const menuLabel = (lang: Lang, a: MenuAction) => MENU_LABELS[a][lang === 'ar' ? 0 : 1];

/** A numbered list of actions, with "0 — main menu" underneath when asked. */
export function menuLines(lang: Lang, items: MenuAction[], withBack = true): string {
  const lines = numbered(items.map((a) => menuLabel(lang, a)));
  return withBack ? `${lines}\n${num(0)} ${menuLabel(lang, 'main')}` : lines;
}

/* --------------------------------- replies --------------------------------- */

export const R = {
  /** Opening line for the main menu when the patient says hello. */
  greeting: (lang: Lang, knownName?: string | null) => {
    const n = knownName ? ` ${knownName}` : '';
    return v(
      lang,
      [`هلا والله${n} 👋 حياك الله`, `يا هلا ومرحبا${n} 👋`, `هلا${n} 🌷 نورتنا`],
      [`Hi${n} 👋 welcome!`, `Hello${n} 👋 good to hear from you.`, `Hey${n} 👋`],
    ) + t(lang, `\nمعك ${ASSISTANT_NAME.ar}، شلون أقدر أخدمك؟`, `\nThis is ${ASSISTANT_NAME.en}. How can I help?`);
  },

  /** The main menu under an opening line. */
  mainMenu: (lang: Lang, intro: string) =>
    `${intro}\n\n${menuLines(lang, ['book', 'list', 'reschedule', 'cancel', 'pay', 'info', 'handover'], false)}\n\n${t(
      lang,
      'اختار رقم، أو اكتب طلبك بكلامك عادي (مثلاً: «أبي موعد باجر العصر») 🙂',
      'Pick a number, or just tell me what you need (e.g. "appointment tomorrow afternoon") 🙂',
    )}`,

  menuIntro: (lang: Lang) => v(lang, ['أكيد، هذي الخيارات 👇', 'تامر، شنو تبي؟ 👇'], ['Sure, here are the options 👇', 'Here’s what I can do 👇']),

  /** Mid-booking: "what would you like to change?" with the change menu under it. */
  whatToChange: (lang: Lang, items: MenuAction[]) =>
    `${v(lang, ['ولا يهمك 👍 شنو تحب نغيّر؟', 'تامر 👍 شنو اللي ما ناسبك؟', 'من عيوني 👍 شنو نغيّر؟'], ['No problem 👍 What would you like to change?', 'Sure 👍 What should I change?'])}\n${menuLines(lang, items)}\n\n${t(
      lang,
      'أو اكتب اللي يناسبك على طول (مثلاً «الخميس العصر» أو اسم الدكتور).',
      'Or just type what suits you (e.g. "Thursday afternoon", or a doctor\'s name).',
    )}`,

  /** A short follow-up offer under an answer; `items` optional. */
  followUp: (lang: Lang, question: string, items: MenuAction[]) => (items.length ? `${question}\n${menuLines(lang, items)}` : question),

  askBranch: (lang: Lang, branches: { nameEn: string; nameAr: string; areaEn?: string; areaAr?: string }[]) =>
    `${v(lang, ['أبشر 🙏 أي فرع يناسبك؟', 'من عيوني 🙏 أي فرع أقرب لك؟'], ['Sure 🙏 Which branch suits you?', 'Happy to help 🙏 Which branch is best for you?'])}\n${numbered(
      branches.map((b) => (lang === 'ar' ? `${b.nameAr}${b.areaAr ? ` (${b.areaAr})` : ''}` : `${b.nameEn}${b.areaEn ? ` (${b.areaEn})` : ''}`)),
    )}`,

  askDepartment: (lang: Lang, departments: { nameEn: string; nameAr: string }[]) =>
    t(
      lang,
      `زين، أي قسم تبي؟\n${numbered(departments.map((d) => d.nameAr))}\n\nأو اكتب اسم الدكتور اللي تبيه على طول.`,
      `Great — which department?\n${numbered(departments.map((d) => d.nameEn))}\n\nOr just type the name of the doctor you'd like.`,
    ),

  askDoctor: (lang: Lang, department: string, branch: string, doctors: string[]) =>
    t(
      lang,
      `أكيد 👍 هذولا الدكاترة المتاحين في ${department} (${branch}):\n${numbered([...doctors, 'أي دكتور، المهم أقرب موعد'])}\n\nاختار رقم، أو اكتب اسم الدكتور.`,
      `Of course 👍 These doctors are available for ${department} (${branch}):\n${numbered([...doctors, 'Any doctor — just the earliest time'])}\n\nPick a number, or type the doctor's name.`,
    ),

  noOtherDoctor: (lang: Lang, doctor: string | undefined, branch: string) =>
    doctor
      ? t(lang, `ما عندنا غير ${doctor} متاح للحجز في هالقسم في ${branch} 🙏`, `${doctor} is the only doctor I can book for this department at ${branch} 🙏`)
      : t(
          lang,
          `في هالقسم الدكتور ينحدد حسب الموعد المتاح، فما أقدر أختار دكتور معيّن هني 🙏`,
          `In this department the doctor is assigned with the time slot, so I can't pick a specific doctor here 🙏`,
        ),

  rescheduleSameService: (lang: Lang) =>
    t(
      lang,
      `لما نغيّر موعد قايم نقدر نغيّر اليوم والوقت أو الدكتور بس. إذا تبي قسم أو فرع ثاني، ألغِ هالموعد واحجز واحد جديد 🙏`,
      `When moving a booking I can change the day, time or doctor. For a different branch or department, cancel this one and book a new one 🙏`,
    ),

  onlyOneBranch: (lang: Lang) => t(lang, `عندنا فرع واحد بس حالياً 🙏`, `We only have one branch at the moment 🙏`),

  askWhen: (lang: Lang) =>
    t(lang, `متى يناسبك؟ مثلاً:\n• باجر الصبح\n• الأحد العصر\n• أقرب موعد`, `When suits you? For example:\n• tomorrow morning\n• Sunday afternoon\n• earliest available`),

  options: (lang: Lang, header: string, lines: string[], more: boolean, doctorChoice: boolean) => {
    const extras = lang === 'ar' ? [more ? '«غيره» لأوقات ثانية' : '', '«يوم ثاني»', doctorChoice ? '«دكتور ثاني»' : '', '«0» للقائمة'] : [more ? '"more" for other times' : '', '"another day"', doctorChoice ? '"another doctor"' : '', '"0" for the menu'];
    return t(
      lang,
      `${header}\n${numbered(lines)}\n\nرد برقم الموعد اللي يناسبك، أو اكتب: ${extras.filter(Boolean).join(' · ')}`,
      `${header}\n${numbered(lines)}\n\nReply with the number that suits you, or type: ${extras.filter(Boolean).join(' · ')}`,
    );
  },

  optionsHeader: (lang: Lang, service: string, branch: string, priceMinor: number, minutes: number) =>
    t(
      lang,
      `هذي المواعيد المتاحة — ${service} في ${branch} (${minutes} دقيقة · ${money(priceMinor, lang)}):`,
      `Here are the available times for ${service} at ${branch} (${minutes} min · ${money(priceMinor, lang)}):`,
    ),

  noSlots: (lang: Lang, widened: boolean) =>
    widened
      ? t(
          lang,
          `للأسف ما لقيت مواعيد فاضية في هالفترة 😔\nجرّب يوم ثاني أو فرع ثاني، أو اكتب «موظف» وأحولك لأحد الزملاء يساعدك.`,
          `Sorry, I couldn't find any free times in that period 😔\nTry another day or branch, or type "agent" and a colleague will help.`,
        )
      : t(
          lang,
          `ما لقيت مواعيد في هالوقت. تبي أدور لك في أيام ثانية؟ (قل لي أي يوم، أو اكتب «أقرب موعد»)`,
          `Nothing free then. Shall I look on other days? (Tell me a day, or type "earliest available")`,
        ),

  noOfferings: (lang: Lang) =>
    t(
      lang,
      `هالقسم ما ينحجز عن طريق الواتساب في هالفرع حالياً 🙏 (إذا تبي أحد من الموظفين يساعدك اكتب «موظف»)`,
      `I can't book that department at this branch over WhatsApp right now 🙏 (Type "agent" if you'd like a team member to help.)`,
    ),

  confirm: (lang: Lang, d: { service: string; doctor?: string; when: string; branch: string; priceMinor: number; policyLines: string[]; reschedule?: boolean }) =>
    t(
      lang,
      `${d.reschedule ? 'بنقل موعدك للوقت الجديد، شيك على التفاصيل 👇' : 'تمام، شيك على التفاصيل 👇'}\n🩺 ${d.service}\n${d.doctor ? `👨‍⚕️ ${d.doctor}\n` : ''}🗓️ ${d.when}\n📍 ${d.branch}\n💳 ${money(d.priceMinor, lang)}\n\n${d.policyLines.join('\n')}\n\n${d.reschedule ? 'أثبّت التغيير؟' : 'أثبّت لك الحجز؟'} (نعم / لا)\n${'تقدر بعد تكتب «دكتور ثاني» أو «يوم ثاني».'}`,
      `${d.reschedule ? "I'll move your appointment to the new time — please check 👇" : 'Great, please check the details 👇'}\n🩺 ${d.service}\n${d.doctor ? `👨‍⚕️ ${d.doctor}\n` : ''}🗓️ ${d.when}\n📍 ${d.branch}\n💳 ${money(d.priceMinor, lang)}\n\n${d.policyLines.join('\n')}\n\n${d.reschedule ? 'Shall I make the change?' : 'Shall I book it?'} (yes / no)\nYou can also say "another doctor" or "another day".`,
    ),

  doctorUnavailableAtBranch: (lang: Lang, doctor: string, branch: string) =>
    t(
      lang,
      `${doctor ? `ما في مواعيد مع ${doctor}` : 'ما في مواعيد'} تنحجز عن طريق الواتساب في ${branch} حالياً 🙏`,
      `${doctor ? `${doctor} has` : 'There are'} no times I can book over WhatsApp at ${branch} right now 🙏`,
    ),

  anotherTime: (lang: Lang) =>
    v(
      lang,
      [`أكيد 👍 أي يوم ووقت يناسبك؟ (مثلاً: الخميس العصر، أو «أقرب موعد»)`, `ولا يهمك 👍 قل لي اليوم والوقت اللي يناسبك (مثلاً: باجر الصبح).`],
      [`Sure 👍 Which day and time suit you? (e.g. Thursday afternoon, or "earliest")`, `No problem 👍 Tell me the day and time that work for you (e.g. tomorrow morning).`],
    ),

  noMore: (lang: Lang) => t(lang, `هذي كل المواعيد المتاحة، أعيد لك أولها:`, `That's everything I have — here are the first ones again:`),

  relaxedNote: (lang: Lang, level: 'wider' | 'anytime') =>
    level === 'wider'
      ? t(lang, `ما لقيت مواعيد بالضبط في هالفترة، بس هذي أقرب شي متاح:`, `Nothing in that exact period, but these are the nearest:`)
      : t(lang, `الوقت اللي طلبته ما فيه مواعيد، بس عندي هذي في أوقات ثانية:`, `Nothing at the time you asked for, but I have these at other times:`),

  confirmPolicyLines: (lang: Lang, p: PolicyRules): string[] => {
    const lines: string[] = [];
    if (p.paymentRequired) {
      lines.push(
        t(
          lang,
          `• لازم الدفع خلال ${humanDuration(p.paymentDeadlineMinutes, 'ar')} عشان يتثبت الموعد (برسل لك الرابط).`,
          `• Payment is needed within ${humanDuration(p.paymentDeadlineMinutes)} to confirm it (I'll send the link).`,
        ),
      );
    }
    lines.push(
      t(
        lang,
        `• تقدر تلغي أو تغيّر لين قبل الموعد بـ${humanDuration(p.cancelCutoffHours * 60, 'ar')}.`,
        `• You can cancel or change it up to ${humanDuration(p.cancelCutoffHours * 60)} before.`,
      ),
    );
    return lines;
  },

  askName: (lang: Lang) =>
    t(lang, `تمام 👌 بس عطني اسمك الكريم عشان أسجل الحجز (الاسم الأول والأخير).`, `Almost done 👌 I just need your name for the booking (first and last name).`),

  badName: (lang: Lang) =>
    t(lang, `ما قدرت أقرأ الاسم 🙏 اكتب اسمك الأول والأخير بس، مثل: فهد العلي.`, `I couldn't read that as a name 🙏 Please send just your first and last name, e.g. Sara Ahmad.`),

  bookedPaymentNext: (lang: Lang) =>
    v(lang, [`أبشر! حجزت لك الموعد مبدئياً ✅ والحين برسل لك رابط الدفع 👇`, `تم ✅ الموعد محجوز لك مبدئياً، وهذا رابط الدفع جاي 👇`], [`Done! Your slot is reserved ✅ Sending your payment link now 👇`, `All set ✅ The slot is held for you — payment link coming up 👇`]),

  bookedNoPayment: (lang: Lang) => t(lang, `أبشر! تم حجز موعدك ✅`, `Done! Your appointment is booked ✅`),

  slotTaken: (lang: Lang) =>
    t(lang, `يا حسافة، هالموعد انحجز قبل شوي 😔 خلني أدور لك على غيره.`, `Sorry, that time was just taken 😔 Let me find you another.`),

  policyViolation: (lang: Lang, code: string, n: number) => {
    switch (code) {
      case 'too_soon':
        return t(lang, `الحجز لازم يكون قبل الموعد بـ${humanDuration(n, 'ar')} على الأقل. اختار وقت أبعد شوي 🙏`, `Bookings need at least ${humanDuration(n)} notice. Please pick a later time 🙏`);
      case 'too_far':
        return t(lang, `نقدر نحجز لين ${humanDuration(n * 1440, 'ar')} قدام بالكثير. اختار تاريخ أقرب 🙏`, `We can book up to ${humanDuration(n * 1440)} ahead. Please pick an earlier date 🙏`);
      case 'past_cutoff':
        return t(
          lang,
          `التغيير أو الإلغاء ممكن لين قبل الموعد بـ${humanDuration(n * 60, 'ar')}، وهالوقت فات. اكتب «موظف» وأحولك لزميل يساعدك.`,
          `Changes and cancellations are possible up to ${humanDuration(n * 60)} before the visit, and that time has passed. Type "agent" and a colleague will help.`,
        );
      case 'too_many_reschedules':
        return t(lang, `هالموعد تغيّر ${n} مرات، وهذا الحد الأقصى. اكتب «موظف» وأحولك لزميل يساعدك.`, `This booking has already been moved ${n} times, the maximum. Type "agent" and a colleague will help.`);
      default:
        return t(lang, `سياسة الحجز ما تسمح بهالطلب. اكتب «موظف» وأحولك لزميل.`, `The booking policy doesn't allow that. Type "agent" and a colleague will help.`);
    }
  },

  noBookings: (lang: Lang) => t(lang, `ما لقيت عندك مواعيد جاية. تبي أحجز لك موعد؟ (نعم / لا)`, `I can't find any upcoming appointments for you. Shall I book one? (yes / no)`),

  bookingLine: (lang: Lang, b: { doctor: string; when: string; branch: string; status: 'confirmed' | 'awaiting' }) =>
    `${b.doctor} · ${b.when} · ${b.branch}${b.status === 'awaiting' ? t(lang, ' (بانتظار الدفع)', ' (awaiting payment)') : ''}`,

  /** The bookings as bullets, then what can be done with them. */
  listBookings: (lang: Lang, lines: string[], items: MenuAction[]) =>
    `${t(lang, `مواعيدك الجاية 🗓️`, `Your upcoming appointments 🗓️`)}\n${bullets(lines)}\n\n${t(lang, 'تبي شي ثاني؟', 'Anything you need?')}\n${menuLines(lang, items)}`,

  pickBooking: (lang: Lang, action: 'cancel' | 'reschedule', lines: string[]) =>
    t(
      lang,
      `أي موعد تبي ${action === 'cancel' ? 'تلغيه' : 'تغيّره'}؟\n${numbered(lines)}`,
      `Which appointment would you like to ${action === 'cancel' ? 'cancel' : 'change'}?\n${numbered(lines)}`,
    ),

  cancelConfirm: (lang: Lang, line: string, refundNote: string) =>
    t(lang, `أكيد تبي تلغي هالموعد؟\n${line}\n${refundNote}\n\nأثبّت الإلغاء؟ (نعم / لا)`, `Cancel this appointment?\n${line}\n${refundNote}\n\nConfirm the cancellation? (yes / no)`),

  refundNote: (lang: Lang, percent: number, paid: boolean) =>
    !paid
      ? ''
      : percent >= 100
        ? t(lang, '💰 بيرجع لك المبلغ كامل.', '💰 You will be refunded in full.')
        : percent > 0
          ? t(lang, `💰 بيرجع لك ${percent}% من المبلغ.`, `💰 You will be refunded ${percent}%.`)
          : t(lang, '💰 ما في استرجاع للمبلغ.', '💰 No refund applies.'),

  cancelKept: (lang: Lang) => v(lang, [`تمام، خليت موعدك مثل ما هو 👍`, `ولا يهمك، موعدك على حاله 👍`], [`No problem — your appointment stays as it is 👍`, `Okay, I've left your appointment as it was 👍`]),

  cancelDoneNoNotice: (lang: Lang) => t(lang, `تم إلغاء الموعد ✅`, `Your appointment is cancelled ✅`),

  rescheduleDone: (lang: Lang, when: string) => t(lang, `تم تغيير موعدك إلى ${when} ✅`, `Your appointment is moved to ${when} ✅`),

  rescheduleNeedsPayment: (lang: Lang) =>
    t(lang, `حجزت لك الوقت الجديد ✅ والحين برسل لك رابط الدفع 👇`, `Your new time is reserved ✅ Sending your payment link now 👇`),

  payNothing: (lang: Lang) => t(lang, `ما عندك حجز ينتظر الدفع حالياً 👍`, `You have no booking waiting for payment right now 👍`),

  payResent: (lang: Lang) => t(lang, `تامر، هذا رابط الدفع مرة ثانية 👇`, `Sure — here's your payment link again 👇`),

  payExpired: (lang: Lang) =>
    t(lang, `وقت الدفع لهالحجز خلص وانلغى الحجز 😔 تبي نحجز من جديد؟ (نعم / لا)`, `The payment time for that booking ran out and it was released 😔 Shall we book again? (yes / no)`),

  prices: (lang: Lang, lines: { name: string; nameAr: string; priceMinor: number; minutes: number }[]) =>
    t(
      lang,
      `أسعار الكشف عندنا 💳\n${lines.map((l) => `• ${l.nameAr}: ${money(l.priceMinor, lang)} (${l.minutes} دقيقة)`).join('\n')}`,
      `Our consultation prices 💳\n${lines.map((l) => `• ${l.name}: ${money(l.priceMinor, lang)} (${l.minutes} min)`).join('\n')}`,
    ),

  info: (lang: Lang, branches: { nameEn: string; nameAr: string; areaEn?: string; areaAr?: string }[]) =>
    t(
      lang,
      `clinic.mawthook.io 🏥\nفروعنا:\n${branches.map((b) => `• ${b.nameAr}${b.areaAr ? ` — ${b.areaAr}` : ''}`).join('\n')}\n\nالدوام يختلف حسب الدكتور، وأقدر أعرض لك المواعيد الفاضية مع الأسعار.`,
      `clinic.mawthook.io 🏥\nOur branches:\n${branches.map((b) => `• ${b.nameEn}${b.areaEn ? ` — ${b.areaEn}` : ''}`).join('\n')}\n\nHours vary by doctor — I can show you the free times with prices.`,
    ),

  offerToBook: (lang: Lang) => t(lang, `تبي أحجز لك موعد؟ (نعم / لا)`, `Would you like me to book one for you? (yes / no)`),

  emergency: (lang: Lang) =>
    t(lang, `⚠️ إذا الحالة طارئة أو خطيرة، اتصل بالطوارئ على 112 أو روح لأقرب مستشفى فوراً.`, `⚠️ If this is an emergency, call 112 or go to the nearest hospital immediately.`),

  medical: (lang: Lang) => t(lang, `الله يشافيك ويعافيك 🙏 ما أقدر أعطي رأي طبي هني.`, `I hope you feel better soon 🙏 I can't give medical advice here.`),

  thanks: (lang: Lang) =>
    v(
      lang,
      [`العفو، حياك الله 🌹 تبي شي ثاني؟`, `الله يعافيك 🌹 أي خدمة ثانية؟`, `ولو، هذا واجبنا 🌹 تبي شي ثاني؟`],
      [`You're welcome 🌹 Anything else?`, `Any time 🌹 Anything else I can do?`, `My pleasure 🌹 Need anything else?`],
    ),

  bye: (lang: Lang) => v(lang, [`حياك الله 🌹 إذا احتجت شي أنا موجود.`, `تامر 🌹 نشوفك على خير.`], [`Take care 🌹 I'm here if you need anything.`, `Sounds good 🌹 Have a lovely day.`]),

  restart: (lang: Lang) => t(lang, `تمام، نبدأ من جديد 👍`, `Sure, let's start again 👍`),

  aborted: (lang: Lang) =>
    t(lang, `تمام، ما غيّرت شي 👍 إذا تبي شي ثاني أنا موجود (اكتب «0» للقائمة).`, `No problem, nothing was changed 👍 I'm here if you need anything (type "0" for the menu).`),

  didNotUnderstand: (lang: Lang, streak: number) =>
    streak <= 1
      ? t(lang, `سامحني، ما فهمت عليك زين 🙏`, `Sorry, I didn't quite get that 🙏`)
      : t(lang, `يبدو إني ما أقدر أساعدك بهالطلب، بحولك لأحد موظفينا 🙏`, `I don't think I can help with that one — I'll pass you to a team member 🙏`),

  askRepeatChoice: (lang: Lang) =>
    v(lang, [`رد برقم من القائمة 🙏`, `اختار رقم من اللي فوق 🙏`], [`Please reply with a number from the list 🙏`, `Just pick one of the numbers above 🙏`]),

  askYesNo: (lang: Lang) =>
    t(lang, `رد بـ«نعم» أو «لا» 🙏 (أو اكتب «دكتور ثاني» / «يوم ثاني»)`, `Please reply "yes" or "no" 🙏 (or "another doctor" / "another day")`),

  approvalTooSoon: (lang: Lang) =>
    t(lang, `هالموعد قريب مرة وما يكفي وقت للموافقة عليه. اختر وقت ثاني لو سمحت 🙏`, `That time is too soon for the request to be approved. Please choose a later one 🙏`),

  technicalProblem: (lang: Lang) =>
    t(lang, `صار عندي خلل بسيط 😔 بحولك لأحد موظفينا يكمل معك.`, `I ran into a technical problem 😔 I'll pass you to a team member.`),

  handoverSummary: (parsed: Pick<Parsed, 'intent'>, lang: Lang) => `Patient asked for a person (intent: ${parsed.intent}, language: ${lang}).`,
};

export const unsupportedMedia = (lang: Lang) =>
  t(
    lang,
    `وصلتني رسالتك 🙏 بس أقدر أقرأ الرسائل المكتوبة بس. اكتب لي طلبك (مثلاً «أبي موعد باجر»)، أو اكتب «موظف» وأحولك لزميل.`,
    `I got your message 🙏 but I can only read text. Please type your request (e.g. "I'd like an appointment tomorrow"), or type "agent" and I'll pass you to a colleague.`,
  );
