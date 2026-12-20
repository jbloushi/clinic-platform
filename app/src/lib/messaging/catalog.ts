/**
 * Every patient message, in Arabic (Kuwaiti-friendly, the default) and
 * English. `text` is what goes out in plain-text mode (Evolution API) and what
 * staff see in the log; `templateParams` are the positional body variables
 * {{1}}, {{2}}… for the matching approved WhatsApp template (Meta / WhatsApp
 * Cloud). Keep the parameter ORDER in sync with the templates registered with
 * Meta — docs/MESSAGING_SETUP.md lists them.
 */

export type Language = 'ar' | 'en';

export const CLINIC_NAME_EN = 'Dr. Al Jarallah Clinic';
export const CLINIC_NAME_AR = 'عيادة د. الجارالله';

export type MessageParams = {
  otp: { code: string };
  booking_confirmed: { patientName: string; doctorName: string; when: string; branchName: string; reference: string };
  appointment_reminder: { patientName: string; doctorName: string; when: string; branchName: string };
  payment_link: { patientName: string; doctorName: string; when: string; branchName: string; amount: string; link: string; deadline: string };
  payment_reminder: { patientName: string; amount: string; link: string; deadline: string };
  booking_expired: { patientName: string; doctorName: string; when: string };
  booking_cancelled: { patientName: string; doctorName: string; when: string; refund: string };
  handover: { department: string };
  /** Free text written by the WhatsApp assistant (always a reply inside an open conversation). */
  bot_reply: { text: string };
  test: { sentBy: string };
};

export type MessageKind = keyof MessageParams;

type Rendered = { text: string; templateParams: string[] };

const render: { [K in MessageKind]: (p: MessageParams[K], lang: Language) => Rendered } = {
  otp: ({ code }, lang) => ({
    text:
      lang === 'ar'
        ? `رمز التحقق من ${CLINIC_NAME_AR}: ${code}\nصالح لمدة ١٠ دقايق. لا تعطيه لأحد.`
        : `Your ${CLINIC_NAME_EN} verification code is ${code}. It is valid for 10 minutes. Do not share it with anyone.`,
    templateParams: [code],
  }),

  booking_confirmed: (p, lang) => ({
    text:
      lang === 'ar'
        ? `هلا ${p.patientName} 👋\nتم تأكيد موعدك ✅\n👨‍⚕️ ${p.doctorName}\n🗓️ ${p.when}\n📍 ${p.branchName}\nرقم الحجز: ${p.reference}\nيرجى إحضار البطاقة المدنية والحضور قبل الموعد بـ١٠ دقايق.`
        : `Hi ${p.patientName} 👋\nYour appointment is confirmed ✅\n👨‍⚕️ ${p.doctorName}\n🗓️ ${p.when}\n📍 ${p.branchName}\nReference: ${p.reference}\nPlease bring your Civil ID and arrive 10 minutes early.`,
    templateParams: [p.patientName, p.doctorName, p.when, p.branchName, p.reference],
  }),

  appointment_reminder: (p, lang) => ({
    text:
      lang === 'ar'
        ? `هلا ${p.patientName}، نذكرك بموعدك مع ${p.doctorName}\n🗓️ ${p.when}\n📍 ${p.branchName}\nإذا تبي تغيّر أو تلغي، رد على هالرسالة.`
        : `Hi ${p.patientName}, a reminder of your appointment with ${p.doctorName}\n🗓️ ${p.when}\n📍 ${p.branchName}\nReply to this message if you need to change or cancel.`,
    templateParams: [p.patientName, p.doctorName, p.when, p.branchName],
  }),

  payment_link: (p, lang) => ({
    text:
      lang === 'ar'
        ? `هلا ${p.patientName}، حجزنا لك الموعد مبدئياً:\n👨‍⚕️ ${p.doctorName}\n🗓️ ${p.when}\n📍 ${p.branchName}\n💳 المبلغ: ${p.amount}\n\nعشان يتأكد الموعد لازم تدفع قبل ${p.deadline} من هالرابط:\n${p.link}\n\nإذا ما تم الدفع قبل هالوقت ينلغى الحجز تلقائياً.`
        : `Hi ${p.patientName}, we've reserved your appointment:\n👨‍⚕️ ${p.doctorName}\n🗓️ ${p.when}\n📍 ${p.branchName}\n💳 Amount: ${p.amount}\n\nTo confirm it, please pay before ${p.deadline} using this link:\n${p.link}\n\nIf payment isn't received by then, the booking is released automatically.`,
    templateParams: [p.patientName, p.doctorName, p.when, p.branchName, p.amount, p.deadline, p.link],
  }),

  payment_reminder: (p, lang) => ({
    text:
      lang === 'ar'
        ? `تذكير ⏰ ${p.patientName}، موعدك ما تأكد للحين. ادفع ${p.amount} قبل ${p.deadline} عشان ما ينلغى:\n${p.link}`
        : `Reminder ⏰ ${p.patientName}, your appointment isn't confirmed yet. Please pay ${p.amount} before ${p.deadline} so it isn't released:\n${p.link}`,
    templateParams: [p.patientName, p.amount, p.deadline, p.link],
  }),

  booking_expired: (p, lang) => ({
    text:
      lang === 'ar'
        ? `${p.patientName}، للأسف انلغى الحجز المبدئي مع ${p.doctorName} (${p.when}) لأن الدفع ما وصل في الوقت. تقدر تحجز من جديد بأي وقت، رد علينا هني.`
        : `${p.patientName}, your provisional booking with ${p.doctorName} (${p.when}) was released because payment wasn't received in time. You're welcome to book again — just reply here.`,
    templateParams: [p.patientName, p.doctorName, p.when],
  }),

  booking_cancelled: (p, lang) => ({
    text:
      lang === 'ar'
        ? `${p.patientName}، تم إلغاء موعدك مع ${p.doctorName} (${p.when}).${p.refund ? `\n${p.refund}` : ''}`
        : `${p.patientName}, your appointment with ${p.doctorName} (${p.when}) has been cancelled.${p.refund ? `\n${p.refund}` : ''}`,
    templateParams: [p.patientName, p.doctorName, p.when, p.refund || '-'],
  }),

  handover: ({ department }, lang) => ({
    text:
      lang === 'ar'
        ? `أكيد 🙏 حوّلتك لأحد موظفينا${department ? ` في ${department}` : ''}، بيرد عليك بأقرب وقت.`
        : `Of course 🙏 I've passed you to one of our team${department ? ` in ${department}` : ''}. They'll reply shortly.`,
    templateParams: [department],
  }),

  bot_reply: ({ text }) => ({ text, templateParams: [text] }),

  test: ({ sentBy }, lang) => ({
    text: lang === 'ar' ? `رسالة تجربة من ${CLINIC_NAME_AR} ✅ (${sentBy})` : `Test message from ${CLINIC_NAME_EN} ✅ (${sentBy})`,
    templateParams: [sentBy],
  }),
};

export function renderMessage<K extends MessageKind>(kind: K, params: MessageParams[K], lang: Language): Rendered {
  return render[kind](params, lang);
}
