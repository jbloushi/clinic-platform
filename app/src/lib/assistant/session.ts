import type { AssistantSession, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import type { DayKey } from '@/lib/clinic-time';
import type { Expecting, TimeOfDay } from './parser';
import type { MenuState } from './menu';
import type { SlotOption } from './search';

/** What the assistant is waiting for, so "2" or "yes" can be understood. */
export type Stage =
  | 'idle'
  | 'menu'
  | 'ask_branch'
  | 'ask_department'
  | 'ask_doctor'
  | 'ask_when'
  | 'offered'
  | 'confirm'
  | 'ask_name'
  | 'pick_booking'
  | 'confirm_cancel';

export type Draft = {
  branchSlug?: string;
  departmentSlug?: string;
  doctorUuid?: string;
  serviceId?: string;
  dateFrom?: DayKey;
  dateTo?: DayKey;
  anyDate?: boolean;
  timeOfDay?: TimeOfDay;
  time?: string;
  page: number;
};

export type OfferedOption = Pick<SlotOption, 'start' | 'end' | 'doctorUuid' | 'nameVisible' | 'offeringId' | 'departmentId' | 'serviceId' | 'serviceName' | 'serviceNameAr' | 'durationMinutes' | 'priceMinor' | 'allowPatientChoice'> & { doctorName: string; doctorNameAr: string };

export type SessionState = {
  draft: Draft;
  /** What is currently numbered on the patient's screen. */
  options?: OfferedOption[];
  /** Branch / department / doctor choices when those lists are on screen. */
  choices?: string[];
  /** A numbered menu of actions on screen (main menu, "what would you like to change?", …). */
  menu?: MenuState;
  selected?: OfferedOption;
  /** Cancel / reschedule in progress: the bookings listed, and the one chosen. */
  manage?: { action: 'cancel' | 'reschedule'; holds: string[]; holdId?: string };
  /** Reschedule: the booking being moved (set while choosing a new time). */
  rescheduleHoldId?: string;
  lastHoldId?: string;
};

export type Turn = { role: 'patient' | 'assistant'; text: string; at: string };

export const emptyState = (): SessionState => ({ draft: { page: 0 } });

export type Loaded = {
  row: AssistantSession;
  state: SessionState;
  history: Turn[];
  stage: Stage;
};

export async function loadSession(key: string, init: { mobile: string; chatwootConversationId?: number; language: 'ar' | 'en' }): Promise<Loaded> {
  let row = await prisma.assistantSession.findUnique({ where: { key } });
  if (!row) {
    row = await prisma.assistantSession.create({
      data: {
        key,
        mobile: init.mobile,
        chatwootConversationId: init.chatwootConversationId,
        language: init.language,
        state: emptyState() as unknown as Prisma.InputJsonValue,
        history: [],
      },
    });
  }
  return { row, state: (row.state as unknown as SessionState) ?? emptyState(), history: (row.history as unknown as Turn[]) ?? [], stage: row.stage as Stage };
}

export async function saveSession(loaded: Loaded, patch: Partial<Pick<AssistantSession, 'language' | 'handedOver' | 'handedOverAt' | 'lastMessageId' | 'unknownStreak'>> = {}): Promise<void> {
  await prisma.assistantSession.update({
    where: { id: loaded.row.id },
    data: {
      ...patch,
      stage: loaded.stage,
      state: loaded.state as unknown as Prisma.InputJsonValue,
      history: loaded.history.slice(-24) as unknown as Prisma.InputJsonValue,
    },
  });
}

export function expectingFor(stage: Stage): Expecting | undefined {
  switch (stage) {
    case 'ask_branch':
      return 'branch';
    case 'ask_department':
      return 'department';
    case 'ask_when':
      return 'datetime';
    case 'ask_doctor':
      return 'doctor';
    case 'menu':
    case 'offered':
    case 'pick_booking':
      return 'option';
    case 'confirm':
    case 'confirm_cancel':
      return 'yesno';
    case 'ask_name':
      return 'name';
    default:
      return undefined;
  }
}
