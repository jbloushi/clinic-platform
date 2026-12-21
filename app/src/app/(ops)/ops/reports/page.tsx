import { StubPage } from '@/components/domain/stub-page';

export default function Page() {
  return (
    <StubPage
      title="Reports"
      description="Revenue, utilisation and no-show rates."
      detail="Reports aren’t available yet. The overview shows today’s numbers, and Billing lists every payment."
      backHref="/ops"
    />
  );
}
