import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { assignTeam, isChatwootConfigured, postPrivateNote, setConversationStatus } from '@/lib/chatwoot';
import { sendPatientMessage, type Language } from '@/lib/messaging';
import { renderMessage } from '@/lib/messaging/catalog';

/**
 * Pass a WhatsApp conversation from the bot to people.
 *
 * The conversation goes to the department's Chatwoot team (Department.
 * chatwootTeamId), or the general reception team (CHATWOOT_DEFAULT_TEAM_ID)
 * when no department applies. With the team's "auto assign" on, Chatwoot picks
 * an available agent. Status flips to `open` so it leaves the bot's pending
 * queue, and a private note tells the agent why they're getting it.
 */
export async function handOverToHumans(input: {
  conversationId?: number;
  mobile: string;
  departmentId?: string | null;
  language: Language;
  /** One line for the agent: what the patient wanted. Never shown to the patient. */
  summary: string;
  /** Deliver the patient-facing line through this instead of the messaging module (assistant / simulator). */
  say?: (text: string) => Promise<void>;
}): Promise<{ teamId: number | null }> {
  const department = input.departmentId
    ? await prisma.department.findUnique({ where: { id: input.departmentId }, select: { nameEn: true, nameAr: true, chatwootTeamId: true } })
    : null;
  const teamId = department?.chatwootTeamId ?? (env.CHATWOOT_DEFAULT_TEAM_ID ? Number(env.CHATWOOT_DEFAULT_TEAM_ID) : null);

  const departmentName = department ? (input.language === 'ar' ? department.nameAr : department.nameEn) : '';
  if (input.say) {
    await input.say(renderMessage('handover', { department: departmentName }, input.language).text);
  } else {
    await sendPatientMessage({
      mobile: input.mobile,
      kind: 'handover',
      language: input.language,
      conversationId: input.conversationId,
      params: { department: departmentName },
    });
  }

  if (env.MESSAGING_TRANSPORT === 'chatwoot' && isChatwootConfigured() && input.conversationId) {
    const id = input.conversationId;
    try {
      if (teamId) await assignTeam(id, teamId);
      await setConversationStatus(id, 'open');
      await postPrivateNote(id, `🤖→👤 Handed over by the booking assistant${department ? ` (${department.nameEn})` : ''}.\n${input.summary}`);
    } catch (error) {
      console.error('[handover] Chatwoot update failed:', error);
    }
  }
  return { teamId };
}
