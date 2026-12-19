/**
 * One-off: rewrite stored patient mobiles to E.164 (+965 default).
 *
 * Before this change "50001234" was stored as typed, so WhatsApp couldn't reach
 * it and the same person logging in as "+965 5000 1234" got a second identity.
 * Rows whose normalized number already belongs to another identity are left
 * untouched and listed — merging two patients is a human decision.
 *
 *   npm run normalize:mobiles -- --dry-run
 *   npm run normalize:mobiles
 */
import { PrismaClient } from '@prisma/client';
import { normalizeMobile } from '../src/lib/auth/mobile';

const prisma = new PrismaClient();
const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
  const identities = await prisma.patientIdentity.findMany({ select: { id: true, mobile: true } });
  let changed = 0;
  const conflicts: string[] = [];
  for (const identity of identities) {
    const normalized = normalizeMobile(identity.mobile);
    if (!normalized || normalized === identity.mobile) continue;
    const clash = await prisma.patientIdentity.findUnique({ where: { mobile: normalized } });
    if (clash && clash.id !== identity.id) {
      conflicts.push(`${identity.id} (${identity.mobile}) → ${normalized} already used by ${clash.id}`);
      continue;
    }
    if (!DRY_RUN) await prisma.patientIdentity.update({ where: { id: identity.id }, data: { mobile: normalized } });
    changed += 1;
  }
  console.log(`${DRY_RUN ? 'Would update' : 'Updated'} ${changed} of ${identities.length} identities.`);
  if (conflicts.length) {
    console.log('Needs a manual merge:');
    for (const line of conflicts) console.log(`  · ${line}`);
  }
}

main().finally(() => prisma.$disconnect());
