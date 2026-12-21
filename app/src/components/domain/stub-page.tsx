import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/domain/page-header';
import { EmptyState } from '@/components/domain/states';

/**
 * A page for something that isn't built yet. The menu marks these "Soon", and
 * the page says plainly what exists today and where, instead of a dead end.
 */
export function StubPage({
  title,
  description,
  detail,
  backHref,
}: {
  title: string;
  description?: string;
  /** What is available today, in plain words. */
  detail?: string;
  /** Where to go instead — the portal's overview. */
  backHref: string;
}) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      <Card>
        <CardContent className="p-0">
          <EmptyState
            title="Coming soon"
            description={detail ?? 'This screen is not available yet.'}
            action={
              <Button asChild variant="outline" size="sm">
                <Link href={backHref}>Back to overview</Link>
              </Button>
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
