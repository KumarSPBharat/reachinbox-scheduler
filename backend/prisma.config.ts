// Prisma CLI configuration (used by `prisma migrate`, `prisma generate`, `prisma studio`).
// Run Prisma commands from the backend/ folder so ".env" below is found.
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Load backend/.env with Node's built-in loader (no dotenv package needed).
if (existsSync(".env")) {
  process.loadEnvFile(".env");
} else {
  console.warn(
    "[prisma.config] backend/.env not found. Create it first:\n" +
      "  Windows:     copy .env.example .env\n" +
      "  macOS/Linux: cp .env.example .env",
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
