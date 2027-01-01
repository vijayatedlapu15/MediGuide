import { Resend } from "resend";

export type EmailDeliveryErrorCode = "EMAIL_DELIVERY_NOT_CONFIGURED" | "EMAIL_DELIVERY_FAILED";

export class EmailDeliveryError extends Error {
  readonly code: EmailDeliveryErrorCode;

  constructor(code: EmailDeliveryErrorCode, message: string) {
    super(message);
    this.name = "EmailDeliveryError";
    this.code = code;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function extractEmailAddress(rawFrom: string): string {
  const angleMatch = rawFrom.match(/<([^>]+)>/);
  return (angleMatch ? angleMatch[1] : rawFrom).trim();
}

export function isValidEmailFormat(value: string): boolean {
  const addr = extractEmailAddress(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr);
}

function getEmailConfig(): { apiKey: string; from: string; replyTo?: string } {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  const replyTo = process.env.EMAIL_REPLY_TO?.trim() || undefined;

  if (!apiKey || !from) {
    const missing = [...(!apiKey ? ["RESEND_API_KEY"] : []), ...(!from ? ["EMAIL_FROM"] : [])];
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      `Email delivery is not configured on the server (missing ${missing.join(", ")}). Please configure Resend environment variables.`,
    );
  }

  if (!isValidEmailFormat(from)) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "EMAIL_FROM must be a valid sender email address (for example: MediGuide AI <no-reply@yourdomain.com>).",
    );
  }

  if (replyTo && !isValidEmailFormat(replyTo)) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "EMAIL_REPLY_TO must be a valid email address if configured.",
    );
  }

  return { apiKey, from, replyTo };
}

export function isEmailConfigured(): boolean {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return Boolean(apiKey && from && isValidEmailFormat(from));
}

let _resend: Resend | undefined;
let _resendKey: string | undefined;

function getResendClient(apiKey: string): Resend {
  if (!_resend || _resendKey !== apiKey) {
    _resend = new Resend(apiKey);
    _resendKey = apiKey;
  }
  return _resend;
}

export function buildAuthEmailContent({
  kind,
  name,
  url,
}: {
  kind: "verification" | "password-reset";
  name?: string | null;
  url: string;
}): { subject: string; text: string; html: string } {
  const cleanName = name?.trim() ?? "";
  const plainGreeting = cleanName ? `Hi ${cleanName},` : "Hello,";
  const htmlGreeting = cleanName ? `Hi ${escapeHtml(cleanName)},` : "Hello,";
  const safeUrl = escapeHtml(url);

  const isVerification = kind === "verification";
  const subject = isVerification
    ? "Verify your MediGuide AI email address"
    : "Reset your MediGuide AI password";
  const heading = isVerification
    ? "Verify your MediGuide AI email"
    : "Reset your MediGuide AI password";
  const lead = isVerification
    ? "Click the button below to confirm your email address and sign in to MediGuide AI."
    : "Click the button below to choose a new password for your MediGuide AI account.";
  const ctaLabel = isVerification ? "Verify email address" : "Reset password";
  const ignoreNote = isVerification
    ? "If you did not create a MediGuide AI account, you can safely ignore this email."
    : "If you did not request a password reset, you can safely ignore this email.";

  const text = [
    plainGreeting,
    "",
    lead,
    url,
    "",
    "For your security, this link expires in 1 hour.",
    ignoreNote,
  ].join("\n");

  const html = [
    `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;">`,
    `<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">${heading}</h2>`,
    `<p style="margin:0 0 14px;line-height:1.5;">${htmlGreeting}</p>`,
    `<p style="margin:0 0 20px;line-height:1.5;">${lead}</p>`,
    `<p style="margin:0 0 20px;"><a href="${safeUrl}" style="display:inline-block;background:#1e3a5f;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:6px;font-weight:600;">${ctaLabel}</a></p>`,
    `<p style="margin:0 0 12px;font-size:12px;color:#475569;word-break:break-all;">Or copy and paste this link into your browser:<br/><a href="${safeUrl}" style="color:#1e3a5f;">${safeUrl}</a></p>`,
    `<p style="margin:0;font-size:12px;color:#64748b;">For your security, this link expires in 1 hour. ${ignoreNote}</p>`,
    `</div>`,
  ].join("");

  return { subject, text, html };
}

async function sendTransactionalAuthEmail({
  kind,
  to,
  name,
  url,
}: {
  kind: "verification" | "password-reset";
  to: string;
  name?: string | null;
  url: string;
}): Promise<void> {
  if (!isValidEmailFormat(to)) {
    throw new EmailDeliveryError("EMAIL_DELIVERY_FAILED", "Recipient email address is invalid.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new EmailDeliveryError("EMAIL_DELIVERY_FAILED", "Generated email action URL is invalid.");
  }

  const { apiKey, from, replyTo } = getEmailConfig();
  const resend = getResendClient(apiKey);
  const { subject, text, html } = buildAuthEmailContent({
    kind,
    name,
    url: parsedUrl.toString(),
  });

  try {
    const { error } = await resend.emails.send({
      from,
      to,
      ...(replyTo ? { replyTo } : {}),
      subject,
      text,
      html,
    });

    if (error) {
      console.error("[Email] Resend API returned an error", {
        kind,
        name: error.name,
        message: error.message,
      });
      throw new EmailDeliveryError(
        "EMAIL_DELIVERY_FAILED",
        "We could not deliver the email right now. Please try again in a few moments.",
      );
    }
  } catch (err) {
    if (err instanceof EmailDeliveryError) {
      throw err;
    }
    console.error("[Email] Resend transport error", {
      kind,
      message: err instanceof Error ? err.message : String(err),
    });
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_FAILED",
      "Email service is temporarily unavailable. Please try again shortly.",
    );
  }
}

export async function sendVerificationEmail({
  to,
  name,
  url,
}: {
  to: string;
  name?: string | null;
  url: string;
}): Promise<void> {
  await sendTransactionalAuthEmail({ kind: "verification", to, name, url });
}

export async function sendResetPasswordEmail({
  to,
  name,
  url,
}: {
  to: string;
  name?: string | null;
  url: string;
}): Promise<void> {
  await sendTransactionalAuthEmail({ kind: "password-reset", to, name, url });
}
