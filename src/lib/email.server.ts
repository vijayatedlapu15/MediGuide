import { Resend } from "resend";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getEmailConfig(): { apiKey: string; from: string } {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    const missing = [...(!apiKey ? ["RESEND_API_KEY"] : []), ...(!from ? ["EMAIL_FROM"] : [])];
    throw new Error(
      `Email delivery is not configured (missing ${missing.join(", ")}). Configure Resend environment variables on the server.`,
    );
  }

  return { apiKey, from };
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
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

export async function sendVerificationEmail({
  to,
  name,
  url,
}: {
  to: string;
  name?: string | null;
  url: string;
}): Promise<void> {
  const { apiKey, from } = getEmailConfig();
  const resend = getResendClient(apiKey);
  const greeting = name?.trim() ? `Hi ${escapeHtml(name.trim())},` : "Hello,";
  const safeUrl = escapeHtml(url);

  const { error } = await resend.emails.send({
    from,
    to,
    subject: "Verify your MediGuide AI email address",
    text: [
      name?.trim() ? `Hi ${name.trim()},` : "Hello,",
      "",
      "Please verify your email address to activate your MediGuide AI account:",
      url,
      "",
      "If you did not create a MediGuide AI account, you can safely ignore this email.",
    ].join("\n"),
    html: [
      `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;">`,
      `<h2 style="margin:0 0 12px;font-size:20px;">Verify your MediGuide AI email</h2>`,
      `<p style="margin:0 0 16px;line-height:1.5;">${greeting}</p>`,
      `<p style="margin:0 0 20px;line-height:1.5;">Click the button below to confirm your email address and sign in to MediGuide AI.</p>`,
      `<p style="margin:0 0 24px;"><a href="${safeUrl}" style="display:inline-block;background:#1e3a5f;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;">Verify email address</a></p>`,
      `<p style="margin:0;font-size:12px;color:#64748b;">If you did not create a MediGuide AI account, you can safely ignore this message.</p>`,
      `</div>`,
    ].join(""),
  });

  if (error) {
    throw new Error(`Failed to send verification email: ${error.message}`);
  }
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
  const { apiKey, from } = getEmailConfig();
  const resend = getResendClient(apiKey);
  const greeting = name?.trim() ? `Hi ${escapeHtml(name.trim())},` : "Hello,";
  const safeUrl = escapeHtml(url);

  const { error } = await resend.emails.send({
    from,
    to,
    subject: "Reset your MediGuide AI password",
    text: [
      name?.trim() ? `Hi ${name.trim()},` : "Hello,",
      "",
      "We received a request to reset your MediGuide AI password. Choose a new password using this link:",
      url,
      "",
      "If you did not request a password reset, you can safely ignore this email.",
    ].join("\n"),
    html: [
      `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;">`,
      `<h2 style="margin:0 0 12px;font-size:20px;">Reset your MediGuide AI password</h2>`,
      `<p style="margin:0 0 16px;line-height:1.5;">${greeting}</p>`,
      `<p style="margin:0 0 20px;line-height:1.5;">Click the button below to choose a new password for your MediGuide AI account.</p>`,
      `<p style="margin:0 0 24px;"><a href="${safeUrl}" style="display:inline-block;background:#1e3a5f;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;">Reset password</a></p>`,
      `<p style="margin:0;font-size:12px;color:#64748b;">If you did not request a password reset, you can safely ignore this message.</p>`,
      `</div>`,
    ].join(""),
  });

  if (error) {
    throw new Error(`Failed to send password reset email: ${error.message}`);
  }
}
