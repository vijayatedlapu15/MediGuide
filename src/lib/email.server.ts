import nodemailer, { type Transporter } from "nodemailer";
import { Resend } from "resend";

export type EmailDeliveryErrorCode = "EMAIL_DELIVERY_NOT_CONFIGURED" | "EMAIL_DELIVERY_FAILED";
export type EmailDeliveryProvider = "gmail" | "resend";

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

export function normalizeRecipientEmail(rawTo: string): string {
  const trimmed = rawTo.trim().toLowerCase();
  if (!trimmed || /[\s,;<>]/.test(trimmed) || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(trimmed)) {
    throw new EmailDeliveryError("EMAIL_DELIVERY_FAILED", "Recipient email address is invalid.");
  }
  return trimmed;
}

export function isEmailSandboxSender(rawFrom?: string): boolean {
  if (rawFrom !== undefined) {
    const candidate = rawFrom.trim();
    if (!candidate) return false;
    return extractEmailAddress(candidate).toLowerCase().endsWith("@resend.dev");
  }
  if (getEmailDeliveryProvider() !== "resend") return false;
  const configuredFrom = (process.env.EMAIL_FROM ?? "").trim();
  if (!configuredFrom) return false;
  return extractEmailAddress(configuredFrom).toLowerCase().endsWith("@resend.dev");
}

export function getEmailDeliveryProvider(): EmailDeliveryProvider | null {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.trim();
  if (gmailUser && gmailAppPassword && isValidEmailFormat(gmailUser)) {
    return "gmail";
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const emailFrom = process.env.EMAIL_FROM?.trim();
  if (resendKey && emailFrom && isValidEmailFormat(emailFrom)) {
    return "resend";
  }

  return null;
}

type ResolvedEmailConfig =
  | {
      provider: "gmail";
      user: string;
      appPassword: string;
      from: string;
      replyTo?: string;
      host: string;
      port: number;
      secure: boolean;
    }
  | {
      provider: "resend";
      apiKey: string;
      from: string;
      replyTo?: string;
    };

function resolveEmailConfig(): ResolvedEmailConfig {
  const replyTo = process.env.EMAIL_REPLY_TO?.trim() || undefined;
  if (replyTo && !isValidEmailFormat(replyTo)) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "EMAIL_REPLY_TO must be a valid email address if configured.",
    );
  }

  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "").trim();

  if (gmailUser || gmailAppPassword) {
    if (!gmailUser || !gmailAppPassword) {
      const missing = [
        ...(!gmailUser ? ["GMAIL_USER"] : []),
        ...(!gmailAppPassword ? ["GMAIL_APP_PASSWORD"] : []),
      ];
      throw new EmailDeliveryError(
        "EMAIL_DELIVERY_NOT_CONFIGURED",
        `Gmail SMTP is partially configured (missing ${missing.join(", ")}). Set both GMAIL_USER and GMAIL_APP_PASSWORD.`,
      );
    }

    if (!isValidEmailFormat(gmailUser)) {
      throw new EmailDeliveryError(
        "EMAIL_DELIVERY_NOT_CONFIGURED",
        "GMAIL_USER must be a valid Gmail address.",
      );
    }

    const configuredFrom = process.env.EMAIL_FROM?.trim();
    const useCustomFrom =
      configuredFrom &&
      isValidEmailFormat(configuredFrom) &&
      !extractEmailAddress(configuredFrom).toLowerCase().endsWith("@resend.dev");
    const from = useCustomFrom
      ? configuredFrom
      : `MediGuide AI <${extractEmailAddress(gmailUser)}>`;

    const host = process.env.EMAIL_SMTP_HOST?.trim() || "smtp.gmail.com";
    const parsedPort = Number(process.env.EMAIL_SMTP_PORT?.trim() || "465");
    const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 465;
    const secureEnv = process.env.EMAIL_SMTP_SECURE?.trim().toLowerCase();
    const secure = secureEnv ? secureEnv === "true" : port === 465;

    return {
      provider: "gmail",
      user: extractEmailAddress(gmailUser),
      appPassword: gmailAppPassword,
      from,
      replyTo,
      host,
      port,
      secure,
    };
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "Email delivery is not configured on the server (missing GMAIL_USER, GMAIL_APP_PASSWORD, or optional RESEND_API_KEY / EMAIL_FROM). Configure Gmail SMTP environment variables.",
    );
  }

  if (!isValidEmailFormat(from)) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "EMAIL_FROM must be a valid sender email address (for example: MediGuide AI <no-reply@yourdomain.com>).",
    );
  }

  return { provider: "resend", apiKey, from, replyTo };
}

export function isEmailConfigured(): boolean {
  return getEmailDeliveryProvider() !== null;
}

let _smtpTransporter: Transporter | undefined;
let _smtpCacheKey: string | undefined;

