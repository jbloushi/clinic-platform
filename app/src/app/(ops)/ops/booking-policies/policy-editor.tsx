'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { POLICY_FIELDS, humanDuration, type EffectivePolicy, type PolicyField, type PolicyRules } from '@/lib/booking/policy-rules';

export type Target = { id: string; name: string };
type OverrideScope = 'BRANCH' | 'DEPARTMENT' | 'SERVICE';
export type OverrideView = {
  id: string;
  scope: OverrideScope;
  scopeId: string;
  targetName: string;
  active: boolean;
  note: string | null;
  fields: Partial<PolicyRules>;
};

const SCOPE_LABEL: Record<OverrideScope | 'CLINIC' | 'DEFAULT', string> = {
  BRANCH: 'Branch',
  DEPARTMENT: 'Department',
  SERVICE: 'Service',
  CLINIC: 'Clinic default',
  DEFAULT: 'Built-in default',
};
const GROUPS = ['Booking window', 'Payment', 'Approvals', 'Changes & refunds', 'Reminders'] as const;

/** Readable value for summaries: "2 hours", "On", "30 min, 90 min". */
export function formatRule(key: PolicyField, value: unknown): string {
  const meta = POLICY_FIELDS.find((f) => f.key === key)!;
  if (value === null || value === undefined) return '—';
  switch (meta.kind) {
    case 'boolean':
      return value ? 'Yes' : 'No';
    case 'minutes':
      return humanDuration(Number(value));
    case 'hours':
      return key === 'appointmentReminderHours' && Number(value) === 0 ? 'Off' : `${humanDuration(Number(value) * 60)} before`;
    case 'days':
      return humanDuration(Number(value) * 1440);
    case 'percent':
      return `${value}%`;
    case 'count':
      return String(value);
    case 'minutesList':
      return (value as number[]).length ? (value as number[]).map((m) => humanDuration(m)).join(', ') : 'None';
  }
}

