import { prisma } from "../lib/prisma.js";
import type { EmailStatus, Prisma } from "../generated/prisma/client.js";
import { searchEmailIds } from "./search.service.js";
import { HttpError } from "../utils/http-error.js";

export type EmailTab = "scheduled" | "sent";

// "Scheduled" tab = not finished yet. "Sent" tab = finished (sent or failed).
const TAB_STATUSES: Record<EmailTab, EmailStatus[]> = {
  scheduled: ["SCHEDULED", "SENDING"],
  sent: ["SENT", "FAILED"],
};

const listSelect = {
  id: true,
  toEmail: true,
  subject: true,
  body: true,
  status: true,
  scheduledAt: true,
  sentAt: true,
  updatedAt: true,
  lastError: true,
  sender: { select: { name: true, email: true } },
} satisfies Prisma.EmailSelect;

export async function listEmails(params: {
  userId: string;
  tab: EmailTab;
  query?: string;
  limit: number;
}) {
  const statuses = TAB_STATUSES[params.tab];
  const orderBy: Prisma.EmailOrderByWithRelationInput[] =
    params.tab === "scheduled"
      ? [{ scheduledAt: "asc" }, { sequence: "asc" }]
      : [{ updatedAt: "desc" }];

  if (params.query) {
    // Full-text search through Elasticsearch, then load fresh rows from Postgres.
    const { ids, engine } = await searchEmailIds({
      userId: params.userId,
      query: params.query,
      statuses,
      limit: params.limit,
    });
    const rows = await prisma.email.findMany({
      where: { id: { in: ids }, userId: params.userId, status: { in: statuses } },
      select: listSelect,
    });
    const rank = new Map(ids.map((id, i) => [id, i]));
    rows.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    return { items: rows, searchEngine: engine };
  }

  const items = await prisma.email.findMany({
    where: { userId: params.userId, status: { in: statuses } },
    orderBy,
    take: params.limit,
    select: listSelect,
  });
  return { items, searchEngine: null };
}

export async function getEmail(userId: string, id: string) {
  const email = await prisma.email.findFirst({
    where: { id, userId },
    include: { sender: { select: { name: true, email: true } } },
  });
  if (!email) throw new HttpError(404, "Email not found");
  return email;
}

export async function getEmailCounts(userId: string) {
  const groups = await prisma.email.groupBy({
    by: ["status"],
    where: { userId },
    _count: { _all: true },
  });
  const count = (s: EmailStatus) => groups.find((g) => g.status === s)?._count._all ?? 0;
  return {
    scheduled: count("SCHEDULED") + count("SENDING"),
    sent: count("SENT") + count("FAILED"),
    failed: count("FAILED"),
  };
}
