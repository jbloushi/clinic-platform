import { cn } from '@/lib/utils';

/**
 * Static text in both languages, shown according to the page direction
 * (`dir="rtl"` on <html> is set from the language cookie). For shared
 * components that render on the server and the client alike, where reaching
 * for a hook isn't possible — the clinic name, mostly.
 */
export function Bi({ en, ar, className }: { en: string; ar: string; className?: string }) {
  return (
    <>
      <span className={cn('rtl:hidden', className)}>{en}</span>
      <span lang="ar" className={cn('hidden rtl:inline', className)}>
        {ar}
      </span>
    </>
  );
}
