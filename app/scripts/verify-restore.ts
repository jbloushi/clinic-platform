/**
 * Proves a restored copy is complete: row counts match the backup's manifest and every
 * uploaded document exists with the SHA-256 recorded when it was uploaded.
 * Run by scripts/restore.sh (settings arrive as VERIFY_* environment variables).
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const need = (k: string) => {
  const v = process.env[k];
  if (v === undefined) throw new Error(`${k} is not set`);
  return v;
};

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

async function main() {
  const url = `mysql://${encodeURIComponent(need('VERIFY_DB_USER'))}:${encodeURIComponent(need('VERIFY_DB_PASS'))}@${need('VERIFY_DB_HOST')}:${need('VERIFY_DB_PORT')}/${need('VERIFY_DB')}`;
  const docsDir = need('VERIFY_DOCS_DIR');
  const manifest = readFileSync(need('VERIFY_MANIFEST'), 'utf8')
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p.length === 2 && /^[A-Za-z]+$/.test(p[0]));
  const db = new PrismaClient({ datasourceUrl: url });
  const problems: string[] = [];

  try {
    console.log('Row counts (backup → restored):');
    for (const [table, expected] of manifest) {
      const rows = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM \`${table}\``);
      const actual = Number(rows[0].n);
      const ok = actual === Number(expected);
      console.log(`  ${ok ? 'ok ' : 'BAD'} ${table.padEnd(22)} ${expected} → ${actual}`);
      if (!ok) problems.push(`${table}: expected ${expected}, restored ${actual}`);
    }

    const docs = await db.$queryRawUnsafe<{ id: string; storagePath: string; sha256: string | null; originalName: string | null }[]>(
      'SELECT id, storagePath, sha256, originalName FROM `EmrDocument` WHERE storagePath IS NOT NULL',
    );
    console.log(`Document files (${docs.length} with a stored file):`);
    for (const d of docs) {
      const file = path.join(docsDir, d.storagePath);
      if (!existsSync(file)) { problems.push(`document ${d.id}: file ${d.storagePath} is missing`); console.log(`  BAD ${d.storagePath} missing`); continue; }
      if (d.sha256) {
        const actual = await sha256(file);
        if (actual !== d.sha256) { problems.push(`document ${d.id}: checksum differs`); console.log(`  BAD ${d.storagePath} checksum differs`); continue; }
      }
      console.log(`  ok  ${d.storagePath}${d.sha256 ? '' : ' (no checksum recorded; presence only)'}`);
    }
  } finally {
    await db.$disconnect();
  }

  if (problems.length) {
    console.error(`\nRESTORE CHECK FAILED:\n - ${problems.join('\n - ')}`);
    process.exit(1);
  }
  console.log('\nRESTORE CHECK PASSED — database and documents match the backup.');
}

main().catch((e) => { console.error(e); process.exit(1); });
