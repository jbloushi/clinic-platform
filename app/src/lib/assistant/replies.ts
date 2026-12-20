import { formatInClinic, type DayKey, addDays, clinicDayKey } from '@/lib/clinic-time';
import { humanDuration, type PolicyRules } from '@/lib/booking/policy-rules';
import type { Parsed } from './parser';

/**
 * Everything the assistant says, in Kuwaiti-flavoured Arabic and in English.
 * All wording lives here (and only here) so a Kuwaiti reviewer can read and
 * adjust it in one place. The model never writes replies — it only reads the
 * patient's message — so what patients see is exactly what's in this file.
 *
 * Tone: warm, short, polite ("هلا والله", "أبشر", "تامر أمر"), no medical advice.
 */

export type Lang = 'ar' | 'en';
const t = (lang: Lang, ar: string, en: string) => (lang === 'ar' ? ar : en);

export const ASSISTANT_NAME = { ar: 'مساعد عيادة د. الجارالله', en: 'the Dr. Al Jarallah Clinic assistant' };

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

const numbered = (lines: string[]) => lines.map((l, i) => `${i + 1}️⃣ ${l}`).join('\n');
const money = (minor: number, lang: Lang) => (lang === 'ar' ? `${(minor / 1000).toFixed(3)} د.ك` : `KD ${(minor / 1000).toFixed(minor % 1000 === 0 ? 0 : 3)}`);

/* --------------------------------- replies --------------------------------- */

