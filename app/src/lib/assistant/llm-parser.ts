import { z } from 'zod';
import { weekdayOfDayKey, addDays, type DayKey } from '@/lib/clinic-time';
import { chatCompletion, extractJson, isLlmConfigured } from '@/lib/llm';
import type { Catalog, Change, Expecting, Intent, Parsed, TimeOfDay } from './parser';

/**
 * Second opinion from the language model for messages the rules couldn't
 * place ("عندي موعد المنظار الاسبوع الي فات وابي اعيده"). The model returns a
 * small JSON object; everything in it is validated against the real catalogue
 * and calendar before it is used, so a wrong guess can't invent a doctor, a
 * branch, or a date in the past.
 */

const INTENTS: Intent[] = ['book', 'reschedule', 'cancel', 'list', 'pay', 'handover', 'emergency', 'medical', 'info', 'restart', 'more', 'thanks', 'greeting', 'menu', 'unknown'];
const CHANGES: Change[] = ['doctor', 'time', 'branch', 'department'];

const replySchema = z.object({
  intent: z.string().optional(),
  branch: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
  doctor: z.string().nullable().optional(),
  date_from: z.string().nullable().optional(),
  date_to: z.string().nullable().optional(),
  time_of_day: z.string().nullable().optional(),
  time: z.string().nullable().optional(),
  option: z.number().nullable().optional(),
  yes: z.boolean().nullable().optional(),
  no: z.boolean().nullable().optional(),
  change: z.string().nullable().optional(),
  any_doctor: z.boolean().nullable().optional(),
});

export function buildPrompt(catalog: Catalog, today: DayKey, expecting?: Expecting, recent: string[] = []): string {
  const dow = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdayOfDayKey(today)];
  return [
    'You read one WhatsApp message to a clinic in Kuwait and return JSON. You never answer the patient.',
    'The message may be Kuwaiti/Gulf Arabic dialect, Modern Arabic, English, or Arabic in Latin letters (e.g. "abi maw3ed bukra").',
    'Kuwaiti words: ابي/ابغى/ودي/بغيت = I want; ثاني/غير = another/different; شلونك = how are you; ما يفرق = doesn\'t matter; باجر/بكرة = tomorrow; عقب باجر = day after tomorrow; الحين = now; شنو = what; وين = where; زين = OK/good; الصبح = morning; الظهر = noon; العصر = afternoon; بعد المغرب/الليل = evening.',
    `Today is ${dow} ${today} (Kuwait). The clinic week is Sunday–Thursday; Friday and Saturday are closed.`,
    '',
    `Branches (use the slug): ${catalog.branches.map((b) => `${b.slug} = ${b.nameEn} / ${b.nameAr}`).join('; ')}`,
    `Departments (use the slug): ${catalog.departments.map((d) => `${d.slug} = ${d.nameEn} / ${d.nameAr}`).join('; ')}`,
    `Doctors (use the id): ${catalog.doctors.map((d) => `${d.id} = Dr ${d.firstName} ${d.lastName}`).join('; ')}`,
    expecting ? `The assistant just asked the patient for: ${expecting}.` : '',
    recent.length ? `Recent conversation:\n${recent.join('\n')}` : '',
    '',
    'Return ONLY a JSON object with these keys (null when not mentioned):',
    `{"intent": one of ${INTENTS.join('|')}, "branch": slug, "department": slug, "doctor": id, "date_from": "YYYY-MM-DD", "date_to": "YYYY-MM-DD", "time_of_day": "morning|noon|afternoon|evening", "time": "HH:MM" 24h, "option": number chosen from a list, "yes": boolean, "no": boolean, "change": "doctor|time|branch|department" when the patient wants a different one of these for the booking being made, "any_doctor": true when any doctor is fine}`,
    'Intent "menu" = wants the list of options / main menu. "دكتور ثاني" / "another doctor" is change=doctor (not option 2).',
    'Rules: intent "medical" = a health question or symptom with no wish to book; "emergency" = urgent danger; "handover" = wants a person. Do not invent a doctor or department that is not listed. If unsure, use null.',
  ]
    .filter(Boolean)
    .join('\n');
}

const dayOk = (v: string | null | undefined, today: DayKey): v is DayKey =>
  Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= today && v <= addDays(today, 180));

/** Ask the model; returns only fields that survive validation, or null if unavailable/unparseable. */
export async function llmParse(text: string, opts: { catalog: Catalog; today: DayKey; expecting?: Expecting; recent?: string[] }): Promise<Partial<Parsed> | null> {
  if (!isLlmConfigured()) return null;
  try {
    const raw = await chatCompletion(
      [
        { role: 'system', content: buildPrompt(opts.catalog, opts.today, opts.expecting, opts.recent) },
        { role: 'user', content: text.slice(0, 600) },
      ],
      { maxTokens: 300 },
    );
    return validateLlmReply(extractJson(raw), opts.catalog, opts.today);
  } catch (error) {
    console.error('[assistant] LLM unavailable, using rules only:', error instanceof Error ? error.message : error);
    return null;
  }
}

export function validateLlmReply(json: unknown, catalog: Catalog, today: DayKey): Partial<Parsed> | null {
  const parsed = replySchema.safeParse(json);
  if (!parsed.success) return null;
  const r = parsed.data;
  const out: Partial<Parsed> = { source: 'llm' };
  if (r.intent && (INTENTS as string[]).includes(r.intent)) out.intent = r.intent as Intent;
  if (r.branch && catalog.branches.some((b) => b.slug === r.branch)) out.branch = r.branch;
  if (r.department && catalog.departments.some((d) => d.slug === r.department)) out.department = r.department;
  if (r.doctor && catalog.doctors.some((d) => d.id === r.doctor)) out.doctor = r.doctor;
  if (dayOk(r.date_from, today)) {
    out.dateFrom = r.date_from;
    out.dateTo = dayOk(r.date_to, today) && r.date_to! >= r.date_from ? r.date_to! : r.date_from;
  }
  if (r.time_of_day && ['morning', 'noon', 'afternoon', 'evening'].includes(r.time_of_day)) out.timeOfDay = r.time_of_day as TimeOfDay;
  if (r.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) out.time = r.time;
  if (typeof r.option === 'number' && r.option >= 1 && r.option <= 9) out.option = r.option;
  if (r.yes) out.yes = true;
  if (r.no) out.no = true;
  if (r.change && (CHANGES as string[]).includes(r.change)) out.change = r.change as Change;
  if (r.any_doctor) out.anyDoctor = true;
  return out;
}

/** Rules win; the model fills what they left empty (and the intent when the rules had none). */
export function mergeParsed(rules: Parsed, llm: Partial<Parsed> | null): Parsed {
  if (!llm) return rules;
  const merged: Parsed = { ...rules };
  if (rules.intent === 'unknown' && llm.intent) merged.intent = llm.intent;
  for (const key of ['branch', 'department', 'doctor', 'dateFrom', 'dateTo', 'timeOfDay', 'time', 'option', 'change', 'anyDoctor'] as const) {
    if (merged[key] === undefined && llm[key] !== undefined) (merged as Record<string, unknown>)[key] = llm[key];
  }
  if (!rules.yes && !rules.no) {
    merged.yes = Boolean(llm.yes);
    merged.no = Boolean(llm.no);
  }
  merged.source = 'llm';
  return merged;
}
