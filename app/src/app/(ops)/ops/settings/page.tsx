import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/domain/page-header';
import { dataProviderKind, env } from '@/lib/env';
import Link from 'next/link';
import { messagingStatus } from '@/lib/messaging';
import { requireStaff } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const messaging = messagingStatus();
  // Messages admits admin and reception; finance followed this link to "forbidden".
  const { role } = await requireStaff();
  const canOpenMessages = role === 'admin' || role === 'reception';

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Environment and integration configuration for this instance." />

      <Card>
        <CardHeader><CardTitle className="text-base">Environment</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
          <Row label="APP_ENV" value={env.APP_ENV} />
          <Row label="Data source" value={dataProviderKind === 'mock' ? 'Mock (in-memory)' : dataProviderKind === 'database' ? 'Platform database' : 'Live OpenEMR'} />
          <Row label="Writes allowed" value={String(env.ALLOW_WRITES)} />
          <Row label="Payments" value={env.PAYMENTS_PROVIDER} />
          <Row label="OTP mode" value={env.OTP_MODE} />
        </CardContent>
      </Card>

      {dataProviderKind === 'openemr' && (
      <Card>
        <CardHeader><CardTitle className="text-base">OpenEMR connection</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <Row label="Base URL" value={env.OPENEMR_BASE_URL} />
          <Row label="REST API" value={env.OPENEMR_API_URL} />
          <Row label="FHIR API" value={env.OPENEMR_FHIR_URL} />
          <Row label="Grant type" value={env.OPENEMR_GRANT_TYPE} />
          <Row label="Facility ID" value={String(env.OPENEMR_FACILITY_ID)} />
          <Row label="Appointment category ID" value={String(env.OPENEMR_APPOINTMENT_CATEGORY_ID)} />
        </CardContent>
      </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Patient messaging</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
          <Row label="Transport" value={`${messaging.transport}${messaging.ready ? '' : ' (not ready)'}`} />
          <Row label="Detail" value={messaging.detail} />
          <Row label="Scheduled jobs" value={env.CRON_SECRET ? 'Enabled' : 'Disabled (no CRON_SECRET)'} />
          {canOpenMessages && (
            <p className="sm:col-span-2 text-muted-foreground">
              Send a test and see every patient message in <Link className="text-primary underline" href="/ops/messages">Messages</Link>.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">Demo</Badge>
        <p>
          Read-only. Configuration is applied through environment variables — see{' '}
          <code className="rounded bg-muted px-1">.env.local</code> — so a restart is the only way
          these values change.
        </p>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-mono text-xs">{value}</p>
    </div>
  );
}
