import { PageHeader } from '@/components/domain/page-header';
import { requireStaff } from '@/lib/auth/guards';
import { Card, CardContent } from '@/components/ui/card';
import { NewPatientForm } from './form';

export default async function NewPatientPage() {
  await requireStaff(['reception', 'admin']);
  return (
    <div className="space-y-6">
      <PageHeader title="Register patient" description="Creates the patient in OpenEMR." />
      <Card>
        <CardContent className="pt-6">
          <NewPatientForm />
        </CardContent>
      </Card>
    </div>
  );
}