export const R = {
  greeting: (lang: Lang, knownName?: string | null) =>
    t(
      lang,
      `هلا والله${knownName ? ` ${knownName}` : ''} 👋\nمعك ${ASSISTANT_NAME.ar}. أقدر أساعدك:\n• تحجز موعد\n• تغيّر أو تلغي موعدك\n• أرسل لك رابط الدفع\n\nشلون أقدر أخدمك؟`,
      `Hi${knownName ? ` ${knownName}` : ''} 👋\nI'm ${ASSISTANT_NAME.en}. I can help you:\n• book an appointment\n• change or cancel one\n• send your payment link\n\nHow can I help?`,
    ),

  askBranch: (lang: Lang, branches: { nameEn: string; nameAr: string; areaEn?: string; areaAr?: string }[]) =>
    t(
      lang,
      `أبشر 🙏 أي فرع يناسبك؟\n${numbered(branches.map((b) => `${b.nameAr}${b.areaAr ? ` (${b.areaAr})` : ''}`))}`,
      `Sure 🙏 Which branch suits you?\n${numbered(branches.map((b) => `${b.nameEn}${b.areaEn ? ` (${b.areaEn})` : ''}`))}`,
    ),

  askDepartment: (lang: Lang, departments: { nameEn: string; nameAr: string }[]) =>
    t(
      lang,
      `زين، مع أي قسم أو دكتور تبي الموعد؟\n${numbered(departments.map((d) => d.nameAr))}\n\nأو اكتب اسم الدكتور مباشرة.`,
      `Great — which department or doctor would you like?\n${numbered(departments.map((d) => d.nameEn))}\n\nOr just type the doctor's name.`,
    ),

  askWhen: (lang: Lang) =>
    t(
      lang,
      `متى يناسبك؟ مثلاً:\n• باجر الصبح\n• الأحد العصر\n• أقرب موعد`,
      `When suits you? For example:\n• tomorrow morning\n• Sunday afternoon\n• earliest available`,
    ),

  options: (lang: Lang, header: string, lines: string[], more: boolean) =>
    t(
      lang,
      `${header}\n${numbered(lines)}\n\nرد برقم الموعد اللي يناسبك${more ? '، أو اكتب «غيره» لأوقات ثانية' : ''}، أو قل لي يوم ثاني.`,
      `${header}\n${numbered(lines)}\n\nReply with the number you'd like${more ? ', or type "more" for other times' : ''}, or tell me a different day.`,
    ),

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
          `للأسف ما لقيت مواعيد متاحة في هالفترة 😔\nتبي أحولك لأحد الموظفين يساعدك؟ اكتب «موظف»، أو جرّب يوم ثاني أو فرع ثاني.`,
          `Sorry, I couldn't find any available times in that period 😔\nWould you like a team member to help? Type "agent", or try another day or branch.`,
        )
      : t(
          lang,
          `ما لقيت مواعيد متاحة في هالوقت. تبي أدور لك في أيام ثانية؟ (قل لي أي يوم، أو اكتب «أقرب موعد»)`,
          `I couldn't find a free time then. Shall I look on other days? (Tell me a day, or type "earliest available")`,
        ),

  noOfferings: (lang: Lang) =>
    t(
      lang,
      `ما عندي مواعيد متاحة للحجز عبر الواتساب لهالقسم في هالفرع حالياً. تبي أحولك لأحد الموظفين؟ اكتب «موظف».`,
      `I can't book that department at this branch over WhatsApp right now. Would you like a team member to help? Type "agent".`,
    ),

  confirm: (lang: Lang, d: { service: string; doctor?: string; when: string; branch: string; priceMinor: number; policyLines: string[]; reschedule?: boolean }) =>
    t(
      lang,
      `${d.reschedule ? 'بغيّر موعدك للوقت الجديد، تأكد من التفاصيل 👇' : 'تأكد من التفاصيل 👇'}\n🩺 ${d.service}\n${d.doctor ? `👨‍⚕️ ${d.doctor}\n` : ''}🗓️ ${d.when}\n📍 ${d.branch}\n💳 ${money(d.priceMinor, lang)}\n\n${d.policyLines.join('\n')}\n\n${d.reschedule ? 'أأكد التغيير؟' : 'أأكد لك الحجز؟'} (نعم / لا)`,
      `${d.reschedule ? "I'll move your appointment to the new time. Please check the details 👇" : 'Please check the details 👇'}\n🩺 ${d.service}\n${d.doctor ? `👨‍⚕️ ${d.doctor}\n` : ''}🗓️ ${d.when}\n📍 ${d.branch}\n💳 ${money(d.priceMinor, lang)}\n\n${d.policyLines.join('\n')}\n\n${d.reschedule ? 'Shall I make the change?' : 'Shall I book it?'} (yes / no)`,
    ),

  doctorUnavailableAtBranch: (lang: Lang, doctor: string, branch: string) =>
    t(
      lang,
      `${doctor ? `${doctor} ما عنده` : 'ما عندنا'} مواعيد متاحة للحجز عبر الواتساب في ${branch} حالياً 🙏`,
      `${doctor ? `${doctor} has` : 'There are'} no times I can book over WhatsApp at ${branch} right now 🙏`,
    ),

  anotherTime: (lang: Lang) =>
    t(lang, `تمام 👍 تبي وقت ثاني؟ قل لي اليوم والوقت اللي يناسبك (مثلاً: الخميس العصر).`, `No problem 👍 Which other time would suit you? Tell me the day and time (e.g. Thursday afternoon).`),

  noMore: (lang: Lang) => t(lang, `هذي كل المواعيد المتاحة، أعيد لك الأولى:`, `That's all I have — here are the first ones again:`),

  relaxedNote: (lang: Lang, level: 'wider' | 'anytime') =>
    level === 'wider'
      ? t(lang, `ما لقيت مواعيد بالضبط في هالفترة، بس هذي أقرب المتاحة:`, `I couldn't find times in that exact period, but these are the nearest:`)
      : t(lang, `ما لقيت مواعيد في الوقت اللي طلبته، بس عندي هذي في أوقات ثانية:`, `Nothing at the time you asked for, but I have these at other times:`),

  confirmPolicyLines: (lang: Lang, p: PolicyRules): string[] => {
    const lines: string[] = [];
    if (p.paymentRequired) {
      lines.push(
        t(
          lang,
          `• لازم تدفع خلال ${humanDuration(p.paymentDeadlineMinutes, 'ar')} عشان يتأكد الموعد (أرسل لك الرابط).`,
          `• Payment is required within ${humanDuration(p.paymentDeadlineMinutes)} to confirm (I'll send the link).`,
        ),
      );
    }
    lines.push(
      t(
        lang,
        `• تقدر تلغي أو تغيّر لين قبل ${humanDuration(p.cancelCutoffHours * 60, 'ar')} من الموعد.`,
        `• You can cancel or change it up to ${humanDuration(p.cancelCutoffHours * 60)} before.`,
      ),
    );
    return lines;
  },

  askName: (lang: Lang) =>
    t(lang, `تمام 👌 بس أحتاج اسمك الكريم عشان أسجل الحجز (الاسم الأول والأخير).`, `Almost there 👌 I just need your name for the booking (first and last name).`),

  badName: (lang: Lang) =>
    t(lang, `ما قدرت أقرأ الاسم. اكتب اسمك الأول والأخير بس، مثل: فهد العلي.`, `I couldn't read that as a name. Please send just your first and last name, e.g. Sara Ahmad.`),

  bookedPaymentNext: (lang: Lang) =>
    t(lang, `أبشر! حجزت لك الموعد مبدئياً ✅ وبرسل لك رابط الدفع الحين 👇`, `Done! Your slot is reserved ✅ — sending your payment link now 👇`),

  bookedNoPayment: (lang: Lang) => t(lang, `أبشر! تم حجز موعدك ✅`, `Done! Your appointment is booked ✅`),

  slotTaken: (lang: Lang) =>
    t(lang, `الله يعافيك، هالموعد انحجز قبل شوي 😔 خلني أدور لك على غيره.`, `Sorry, that time was just taken 😔 Let me look for another.`),

  policyViolation: (lang: Lang, code: string, n: number) => {
    switch (code) {
      case 'too_soon':
        return t(lang, `الحجز لازم يكون قبل الموعد بـ${humanDuration(n, 'ar')} على الأقل. اختر وقت أبعد شوي.`, `Bookings need at least ${humanDuration(n)} notice. Please pick a later time.`);
      case 'too_far':
        return t(lang, `نقدر نحجز لين ${humanDuration(n * 1440, 'ar')} قدام بالكثير. اختر تاريخ أقرب.`, `We can book up to ${humanDuration(n * 1440)} ahead. Please pick an earlier date.`);
      case 'past_cutoff':
        return t(
          lang,
          `التغيير أو الإلغاء ممكن لين قبل ${humanDuration(n * 60, 'ar')} من الموعد، وهذا الوقت فات. اكتب «موظف» وأحولك لزميل يساعدك.`,
          `Changes and cancellations are possible up to ${humanDuration(n * 60)} before the visit, and that time has passed. Type "agent" and a colleague will help.`,
        );
      case 'too_many_reschedules':
        return t(lang, `هالموعد انغيّر ${n} مرات، وهذا الحد الأقصى. اكتب «موظف» وأحولك لزميل يساعدك.`, `This booking has already been moved ${n} times, the maximum. Type "agent" and a colleague will help.`);
      default:
        return t(lang, `هالطلب ما تسمح فيه سياسة الحجز. اكتب «موظف» وأحولك لزميل.`, `The booking policy doesn't allow that. Type "agent" and a colleague will help.`);
    }
  },

  noBookings: (lang: Lang) => t(lang, `ما لقيت عندك مواعيد قادمة. تبي تحجز موعد؟`, `I can't find any upcoming appointments for you. Would you like to book one?`),

  bookingLine: (lang: Lang, b: { doctor: string; when: string; branch: string; status: 'confirmed' | 'awaiting' }) =>
    `${b.doctor} · ${b.when} · ${b.branch}${b.status === 'awaiting' ? t(lang, ' (بانتظار الدفع)', ' (awaiting payment)') : ''}`,

  listBookings: (lang: Lang, lines: string[]) => t(lang, `مواعيدك القادمة:\n${numbered(lines)}`, `Your upcoming appointments:\n${numbered(lines)}`),

  pickBooking: (lang: Lang, action: 'cancel' | 'reschedule', lines: string[]) =>
    t(
      lang,
      `أي موعد تبي ${action === 'cancel' ? 'تلغيه' : 'تغيّره'}؟\n${numbered(lines)}`,
      `Which appointment would you like to ${action === 'cancel' ? 'cancel' : 'change'}?\n${numbered(lines)}`,
    ),

  cancelConfirm: (lang: Lang, line: string, refundNote: string) =>
    t(
      lang,
      `بتلغي هالموعد؟\n${line}\n${refundNote}\n\nأأكد الإلغاء؟ (نعم / لا)`,
      `Cancel this appointment?\n${line}\n${refundNote}\n\nConfirm cancellation? (yes / no)`,
    ),

  refundNote: (lang: Lang, percent: number, paid: boolean) =>
    !paid
      ? ''
      : percent >= 100
        ? t(lang, '💰 بيرجع لك المبلغ كامل.', '💰 You will be refunded in full.')
        : percent > 0
          ? t(lang, `💰 بيرجع لك ${percent}% من المبلغ.`, `💰 You will be refunded ${percent}%.`)
          : t(lang, '💰 ما في استرجاع للمبلغ.', '💰 No refund applies.'),

  cancelKept: (lang: Lang) => t(lang, `تمام، خليت موعدك زي ما هو 👍`, `No problem — your appointment stays as it is 👍`),

  cancelDoneNoNotice: (lang: Lang) => t(lang, `تم إلغاء الموعد ✅`, `Your appointment is cancelled ✅`),

  rescheduleDone: (lang: Lang, when: string) => t(lang, `تم تغيير موعدك إلى ${when} ✅`, `Your appointment is moved to ${when} ✅`),

  rescheduleNeedsPayment: (lang: Lang) =>
    t(lang, `حجزت لك الوقت الجديد ✅ وبرسل لك رابط الدفع الحين 👇`, `Your new time is reserved ✅ — sending your payment link now 👇`),

  payNothing: (lang: Lang) => t(lang, `ما عندك حجز بانتظار الدفع حالياً 👍`, `You have no booking waiting for payment right now 👍`),

  payResent: (lang: Lang) => t(lang, `تمام، أرسلت لك رابط الدفع مرة ثانية 👇`, `Sure — sending your payment link again 👇`),

  payExpired: (lang: Lang) => t(lang, `انتهى وقت الدفع لهالحجز وانلغى. تبي نحجز من جديد؟`, `The payment time for that booking has passed and it was released. Shall we book again?`),

  prices: (lang: Lang, lines: { name: string; nameAr: string; priceMinor: number; minutes: number }[]) =>
    t(
      lang,
      `أسعار الكشف عندنا 💳\n${lines.map((l) => `• ${l.nameAr}: ${money(l.priceMinor, lang)} (${l.minutes} دقيقة)`).join('\n')}\n\nتبي أحجز لك موعد؟`,
      `Our consultation prices 💳\n${lines.map((l) => `• ${l.name}: ${money(l.priceMinor, lang)} (${l.minutes} min)`).join('\n')}\n\nWould you like me to book one for you?`,
    ),

  info: (lang: Lang, branches: { nameEn: string; nameAr: string; areaEn?: string; areaAr?: string }[]) =>
    t(
      lang,
      `عيادة د. الجارالله 🏥\nفروعنا:\n${branches.map((b) => `• ${b.nameAr}${b.areaAr ? ` — ${b.areaAr}` : ''}`).join('\n')}\n\nأوقات الدوام تختلف حسب الدكتور، واكتب «أبي موعد» وأعرض لك الأوقات المتاحة مع الأسعار. للاستفسارات الثانية اكتب «موظف».`,
      `Dr. Al Jarallah Clinic 🏥\nOur branches:\n${branches.map((b) => `• ${b.nameEn}${b.areaEn ? ` — ${b.areaEn}` : ''}`).join('\n')}\n\nHours vary by doctor — type "book" and I'll show you the available times and prices. For anything else, type "agent".`,
    ),

  emergency: (lang: Lang) =>
    t(
      lang,
      `⚠️ إذا الحالة طارئة أو خطيرة، اتصل بالطوارئ على 112 أو توجه لأقرب مستشفى فوراً.`,
      `⚠️ If this is an emergency, call 112 or go to the nearest hospital immediately.`,
    ),

  medical: (lang: Lang) =>
    t(
      lang,
      `الله يشافيك 🙏 ما أقدر أعطي رأي طبي هني.`,
      `I hope you feel better soon 🙏 I can't give medical advice here.`,
    ),

  thanks: (lang: Lang) => t(lang, `العفو، حياك الله 🌹 أي خدمة ثانية؟`, `You're welcome 🌹 Anything else I can help with?`),

  restart: (lang: Lang) => t(lang, `تمام، نبدأ من جديد 👍 شلون أقدر أخدمك؟`, `Sure, let's start again 👍 How can I help?`),

  aborted: (lang: Lang) => t(lang, `تمام، ما سويت شي 👍 إذا تبي شي ثاني أنا حاضر.`, `No problem, nothing was changed 👍 I'm here if you need anything.`),

  didNotUnderstand: (lang: Lang, streak: number) =>
    streak <= 1
      ? t(
          lang,
          `سامحني، ما فهمت عليك 🙏 تقدر تكتب مثلاً:\n• «أبي موعد باجر الصبح»\n• «ألغي موعدي»\n• «أبي رابط الدفع»\nأو اكتب «موظف» وأحولك لزميل.`,
          `Sorry, I didn't catch that 🙏 You can write, for example:\n• "I'd like an appointment tomorrow morning"\n• "Cancel my appointment"\n• "Send me the payment link"\nor type "agent" for a colleague.`,
        )
      : t(lang, `يبدو إني ما أقدر أساعدك بهالطلب، بحولك لأحد موظفينا 🙏`, `I don't think I can help with that one — I'll pass you to a team member 🙏`),

  askRepeatChoice: (lang: Lang) => t(lang, `رد برقم من القائمة بس 🙏`, `Please reply with a number from the list 🙏`),

  askYesNo: (lang: Lang) => t(lang, `رد بـ «نعم» أو «لا» 🙏`, `Please reply "yes" or "no" 🙏`),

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
