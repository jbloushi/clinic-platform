'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/lib/i18n/client';
import { PatientLoginForm } from './login-form';
import { StaffLoginForm } from './staff-login-form';

/** One sign-in screen for everyone: patients (mobile + code) and staff (email + password). */
export function LoginTabs({ initialTab }: { initialTab: 'patient' | 'staff' }) {
  const t = useT();
  const [tab, setTab] = useState(initialTab);

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v === 'staff' ? 'staff' : 'patient')} className="w-full max-w-md">
      <TabsList className="mb-4 grid h-[52px] w-full grid-cols-2">
        <TabsTrigger value="patient" className="h-11">{t('login.tabPatient')}</TabsTrigger>
        <TabsTrigger value="staff" className="h-11">{t('login.tabStaff')}</TabsTrigger>
      </TabsList>
      <TabsContent value="patient">
        <PatientLoginForm />
      </TabsContent>
      <TabsContent value="staff">
        <StaffLoginForm />
      </TabsContent>
    </Tabs>
  );
}
