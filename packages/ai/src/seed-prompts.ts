import { prisma } from '@ams/db';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { AGENTS } from './agents';

/** Seed prompt_templates v1 for every agent in every org (idempotent). */
async function main() {
  const orgs = await prisma.org.findMany();
  for (const org of orgs) {
    for (const a of Object.values(AGENTS)) {
      await prisma.promptTemplate.upsert({
        where: { orgId_key_version: { orgId: org.id, key: a.key, version: 1 } },
        update: {},
        create: {
          orgId: org.id,
          key: a.key,
          version: 1,
          system: a.system,
          userTemplate: a.userTemplate,
          outputSchema: zodToJsonSchema(a.output) as object,
          model: a.tier,
        },
      });
    }
  }
  console.log(`prompt templates seeded: ${Object.keys(AGENTS).length} agents x ${orgs.length} org(s)`);
}
main().finally(() => prisma.$disconnect());
