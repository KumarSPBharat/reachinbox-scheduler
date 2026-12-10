import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

// Prisma 7 talks to Postgres through a "driver adapter" (here: the `pg` driver).
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

// One shared client per process (it manages a connection pool internally).
export const prisma = new PrismaClient({ adapter });
