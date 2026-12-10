import { es, EMAIL_INDEX } from "../lib/elasticsearch.js";
import { prisma } from "../lib/prisma.js";
import type { Email, EmailStatus } from "../generated/prisma/client.js";

/**
 * Elasticsearch keeps a SEARCH COPY of each email. Postgres stays the source of truth:
 *  - every create/status change is also written to ES (best effort, never blocks sending)
 *  - search asks ES for matching ids, then loads the fresh rows from Postgres
 *  - if ES is down, search falls back to a simple Postgres query
 *  - `reindexAll` rebuilds the ES copy from Postgres at any time
 */

type EmailDoc = Pick<
  Email,
  "id" | "userId" | "campaignId" | "toEmail" | "subject" | "body" | "status" | "scheduledAt" | "sentAt"
> & { senderEmail?: string };

export async function ensureEmailIndex(): Promise<void> {
  try {
    const exists = await es.indices.exists({ index: EMAIL_INDEX });
    if (exists) return;
    await es.indices.create({
      index: EMAIL_INDEX,
      mappings: {
        properties: {
          id: { type: "keyword" },
          userId: { type: "keyword" },
          campaignId: { type: "keyword" },
          toEmail: { type: "text", fields: { raw: { type: "keyword" } } },
          subject: { type: "text" },
          body: { type: "text" },
          status: { type: "keyword" },
          scheduledAt: { type: "date" },
          sentAt: { type: "date" },
          senderEmail: { type: "keyword" },
        },
      },
    });
    console.log(`[search] created index "${EMAIL_INDEX}"`);
  } catch (err) {
    console.warn("[search] could not ensure index (Elasticsearch down?):", (err as Error).message);
  }
}

function toDoc(email: EmailDoc) {
  return {
    id: email.id,
    userId: email.userId,
    campaignId: email.campaignId,
    toEmail: email.toEmail,
    subject: email.subject,
    body: email.body,
    status: email.status,
    scheduledAt: email.scheduledAt,
    sentAt: email.sentAt,
    senderEmail: email.senderEmail,
  };
}

/** Bulk index many emails. Never throws: search is secondary to sending. */
export async function indexEmails(emails: EmailDoc[]): Promise<void> {
  if (emails.length === 0) return;
  try {
    const CHUNK = 1000;
    for (let i = 0; i < emails.length; i += CHUNK) {
      const operations = emails
        .slice(i, i + CHUNK)
        .flatMap((e) => [{ index: { _index: EMAIL_INDEX, _id: e.id } }, toDoc(e)]);
      const res = await es.bulk({ operations });
      if (res.errors) console.warn("[search] some documents failed to index");
    }
  } catch (err) {
    console.warn("[search] bulk index failed:", (err as Error).message);
  }
}

export async function indexEmail(email: EmailDoc): Promise<void> {
  try {
    await es.index({ index: EMAIL_INDEX, id: email.id, document: toDoc(email) });
  } catch (err) {
    console.warn(`[search] index failed for ${email.id}:`, (err as Error).message);
  }
}

/** Re-index one email by id from Postgres (used after status changes). */
export async function syncEmail(emailId: string): Promise<void> {
  const email = await prisma.email.findUnique({ where: { id: emailId } });
  if (email) await indexEmail(email);
}

export interface SearchOptions {
  userId: string;
  query: string;
  statuses?: EmailStatus[];
  limit: number;
}

/** Returns matching email ids (best match first) and which engine answered. */
export async function searchEmailIds(
  opts: SearchOptions,
): Promise<{ ids: string[]; engine: "elasticsearch" | "database-fallback" }> {
  try {
    const res = await es.search<{ id: string }>({
      index: EMAIL_INDEX,
      size: opts.limit,
      _source: ["id"],
      query: {
        bool: {
          must: [
            {
              multi_match: {
                query: opts.query,
                // bool_prefix: "joh" matches "john@x.com" while typing
                type: "bool_prefix",
                fields: ["toEmail^3", "subject^2", "body"],
              },
            },
          ],
          filter: [
            { term: { userId: opts.userId } },
            ...(opts.statuses ? [{ terms: { status: opts.statuses } }] : []),
          ],
        },
      },
    });
    const ids = res.hits.hits.map((h) => h._source?.id ?? h._id).filter((id): id is string => !!id);
    return { ids, engine: "elasticsearch" };
  } catch (err) {
    console.warn("[search] Elasticsearch search failed, using Postgres fallback:", (err as Error).message);
    const rows = await prisma.email.findMany({
      where: {
        userId: opts.userId,
        ...(opts.statuses ? { status: { in: opts.statuses } } : {}),
        OR: [
          { toEmail: { contains: opts.query, mode: "insensitive" } },
          { subject: { contains: opts.query, mode: "insensitive" } },
          { body: { contains: opts.query, mode: "insensitive" } },
        ],
      },
      select: { id: true },
      take: opts.limit,
    });
    return { ids: rows.map((r) => r.id), engine: "database-fallback" };
  }
}

/** Rebuilds the search index from Postgres (all users, or one user). */
export async function reindexAll(userId?: string): Promise<number> {
  await ensureEmailIndex();
  let count = 0;
  let cursor: string | undefined;
  for (;;) {
    const batch = await prisma.email.findMany({
      where: userId ? { userId } : {},
      orderBy: { id: "asc" },
      take: 1000,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (batch.length === 0) break;
    await indexEmails(batch);
    count += batch.length;
    cursor = batch[batch.length - 1]!.id;
  }
  return count;
}
