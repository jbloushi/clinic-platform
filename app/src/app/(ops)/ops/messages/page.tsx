import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageHeader } from '@/components/domain/page-header';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { messagingStatus } from '@/lib/messaging';
import { formatMobile, normalizeMobile } from '@/lib/auth/mobile';
import { formatInClinic } from '@/lib/clinic-time';
import { TestMessageForm } from './test-message-form';

export const dynamic = 'force-dynamic';

const KIND_LABEL: Record<string, string> = {
  otp: 'Login code',
  booking_confirmed: 'Booking confirmed',
  appointment_reminder: 'Appointment reminder',
  payment_link: 'Payment link',
  payment_reminder: 'Payment reminder',
  booking_expired: 'Booking released',
  booking_cancelled: 'Booking cancelled',
  handover: 'Handover to staff',
  bot_reply: 'Assistant reply',
  test: 'Test',
};

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ mobile?: string }> }) {
  const staff = await requireStaff(['admin', 'reception']);
  const { mobile } = await searchParams;
  const filter = mobile ? normalizeMobile(mobile) : undefined;
  const status = messagingStatus();

  const messages = await prisma.outboundMessage.findMany({
    where: filter ? { mobile: filter } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description="Every WhatsApp message the system sends to patients — login codes, confirmations, payment links, reminders and assistant replies — and whether it went out."
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Delivery</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <Info label="Transport" value={status.transport} badge={status.ready ? 'Ready' : 'Not ready'} ok={status.ready} />
            <Info label="Login codes" value={env.OTP_MODE === 'mock' ? 'Mock — fixed demo code' : 'Sent by WhatsApp'} />
            <Info label="Detail" value={status.detail} wide />
            {env.MESSAGING_TRANSPORT === 'chatwoot' && (
              <>
                <Info label="Message mode" value={env.CHATWOOT_MESSAGE_MODE === 'template' ? 'Approved templates (WhatsApp Cloud)' : 'Plain text (Evolution API)'} />
                <Info label="Default handover team" value={env.CHATWOOT_DEFAULT_TEAM_ID || 'Not set'} />
              </>
            )}
          </CardContent>
        </Card>
        {staff.role === 'admin' && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Send a test</CardTitle>
            </CardHeader>
            <CardContent>
              <TestMessageForm />
            </CardContent>
          </Card>
        )}
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{filter ? `Messages to ${formatMobile(filter)}` : 'Latest messages'}</CardTitle>
          <form className="flex gap-2" action="/ops/messages">
            <input name="mobile" defaultValue={mobile ?? ''} placeholder="Filter by mobile" className="h-9 rounded-md border bg-card px-2 text-sm" />
            <button className="h-9 rounded-md border px-3 text-sm hover:bg-muted">Filter</button>
          </form>
        </CardHeader>
        <CardContent>
          {messages.length === 0 ? (
            <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No messages yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">When</TableHead>
                  <TableHead className="w-36">To</TableHead>
                  <TableHead className="w-44">Type</TableHead>
                  <TableHead className="min-w-[320px]">Message</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {messages.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatInClinic(m.createdAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      <a className="hover:underline" href={`/ops/messages?mobile=${encodeURIComponent(m.mobile)}`}>
                        {formatMobile(m.mobile)}
                      </a>
                    </TableCell>
                    <TableCell className="text-xs">
                      {KIND_LABEL[m.kind] ?? m.kind} <span className="text-muted-foreground">· {m.language.toUpperCase()}</span>
                    </TableCell>
                    <TableCell className="min-w-[320px]">
                      <p className="max-w-xl whitespace-pre-line text-xs leading-relaxed" dir={m.language === 'ar' ? 'rtl' : 'ltr'}>
                        {m.body}
                      </p>
                      {m.error && <p className="mt-1 text-xs text-red-600">{m.error}</p>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.status === 'failed' ? 'destructive' : m.status === 'sent' ? 'default' : 'secondary'}>
                        {m.status === 'mocked' ? 'Mock' : m.status === 'sent' ? 'Sent' : 'Failed'}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Info({ label, value, badge, ok, wide }: { label: string; value: string; badge?: string; ok?: boolean; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-0.5 flex items-center gap-2 font-medium">
        {value}
        {badge && <Badge variant={ok ? 'default' : 'destructive'}>{badge}</Badge>}
      </div>
    </div>
  );
}