function getSmtpTransporter(cfg: Extract<ResolvedEmailConfig, { provider: "gmail" }>): Transporter {
  const cacheKey = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.appPassword}`;
  if (!_smtpTransporter || _smtpCacheKey !== cacheKey) {
    _smtpTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.appPassword,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    _smtpCacheKey = cacheKey;
  }
  return _smtpTransporter;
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

async function sendViaGmailSmtp(
  cfg: Extract<ResolvedEmailConfig, { provider: "gmail" }>,
  payload: { to: string; subject: string; text: string; html: string },
  kind: "verification" | "password-reset",
): Promise<void> {
  const transporter = getSmtpTransporter(cfg);
  try {
    const info = await transporter.sendMail({
      from: cfg.from,
      to: payload.to,
      ...(cfg.replyTo ? { replyTo: cfg.replyTo } : {}),
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    });

    const acceptedCount = Array.isArray(info.accepted) ? info.accepted.length : 0;
    const rejectedCount = Array.isArray(info.rejected) ? info.rejected.length : 0;

    console.info("[Email] Gmail SMTP delivery result", {
      kind,
      host: cfg.host,
      port: cfg.port,
      messageId: info.messageId ?? null,
      acceptedCount,
      rejectedCount,
    });

    if (rejectedCount > 0 && acceptedCount === 0) {
      throw new EmailDeliveryError(
        "EMAIL_DELIVERY_FAILED",
        "The recipient email address was rejected by the mail server. Please verify the address and try again.",
      );
    }
  } catch (err) {
    if (err instanceof EmailDeliveryError) {
      throw err;
    }
    const rec = err as { code?: unknown; responseCode?: unknown; message?: unknown };
    const code = typeof rec?.code === "string" ? rec.code : undefined;
    const responseCode = typeof rec?.responseCode === "number" ? rec.responseCode : undefined;
    const rawMsg = typeof rec?.message === "string" ? rec.message : String(err);

    console.error("[Email] Gmail SMTP delivery error", {
      kind,
      host: cfg.host,
      port: cfg.port,
      code,
      responseCode,
    });

    if (
      code === "EAUTH" ||
      responseCode === 535 ||
      /invalid login|username and password not accepted|application-specific password/i.test(rawMsg)
    ) {
      throw new EmailDeliveryError(
        "EMAIL_DELIVERY_FAILED",
        "Gmail SMTP authentication failed. Check GMAIL_USER and ensure GMAIL_APP_PASSWORD is a valid Google App Password (requires 2-Step Verification).",
      );
    }

    if (
      responseCode === 550 ||
      responseCode === 553 ||
      /recipient|user unknown|no such user|mailbox unavailable/i.test(rawMsg)
    ) {
      throw new EmailDeliveryError(
        "EMAIL_DELIVERY_FAILED",
        "The recipient email address was rejected by the mail server. Please verify the address and try again.",
      );
    }

    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_FAILED",
      "Email service is temporarily unavailable via Gmail SMTP. Please try again shortly.",
    );
  }
}

async function sendViaResend(
  cfg: Extract<ResolvedEmailConfig, { provider: "resend" }>,
  payload: { to: string; subject: string; text: string; html: string },
  kind: "verification" | "password-reset",
): Promise<void> {
  const resend = getResendClient(cfg.apiKey);
  try {
    const { data, error } = await resend.emails.send({
      from: cfg.from,
      to: payload.to,
      ...(cfg.replyTo ? { replyTo: cfg.replyTo } : {}),
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    });

    if (!error) {
      console.info("[Email] Resend delivery accepted", {
        kind,
        id: data?.id ?? null,
      });
    }

    if (error) {
      console.error("[Email] Resend API returned an error", {
        kind,
        name: error.name,
        message: error.message,
      });
      const errMsg = typeof error.message === "string" ? error.message : "";
      if (/only send testing emails|domain is not verified|not verified/i.test(errMsg)) {
        throw new EmailDeliveryError(
          "EMAIL_DELIVERY_FAILED",
          "Resend rejected delivery to this recipient because EMAIL_FROM uses an unverified or testing-only sender (such as onboarding@resend.dev). Configure Gmail SMTP (GMAIL_USER + GMAIL_APP_PASSWORD) or verify a custom domain in Resend.",
        );
      }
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
  // Always normalize and lock recipient strictly from the current user's email argument
  const recipient = normalizeRecipientEmail(to);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new EmailDeliveryError("EMAIL_DELIVERY_FAILED", "Generated email action URL is invalid.");
  }

  const config = resolveEmailConfig();
  console.info("[Email] Selected email provider", {
    kind,
    provider: config.provider,
    ...(config.provider === "gmail" ? { host: config.host, port: config.port } : {}),
  });
  const content = buildAuthEmailContent({
    kind,
    name,
    url: parsedUrl.toString(),
  });

  if (config.provider === "gmail") {
    await sendViaGmailSmtp(config, { to: recipient, ...content }, kind);
    return;
  }

  await sendViaResend(config, { to: recipient, ...content }, kind);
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
