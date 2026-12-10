/**
 * Adds SMTP senders to the database.
 *
 *   Create N brand-new Ethereal accounts automatically:
 *     npm run senders:create -- --ethereal 2
 *
 *   Add an account you already have (e.g. created at https://ethereal.email/create):
 *     npm run senders:create -- --name "Oliver" --email oliver@ethereal.email --user oliver@ethereal.email --pass <password>
 *     (optional: --host smtp.ethereal.email --port 587)
 *
 * Passwords are encrypted with ENCRYPTION_KEY before they are stored.
 */
import { parseArgs } from "node:util";
import nodemailer from "nodemailer";
import { prisma } from "../lib/prisma.js";
import { encrypt } from "../lib/crypto.js";

const { values } = parseArgs({
  options: {
    ethereal: { type: "string" },
    name: { type: "string" },
    email: { type: "string" },
    user: { type: "string" },
    pass: { type: "string" },
    host: { type: "string", default: "smtp.ethereal.email" },
    port: { type: "string", default: "587" },
  },
});

async function saveSender(s: { name: string; email: string; host: string; port: number; user: string; pass: string }) {
  const sender = await prisma.sender.upsert({
    where: { email: s.email },
    create: {
      name: s.name,
      email: s.email,
      smtpHost: s.host,
      smtpPort: s.port,
      smtpUser: s.user,
      smtpPassEncrypted: encrypt(s.pass),
    },
    update: { name: s.name, smtpHost: s.host, smtpPort: s.port, smtpUser: s.user, smtpPassEncrypted: encrypt(s.pass) },
  });
  console.log(`Saved sender ${sender.name} <${sender.email}> (${s.host}:${s.port})`);
}

async function main() {
  if (values.ethereal) {
    const count = Number(values.ethereal);
    for (let i = 1; i <= count; i++) {
      const account = await nodemailer.createTestAccount();
      await saveSender({
        name: `Sender ${i}`,
        email: account.user,
        host: account.smtp.host,
        port: account.smtp.port,
        user: account.user,
        pass: account.pass,
      });
      // Shown once so you can log in at https://ethereal.email/login and watch the inbox.
      console.log(`  Ethereal login -> user: ${account.user}  pass: ${account.pass}`);
    }
  } else if (values.email && values.user && values.pass) {
    await saveSender({
      name: values.name ?? values.email,
      email: values.email,
      host: values.host!,
      port: Number(values.port),
      user: values.user,
      pass: values.pass,
    });
  } else {
    console.log("Usage: npm run senders:create -- --ethereal 2");
    console.log("   or: npm run senders:create -- --name N --email E --user U --pass P [--host H --port 587]");
    process.exitCode = 1;
  }
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
