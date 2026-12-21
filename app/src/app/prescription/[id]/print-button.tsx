'use client';

import { Button } from '@/components/ui/button';

export function PrintButton() {
  return (
    <Button type="button" className="min-h-[44px] print:hidden" onClick={() => window.print()}>
      Print prescription
    </Button>
  );
}
