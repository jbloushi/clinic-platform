import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/domain/page-header';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { formatMobile } from '@/lib/auth/mobile';
import { formatInClinic } from '@/lib/clinic-time';
import { isLlmConfigured } from '@/lib/llm';
import { isChatwootConfigured } from '@/lib/chatwoot';
import type { Turn } from '@/lib/assistant/session';
import { Simulator } from './simulator';

export const dynamic = 'force-dynamic';

export default async function AssistantPage() {
  const staff = await requireStaff(['admin', 'reception']);
  const sessions = await prisma.assistantSession.findMany({ where: { key: { startsWith: 'cw:' } }, orderBy: { updatedAt: 'desc' }, take: 15 });
  const llm = isLlmConfigured();
  const webhookReady = Boolean(env.CHATWOOT_BOT_WEBHOOK_SECRET);

  return (
    <div className="space-y-6">
      <PageHeader
        title="WhatsApp assistant"
        description="Books, changes and cancels appointments and sends payment links on WhatsApp, in Kuwaiti Arabic and English, using your booking policies. Try it below as a patient; anything it can't handle goes to your team in Chatwoot."
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Status
          label="Assistant"
          ok={env.ASSISTANT_ENABLED === 'true'}
          good="On"
          bad="Switched off (ASSISTANT_ENABLED=false)"
          note="Built-in Arabic and English understanding is always available."
        />
        <Status
          label="Language model (PulseAI)"
          ok={llm}
          good={`On · ${env.LLM_MODEL}`}
          bad="Not set — using built-in rules only"
          note="Helps with unusual phrasing. Set LLM_API_KEY and LLM_MODEL in .env.local."
        />
        <Status
          label="Chatwoot connection"
          ok={isChatwootConfigured() && webhookReady && env.MESSAGING_TRANSPORT === 'chatwoot'}
          good="Receiving WhatsApp messages"
          bad={env.MESSAGING_TRANSPORT !== 'chatwoot' ? 'Messaging is in mock mode' : !webhookReady ? 'Webhook secret missing' : 'Chatwoot settings missing'}
          note={`Webhook: ${env.APP_PUBLIC_URL.replace(/\/$/, '')}/api/chatwoot/webhook?token=<CHATWOOT_BOT_WEBHOOK_SECRET>`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Try the assistant</CardTitle>
          <p className="text-sm text-muted-foreground">
            Talk to it as a patient. It uses the real availability, policies and booking engine, so bookings made here are real bookings for the number you enter. Nothing is sent to WhatsApp.
          </p>
        </CardHeader>
        <CardContent>
          <Simulator canReset={staff.role === 'admin' || staff.role === 'reception'} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent WhatsApp conversations</CardTitle>
        </CardHeader>
        <CardContent>
          {sessions.length === 0 ? (
            <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No WhatsApp conversations handled yet.</p>
          ) : (
            <ul className="divide-y">
              {sessions.map((s) => {
                const turns = (s.history as unknown as Turn[]) ?? [];
                const lastPatient = [...turns].reverse().find((t) => t.role === 'patient');
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link className="font-medium hover:underline" href={`/ops/messages?mobile=${encodeURIComponent(s.mobile)}`}>
                          {formatMobile(s.mobile)}
                        </Link>
                        <Badge variant={s.handedOver ? 'destructive' : 'secondary'}>{s.handedOver ? 'With a person' : s.stage === 'idle' ? 'Idle' : `Assistant · ${s.stage.replace(/_/g, ' ')}`}</Badge>
                        <Badge variant="outline">{s.language.toUpperCase()}</Badge>
                      </div>
                      {lastPatient && (
                        <p className="mt-1 truncate text-xs text-muted-foreground" dir="auto">
                          “{lastPatient.text}”
                        </p>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">{formatInClinic(s.updatedAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Status({ label, ok, good, bad, note }: { label: string; ok: boolean; good: string; bad: string; note: string }) {
  return (
    <Card>
      <CardContent className="space-y-1.5 pt-5 text-sm">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <div className="flex items-center gap-2 font-medium">
          <Badge variant={ok ? 'default' : 'secondary'}>{ok ? 'Ready' : 'Check'}</Badge>
          <span>{ok ? good : bad}</span>
        </div>
        <p className="break-words text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}
