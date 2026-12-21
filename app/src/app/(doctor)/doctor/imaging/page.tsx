import { StubPage } from '@/components/domain/stub-page';

export default function Page() {
  return (
    <StubPage
      title="Imaging"
      description="Order imaging and view reports."
      detail="Imaging orders can’t be placed from here yet. Existing reports appear in each patient’s chart."
      backHref="/doctor"
    />
  );
}
