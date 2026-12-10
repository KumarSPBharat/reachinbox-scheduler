import nodemailer, { type Transporter } from "nodemailer";
import type { Sender } from "../generated/prisma/client.js";
import { decrypt } from "../lib/crypto.js";

/**
 * Sends email through SMTP (Ethereal in this project).
 * We cache one transporter per sender so we reuse SMTP connections.
 * (Caching connections in memory is fine; caching COUNTERS in memory would not be.)
 */
const transporters = new Map<string, Transporter>();

function getTransporter(sender: Sender): Transporter {
  let transporter = transporters.get(sender.id);
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: sender.smtpHost,
      port: sender.smtpPort,
      secure: sender.smtpPort === 465,
      auth: { user: sender.smtpUser, pass: decrypt(sender.smtpPassEncrypted) },
      // Fail fast (well inside BullMQ's 30s job lock) so a slow server becomes a normal retry,
      // not a "stalled" job.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    transporters.set(sender.id, transporter);
  }
  return transporter;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface SendResult {
  messageId: string;
  previewUrl: string | null;
}

export async function sendEmail(params: {
  emailId: string;
  sender: Sender;
  to: string;
  subject: string;
  body: string;
}): Promise<SendResult> {
  const { emailId, sender, to, subject, body } = params;
  const info = await getTransporter(sender).sendMail({
    from: `"${sender.name}" <${sender.email}>`,
    to,
    subject,
    text: body,
    html: `<div style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(body)}</div>`,
    // Deterministic Message-ID: if a crash ever caused a second send, receivers/providers
    // can recognise it as the same message.
    messageId: `<${emailId}@reachinbox.local>`,
  });
  const preview = nodemailer.getTestMessageUrl(info);
  return { messageId: info.messageId, previewUrl: preview || null };
}
