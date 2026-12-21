import { StubPage } from '@/components/domain/stub-page';

export default function Page() {
  return (
    <StubPage
      title="Consultations"
      description="Past consultation notes across all your patients."
      detail="Notes you sign are saved to each patient’s chart. One list of them across all your patients, with search and amend, isn’t available yet."
      backHref="/doctor"
    />
  );
}
