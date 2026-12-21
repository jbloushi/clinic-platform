import { StubPage } from '@/components/domain/stub-page';

export default function Page() {
  return (
    <StubPage
      title="Follow-ups"
      description="Patients who need a follow-up, with one-click rebooking."
      detail="This list isn’t available yet."
      backHref="/doctor"
    />
  );
}
