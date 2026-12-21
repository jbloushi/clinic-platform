import { StubPage } from '@/components/domain/stub-page';

export default function Page() {
  return (
    <StubPage
      title="Lab requests"
      description="Order labs and view results."
      detail="Lab orders can’t be placed from here yet. Existing results appear in each patient’s chart."
      backHref="/doctor"
    />
  );
}
