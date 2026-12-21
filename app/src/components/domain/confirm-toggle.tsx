'use client';

import { useState, useTransition } from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/**
 * A staff toggle (hide, deactivate, disable) that asks first when it turns
 * something off, and just does it when it turns it back on.
 *
 * One click used to hide a branch from booking or lock out an account, with no
 * warning and no hint of what would change. Switching something off now says
 * what stops working; switching it back on is harmless, so it stays one click.
 */
export function ConfirmToggle({
  action,
  label,
  confirm,
  title,
  description,
  confirmLabel,
  variant = 'ghost',
  disabled,
  buttonTitle,
}: {
  /** The server action that flips the setting. */
  action: () => Promise<void>;
  /** Text on the button, e.g. "Hide". */
  label: string;
  /** Ask first — set when this click turns something off. */
  confirm: boolean;
  title: string;
  /** What will stop working, and what will not be touched. */
  description: string;
  confirmLabel: string;
  variant?: ButtonProps['variant'];
  disabled?: boolean;
  buttonTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!confirm) {
    return (
      <form action={action}>
        <Button type="submit" size="sm" variant={variant} disabled={disabled} title={buttonTitle}>
          {label}
        </Button>
      </form>
    );
  }

  function run() {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        setOpen(false);
      } catch {
        setError('That did not go through. Please try again.');
      }
    });
  }

  return (
    <>
      <Button type="button" size="sm" variant={variant} disabled={disabled} title={buttonTitle} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={run} disabled={pending}>
              {pending ? 'Working…' : confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
