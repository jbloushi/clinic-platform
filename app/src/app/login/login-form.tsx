'use client';
import { useLocale, useT } from '@/lib/i18n/client';
import { otpErrorMessage } from '@/lib/auth/otp-messages';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function PatientLoginForm() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const returnTo = params.get('returnTo') ?? '/account/appointments';

  const [step, setStep] = useState<'mobile' | 'code'>('mobile');
  const [mobile, setMobile] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/patient/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(otpErrorMessage(data, 'request', locale));
        return;
      }
      setStep('code');
    } finally {
      setLoading(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/patient/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, code, firstName, lastName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(otpErrorMessage(data, 'verify', locale));
        return;
      }
      router.push(returnTo || data.redirect || '/account/appointments');
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  const [demoBefore, demoAfter] = t('login.demo', { code: '\u0000' }).split('\u0000');

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="space-y-3 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Phone className="h-5 w-5" />
        </div>
        <CardTitle asHeading>{step === 'mobile' ? t('login.signIn') : t('login.enterCode')}</CardTitle>
        <CardDescription>
          {step === 'mobile' ? t('login.mobileDesc') : t('login.codeSentTo', { mobile })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {step === 'mobile' ? (
          <form onSubmit={requestOtp} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="mobile">{t('details.mobile')}</Label>
              <Input id="mobile" type="tel" required placeholder="5000 1234" dir="ltr" className="h-11 text-start" value={mobile} onChange={(e) => setMobile(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="fn">{t('login.firstNameNew')}</Label>
                <Input id="fn" className="h-11" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ln">{t('login.lastName')}</Label>
                <Input id="ln" className="h-11" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? t('login.sending') : t('login.sendCode')}
            </Button>
            <p className="pt-1 text-center text-xs text-muted-foreground">
              {demoBefore}<code className="rounded bg-muted px-1">123456</code>{demoAfter}
            </p>
          </form>
        ) : (
          <form onSubmit={verifyOtp} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="code">{t('details.code')}</Label>
              <Input
                id="code"
                inputMode="numeric"
                maxLength={6}
                pattern="\d{6}"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="h-12 text-center text-2xl tracking-[0.5em]"
              />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? t('details.verifying') : t('login.verify')}
            </Button>
            <Button type="button" variant="ghost" size="lg" className="w-full" onClick={() => setStep('mobile')}>
              {t('login.differentNumber')}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