export function PolicyEditor({
  clinic,
  defaults,
  overrides,
  targets,
  canEdit,
}: {
  clinic: PolicyRules;
  defaults: PolicyRules;
  overrides: OverrideView[];
  targets: Record<OverrideScope, Target[]>;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<PolicyRules>(clinic);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [dialog, setDialog] = useState<{ mode: 'create' } | { mode: 'edit'; override: OverrideView } | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(clinic);

  async function saveClinic() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/booking-policies', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setMessage(res.ok ? { kind: 'ok', text: 'Clinic defaults saved.' } : { kind: 'error', text: 'Could not save — check the highlighted values.' });
      if (res.ok) router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function act(override: OverrideView, action: 'toggle' | 'delete') {
    if (action === 'delete' && !window.confirm(`Remove the ${SCOPE_LABEL[override.scope].toLowerCase()} override for ${override.targetName}? It will follow the broader rules again.`)) return;
    const res = await fetch(`/api/booking-policies/${override.id}`, {
      method: action === 'delete' ? 'DELETE' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: action === 'delete' ? undefined : JSON.stringify({ active: !override.active }),
    });
    if (res.ok) router.refresh();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Clinic defaults</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">Apply everywhere unless an override below says otherwise.</p>
          </div>
          {canEdit && (
            <div className="flex items-center gap-2">
              {dirty && (
                <Button variant="ghost" size="sm" onClick={() => setForm(clinic)}>
                  Undo changes
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setForm(defaults)} title="Reset the form to the recommended defaults (not saved until you click Save)">
                Recommended values
              </Button>
              <Button size="sm" onClick={saveClinic} disabled={saving || !dirty}>
                {saving ? 'Saving…' : 'Save defaults'}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-6">
          {GROUPS.map((group) => (
            <section key={group} className="space-y-3 border-t pt-5 first:border-t-0 first:pt-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {POLICY_FIELDS.filter((f) => f.group === group).map((field) => (
                  <RuleInput
                    key={field.key}
                    field={field.key}
                    value={form[field.key]}
                    disabled={!canEdit}
                    onChange={(v) => setForm((p) => ({ ...p, [field.key]: v }))}
                  />
                ))}
              </div>
            </section>
          ))}
          {message && (
            <p role="status" className={message.kind === 'ok' ? 'text-sm text-emerald-700' : 'text-sm text-red-600'}>
              {message.text}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Overrides</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Most specific wins: service, then department, then branch, then clinic default. Only the rules you tick are changed.
            </p>
          </div>
          {canEdit && (
            <Button size="sm" onClick={() => setDialog({ mode: 'create' })}>
              <Plus className="me-1.5 h-4 w-4" /> Add override
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {overrides.length === 0 ? (
            <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
              No overrides — every booking follows the clinic defaults.
            </p>
          ) : (
            <ul className="divide-y">
              {overrides.map((o) => (
                <li key={o.id} className="flex flex-wrap items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{SCOPE_LABEL[o.scope]}</Badge>
                      <span className="font-medium">{o.targetName}</span>
                      {!o.active && <Badge variant="secondary">Paused</Badge>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {Object.entries(o.fields).map(([k, v]) => (
                        <span key={k} className="rounded bg-muted px-2 py-0.5 text-xs">
                          {POLICY_FIELDS.find((f) => f.key === k)?.label}: <b>{formatRule(k as PolicyField, v)}</b>
                        </span>
                      ))}
                      {Object.keys(o.fields).length === 0 && <span className="text-xs text-muted-foreground">No rules changed yet</span>}
                    </div>
                    {o.note && <p className="mt-1 text-xs text-muted-foreground">{o.note}</p>}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setDialog({ mode: 'edit', override: o })} aria-label="Edit override">
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => act(o, 'toggle')} aria-label={o.active ? 'Pause override' : 'Resume override'}>
                        {o.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => act(o, 'delete')} aria-label="Delete override">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <PolicyChecker targets={targets} />

      {dialog && (
        <OverrideDialog
          key={dialog.mode === 'edit' ? dialog.override.id : 'new'}
          initial={dialog.mode === 'edit' ? dialog.override : null}
          clinic={clinic}
          targets={targets}
          taken={overrides}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- */

const MINUTE_UNITS = [
  { label: 'minutes', factor: 1 },
  { label: 'hours', factor: 60 },
  { label: 'days', factor: 1440 },
];

function bestUnit(minutes: number) {
  if (minutes > 0 && minutes % 1440 === 0) return MINUTE_UNITS[2];
  if (minutes > 0 && minutes % 60 === 0) return MINUTE_UNITS[1];
  return MINUTE_UNITS[0];
}

function RuleInput({
  field,
  value,
  onChange,
  disabled,
  idPrefix = 'rule',
  compact = false,
}: {
  field: PolicyField;
  value: unknown;
  onChange: (v: unknown) => void;
  disabled?: boolean;
  /** Keeps element ids unique when the same field appears in the page and the dialog. */
  idPrefix?: string;
  /** Inside the override dialog the checkbox already names the field. */
  compact?: boolean;
}) {
  const meta = POLICY_FIELDS.find((f) => f.key === field)!;
  const id = `${idPrefix}-${field}`;
  const [unit, setUnit] = useState(() => bestUnit(Number(value) || 0));
  const [listText, setListText] = useState(() => (Array.isArray(value) ? value.join(', ') : ''));

  let control: React.ReactNode;
  if (meta.kind === 'boolean') {
    control = (
      <label className="flex h-10 items-center gap-2 text-sm">
        <input id={id} type="checkbox" className="h-4 w-4" checked={Boolean(value)} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {value ? 'Yes' : 'No'}
      </label>
    );
  } else if (meta.kind === 'minutes') {
    control = (
      <div className="flex gap-2">
        <Input
          id={id}
          aria-label={meta.label}
          type="number"
          min={0}
          disabled={disabled}
          value={Number(value) / unit.factor}
          onChange={(e) => onChange(Math.round(Number(e.target.value) * unit.factor))}
        />
        <select
          aria-label={`${meta.label} unit`}
          className="h-10 rounded-md border bg-card px-2 text-sm"
          disabled={disabled}
          value={unit.label}
          onChange={(e) => setUnit(MINUTE_UNITS.find((u) => u.label === e.target.value)!)}
        >
          {MINUTE_UNITS.map((u) => (
            <option key={u.label}>{u.label}</option>
          ))}
        </select>
      </div>
    );
  } else if (meta.kind === 'minutesList') {
    control = (
      <Input
        id={id}
        disabled={disabled}
        value={listText}
        placeholder="e.g. 30, 90"
        onChange={(e) => {
          setListText(e.target.value);
          onChange(
            e.target.value
              .split(/[,\s،]+/)
              .map((x) => Number(x))
              .filter((n) => Number.isFinite(n) && n > 0),
          );
        }}
      />
    );
  } else {
    const suffix = { hours: 'hours before', days: 'days', percent: '%', count: 'times' }[meta.kind as 'hours'];
    control = (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          min={meta.min}
          max={meta.max}
          disabled={disabled}
          value={Number(value)}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="shrink-0 text-sm text-muted-foreground">{suffix}</span>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {compact ? null : <Label htmlFor={id}>{meta.label}</Label>}
      {control}
      <p className="text-xs text-muted-foreground">
        {meta.help}
        {meta.kind === 'minutesList' && ' Minutes after booking.'}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------------- */

function OverrideDialog({
  initial,
  clinic,
  targets,
  taken,
  onClose,
  onSaved,
}: {
  initial: OverrideView | null;
  clinic: PolicyRules;
  targets: Record<OverrideScope, Target[]>;
  taken: OverrideView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [scope, setScope] = useState<OverrideScope>(initial?.scope ?? 'BRANCH');
  const [scopeId, setScopeId] = useState(initial?.scopeId ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [values, setValues] = useState<Partial<PolicyRules>>(initial?.fields ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const available = useMemo(
    () => targets[scope].filter((t) => t.id === initial?.scopeId || !taken.some((o) => o.scope === scope && o.scopeId === t.id)),
    [targets, scope, taken, initial],
  );

  function toggle(field: PolicyField, on: boolean) {
    setValues((prev) => {
      const next = { ...prev };
      if (on) (next as Record<string, unknown>)[field] = clinic[field];
      else delete (next as Record<string, unknown>)[field];
      return next;
    });
  }

  async function save() {
    if (!initial && !scopeId) {
      setError('Choose which ' + SCOPE_LABEL[scope].toLowerCase() + ' this applies to.');
      return;
    }
    setSaving(true);
    setError(null);
    // Unticked fields are sent as null so an edit can return a rule to "inherit".
    const fields = Object.fromEntries(POLICY_FIELDS.map((f) => [f.key, f.key in values ? (values as Record<string, unknown>)[f.key] : null]));
    const res = await fetch(initial ? `/api/booking-policies/${initial.id}` : '/api/booking-policies', {
      method: initial ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(initial ? { ...fields, note: note || null } : { ...fields, scope, scopeId, note: note || undefined }),
    });
    setSaving(false);
    if (res.ok) return onSaved();
    const data = await res.json().catch(() => ({}));
    setError(data.error === 'override_exists' ? 'That one already has an override — edit it instead.' : 'Could not save — check the values.');
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? `Edit override · ${initial.targetName}` : 'Add override'}</DialogTitle>
        </DialogHeader>

        {!initial && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ov-scope">Applies to a</Label>
              <select
                id="ov-scope"
                className="h-10 w-full rounded-md border bg-card px-2 text-sm"
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value as OverrideScope);
                  setScopeId('');
                }}
              >
                <option value="BRANCH">Branch</option>
                <option value="DEPARTMENT">Department</option>
                <option value="SERVICE">Service</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ov-target">{SCOPE_LABEL[scope]}</Label>
              <select id="ov-target" className="h-10 w-full rounded-md border bg-card px-2 text-sm" value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                <option value="">Choose…</option>
                {available.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <p className="text-sm text-muted-foreground">Tick only the rules that should differ. Everything else keeps following the broader rules.</p>
        <div className="space-y-2">
          {POLICY_FIELDS.map((field) => {
            const on = field.key in values;
            return (
              <div key={field.key} className={on ? 'rounded-md border border-primary/40 bg-primary/5 p-3' : 'rounded-md border p-3'}>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="h-4 w-4" checked={on} onChange={(e) => toggle(field.key, e.target.checked)} />
                  {field.label}
                  {!on && <span className="font-normal text-muted-foreground">— uses {formatRule(field.key, clinic[field.key])} from the clinic default</span>}
                </label>
                {on && (
                  <div className="mt-2">
                    <RuleInput
                      idPrefix="override"
                      compact
                      field={field.key}
                      value={(values as Record<string, unknown>)[field.key]}
                      onChange={(v) => setValues((p) => ({ ...p, [field.key]: v }))}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ov-note">Note for staff (optional)</Label>
          <Input id="ov-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this differs, e.g. surgery consults need 48h notice" />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save override'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------------- */

function PolicyChecker({ targets }: { targets: Record<OverrideScope, Target[]> }) {
  const [ctx, setCtx] = useState({ branchId: '', departmentId: '', serviceId: '' });
  const [result, setResult] = useState<{ policy: EffectivePolicy; summary: { en: string[]; ar: string[] } } | null>(null);

  async function check(next: typeof ctx) {
    setCtx(next);
    const res = await fetch(`/api/booking-policies/preview?${new URLSearchParams(next)}`);
    if (res.ok) setResult(await res.json());
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Check a booking</CardTitle>
        <p className="text-sm text-muted-foreground">See exactly which rules apply to a booking, where each comes from, and what patients are told.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ['branchId', 'Branch', targets.BRANCH],
              ['departmentId', 'Department', targets.DEPARTMENT],
              ['serviceId', 'Service', targets.SERVICE],
            ] as const
          ).map(([key, label, list]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`chk-${key}`}>{label}</Label>
              <select id={`chk-${key}`} className="h-10 w-full rounded-md border bg-card px-2 text-sm" value={ctx[key]} onChange={(e) => check({ ...ctx, [key]: e.target.value })}>
                <option value="">Any</option>
                {list.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {result ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {POLICY_FIELDS.map((f) => (
                  <tr key={f.key}>
                    <td className="py-1.5 pe-3 text-muted-foreground">{f.label}</td>
                    <td className="py-1.5 pe-3 font-medium">{formatRule(f.key, result.policy[f.key])}</td>
                    <td className="py-1.5 text-end">
                      <Badge variant={result.policy.sources[f.key] === 'CLINIC' ? 'secondary' : 'default'}>{SCOPE_LABEL[result.policy.sources[f.key]]}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-3 text-sm">
              <div className="rounded-md bg-muted p-3">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Patients read (English)</p>
                <ul className="list-disc space-y-1 ps-4">{result.summary.en.map((l) => <li key={l}>{l}</li>)}</ul>
              </div>
              <div className="rounded-md bg-muted p-3" dir="rtl" lang="ar">
                <p className="mb-1 text-xs font-semibold text-muted-foreground">يقرأ المراجع (عربي)</p>
                <ul className="list-disc space-y-1 pe-4">{result.summary.ar.map((l) => <li key={l}>{l}</li>)}</ul>
              </div>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => check(ctx)}>
            Show clinic-wide rules
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
