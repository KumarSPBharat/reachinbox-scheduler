// Prisma CLI configuration (used by `prisma migrate`, `prisma generate`, `prisma studio`).
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Load backend/.env for CLI commands (Node's built-in loader, no dotenv needed).
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
