import { PageHeader } from '@/components/domain/page-header';
import { requireStaff } from '@/lib/auth/guards';
import { Card, CardContent } from '@/components/ui/card';
import { NewProviderForm } from './form';
import { prisma } from '@/lib/db';
import { SPECIALTIES } from '@/lib/specialties';

export default async function NewProviderPage() {
  await requireStaff(['admin']);
  // The departments' own specialties come first, so a new specialist can be filed
  // under the departments the clinic actually set up; the stock list fills the rest.
  const mapped = await prisma.departmentSpecialty.findMany({ select: { specialty: true }, orderBy: { specialty: 'asc' } });
  const seen = new Set<string>();
  const specialties = [...mapped.map((m) => m.specialty), ...SPECIALTIES].filter((s) => {
    const key = s.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Add specialist"
        description="Creates a practitioner record in OpenEMR. Availability is configured after creation."
      />
      <Card>
        <CardContent className="pt-6">
          <NewProviderForm specialties={specialties} />
        </CardContent>
      </Card>
    </div>
  );
}
