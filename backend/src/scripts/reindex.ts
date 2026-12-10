/** Rebuilds the Elasticsearch "emails" index from Postgres:  npm run search:reindex */
import { reindexAll } from "../services/search.service.js";
import { prisma } from "../lib/prisma.js";

const count = await reindexAll();
console.log(`Re-indexed ${count} email(s)`);
await prisma.$disconnect();
