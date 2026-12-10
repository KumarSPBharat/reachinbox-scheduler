import { prisma } from "../lib/prisma.js";

/** Senders as shown to the frontend (never includes SMTP credentials). */
export async function listSenders() {
  return prisma.sender.findMany({
    select: { id: true, name: true, email: true },
    orderBy: { createdAt: "asc" },
  });
}
