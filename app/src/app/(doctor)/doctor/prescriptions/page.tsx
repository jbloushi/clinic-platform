import { StubPage } from '@/components/domain/stub-page';

export default function Page() {
  return (
    <StubPage
      title="Prescriptions"
      description="Prescriptions you have issued."
      detail="You can write prescriptions inside a consultation. A separate list with renewals isn’t available yet."
      backHref="/doctor"
    />
  );
}
