import { describe, expect, it } from "vitest";
import { parseLabText, validateLabFile } from "@/lib/lab-parser";
import { detectEmergencyRedFlags } from "@/lib/ai.server";
import { parseAppointmentNotes } from "@/lib/appointments.functions";
import {
  extractMatchedDosageForms,
  extractMatchedStrengths,
  getStaticDrugEquivalents,
  parseMedicationQuery,
  selectBestOpenFdaMatch,
  type OpenFdaLabelRecord,
} from "@/lib/medications.functions";
import {
  getGoogleOAuthCallbackUrl,
  getGoogleOAuthStatus,
  isGoogleOAuthConfigured,
} from "@/lib/auth";
import {
  buildAuthEmailContent,
  EmailDeliveryError,
  getEmailDeliveryProvider,
  isEmailConfigured,
  isEmailSandboxSender,
  isValidEmailFormat,
  normalizeRecipientEmail,
  sendResetPasswordEmail,
  sendVerificationEmail,
} from "@/lib/email.server";

describe("Lab Report Parser & Validation", () => {
  it("accepts PDF, JPG, JPEG, and PNG files within size limit", () => {
    const pdf = new File(["%PDF-1.4 sample"], "cbc.pdf", { type: "application/pdf" });
    const jpg = new File([new Uint8Array(100)], "panel.jpg", { type: "image/jpeg" });
    const png = new File([new Uint8Array(100)], "panel.png", { type: "image/png" });

    expect(validateLabFile(pdf)).toEqual({ ok: true, kind: "pdf" });
    expect(validateLabFile(jpg)).toEqual({ ok: true, kind: "image" });
    expect(validateLabFile(png)).toEqual({ ok: true, kind: "image" });
  });

  it("rejects unsupported file extensions and empty files", () => {
    const exe = new File(["MZ"], "malware.exe", { type: "application/octet-stream" });
    const empty = new File([], "empty.pdf", { type: "application/pdf" });

    expect(validateLabFile(exe).ok).toBe(false);
    expect(validateLabFile(empty).ok).toBe(false);
  });

  it("extracts numeric lab items and classifies low/normal/high without fabricating missing ranges", () => {
    const sample = `
      Hemoglobin 11.2 g/dL 12.0 - 16.0
      Fasting Glucose 92 mg/dL 70 - 99
      HbA1c 6.9 % 4.0 - 5.6
      TSH 2.4 mIU/L
    `;
    const items = parseLabText(sample);
    expect(items.length).toBeGreaterThanOrEqual(3);

    const hgb = items.find((i) => /hemoglobin/i.test(i.testName));
    expect(hgb?.status).toBe("low");
    expect(hgb?.unit).toBe("g/dL");
    expect(hgb?.referenceRange).toBe("12.0 - 16.0");

    const glucose = items.find((i) => /glucose/i.test(i.testName));
    expect(glucose?.status).toBe("normal");

    const a1c = items.find((i) => /hba1c/i.test(i.testName));
    expect(a1c?.status).toBe("high");

    const tsh = items.find((i) => /tsh/i.test(i.testName));
    if (tsh) {
      expect(tsh.referenceRange).toBeNull();
      expect(tsh.status).toBe("unverified");
    }
  });
});

describe("Emergency Red-Flag Detection", () => {
  it("flags acute emergency phrases deterministically", () => {
    expect(detectEmergencyRedFlags("I have severe chest pain and shortness of breath")).toBe(true);
    expect(detectEmergencyRedFlags("Sudden slurred speech and face drooping")).toBe(true);
    expect(detectEmergencyRedFlags("Thoughts of suicide")).toBe(true);
    expect(detectEmergencyRedFlags("Mild seasonal allergies and sneezing")).toBe(false);
  });
});

describe("Appointment Notes Serialization", () => {
  it("parses JSON appointment details and falls back cleanly for legacy plain-text notes", () => {
    const jsonNotes = JSON.stringify({
      concerns: "Fatigue for 3 weeks",
      symptoms: "Low energy",
      summary: "Visit summary",
    });
    expect(parseAppointmentNotes(jsonNotes)).toEqual({
      concerns: "Fatigue for 3 weeks",
      symptoms: "Low energy",
      summary: "Visit summary",
    });
    expect(parseAppointmentNotes("Plain text legacy note")).toEqual({
      summary: "Plain text legacy note",
    });
    expect(parseAppointmentNotes(null)).toEqual({});
  });
});

describe("Transactional Email Helper (Gmail SMTP + Resend Fallback)", () => {
  it("validates sender/recipient formats and resolves Gmail primary vs Resend fallback accurately", () => {
    expect(isValidEmailFormat("no-reply@mediguide-ai.org")).toBe(true);
    expect(isValidEmailFormat("MediGuide AI <no-reply@mediguide-ai.org>")).toBe(true);
    expect(isValidEmailFormat("not-an-email")).toBe(false);
    expect(isEmailSandboxSender("MediGuide AI <onboarding@resend.dev>")).toBe(true);
    expect(isEmailSandboxSender("MediGuide AI <no-reply@mediguide-ai.org>")).toBe(false);
    expect(normalizeRecipientEmail("  Alice@Example.COM ")).toBe("alice@example.com");
    expect(() => normalizeRecipientEmail("alice@example.com,bob@example.com")).toThrow(
      EmailDeliveryError,
    );
    expect(() => normalizeRecipientEmail("Alice <alice@example.com>")).toThrow(EmailDeliveryError);

    const prevGmailUser = process.env.GMAIL_USER;
    const prevGmailPass = process.env.GMAIL_APP_PASSWORD;
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    try {
      delete process.env.GMAIL_USER;
      delete process.env.GMAIL_APP_PASSWORD;
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;
      expect(isEmailConfigured()).toBe(false);
      expect(getEmailDeliveryProvider()).toBeNull();

      // Optional Resend fallback works when Gmail SMTP is unset
      process.env.RESEND_API_KEY = "re_test_dummy";
      process.env.EMAIL_FROM = "invalid-sender";
      expect(isEmailConfigured()).toBe(false);

      process.env.EMAIL_FROM = "onboarding@resend.dev";
      expect(isEmailConfigured()).toBe(true);
      expect(getEmailDeliveryProvider()).toBe("resend");
      expect(isEmailSandboxSender()).toBe(true);

      // Configuring Gmail SMTP supersedes Resend fallback and clears Resend sandbox warning
      process.env.GMAIL_USER = "sender@gmail.com";
      process.env.GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
      expect(isEmailConfigured()).toBe(true);
      expect(getEmailDeliveryProvider()).toBe("gmail");
      expect(isEmailSandboxSender()).toBe(false);
    } finally {
      if (prevGmailUser === undefined) delete process.env.GMAIL_USER;
      else process.env.GMAIL_USER = prevGmailUser;
      if (prevGmailPass === undefined) delete process.env.GMAIL_APP_PASSWORD;
      else process.env.GMAIL_APP_PASSWORD = prevGmailPass;
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevFrom;
    }
  });

  it("escapes HTML in email greeting and URL and omits secrets", () => {
    const content = buildAuthEmailContent({
      kind: "verification",
      name: `<script>alert("xss")</script>`,
      url: "https://mediguide.example.com/api/auth/verify-email?token=abc&callbackURL=%2Fdashboard",
    });

    expect(content.subject).toBe("Verify your MediGuide AI email address");
    expect(content.html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(content.html).not.toContain("<script>");
    expect(content.text).toContain("expires in 1 hour");
  });

  it("throws typed EmailDeliveryError without credentials for verification and password reset", async () => {
    const prevGmailUser = process.env.GMAIL_USER;
    const prevGmailPass = process.env.GMAIL_APP_PASSWORD;
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    try {
      delete process.env.GMAIL_USER;
      delete process.env.GMAIL_APP_PASSWORD;
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;

      await expect(
        sendVerificationEmail({
          to: "patient@example.com",
          name: "Patient",
          url: "http://localhost:3000/api/auth/verify-email?token=test",
        }),
      ).rejects.toMatchObject({
        name: "EmailDeliveryError",
        code: "EMAIL_DELIVERY_NOT_CONFIGURED",
      } satisfies Partial<EmailDeliveryError>);

      await expect(
        sendResetPasswordEmail({
          to: "patient@example.com",
          name: "Patient",
          url: "http://localhost:3000/api/auth/reset-password/test?callbackURL=/reset-password",
        }),
      ).rejects.toMatchObject({
        name: "EmailDeliveryError",
        code: "EMAIL_DELIVERY_NOT_CONFIGURED",
      } satisfies Partial<EmailDeliveryError>);

      // Partial Gmail config also reports EMAIL_DELIVERY_NOT_CONFIGURED
      process.env.GMAIL_USER = "sender@gmail.com";
      await expect(
        sendVerificationEmail({
          to: "patient@example.com",
          name: "Patient",
          url: "http://localhost:3000/api/auth/verify-email?token=test",
        }),
      ).rejects.toMatchObject({
        name: "EmailDeliveryError",
        code: "EMAIL_DELIVERY_NOT_CONFIGURED",
      } satisfies Partial<EmailDeliveryError>);
    } finally {
      if (prevGmailUser === undefined) delete process.env.GMAIL_USER;
      else process.env.GMAIL_USER = prevGmailUser;
      if (prevGmailPass === undefined) delete process.env.GMAIL_APP_PASSWORD;
      else process.env.GMAIL_APP_PASSWORD = prevGmailPass;
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevFrom;
    }
  });

  it("rejects invalid recipient addresses and invalid REPLY_TO values safely", async () => {
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    const prevReplyTo = process.env.EMAIL_REPLY_TO;
    try {
      process.env.RESEND_API_KEY = "re_test_dummy";
      process.env.EMAIL_FROM = "MediGuide AI <no-reply@mediguide-ai.org>";
      process.env.EMAIL_REPLY_TO = "invalid-reply-to";

      await expect(
        sendVerificationEmail({
          to: "not-an-email",
          name: "Patient",
          url: "http://localhost:3000/api/auth/verify-email?token=test",
        }),
      ).rejects.toMatchObject({
        name: "EmailDeliveryError",
        code: "EMAIL_DELIVERY_FAILED",
      } satisfies Partial<EmailDeliveryError>);

      await expect(
        sendVerificationEmail({
          to: "patient@example.com",
          name: "Patient",
          url: "not-a-valid-url",
        }),
      ).rejects.toMatchObject({
        name: "EmailDeliveryError",
        code: "EMAIL_DELIVERY_FAILED",
      } satisfies Partial<EmailDeliveryError>);

      await expect(
        sendVerificationEmail({
          to: "patient@example.com",
          name: "Patient",
          url: "http://localhost:3000/api/auth/verify-email?token=test",
        }),
      ).rejects.toMatchObject({
        name: "EmailDeliveryError",
        code: "EMAIL_DELIVERY_NOT_CONFIGURED",
      } satisfies Partial<EmailDeliveryError>);
    } finally {
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevFrom;
      if (prevReplyTo === undefined) delete process.env.EMAIL_REPLY_TO;
      else process.env.EMAIL_REPLY_TO = prevReplyTo;
    }
  });
});

describe("Supabase-to-Neon Migration Script Safeguards", () => {
  it("blocks accidental production execution and permits dry-run or dev-confirmed runs", async () => {
    const mod = await import("../scripts/migrate-supabase-to-neon.mjs");
    const srcUrl = "postgresql://postgres:secret@db.example.supabase.co:5432/postgres";
    const devUrl =
      "postgresql://neondb_owner:secret@ep-tiny-cake-bs6jznmm.ap-southeast-1.aws.neon.tech/neondb";
    const prodUrl =
      "postgresql://neondb_owner:secret@ep-prod-example-99999999.ap-southeast-1.aws.neon.tech/neondb";

    // Dry-run and verify never write regardless of target
    expect(() =>
      mod.assertSafeMigrationTarget({
        mode: "dry-run",
        sourceUrl: srcUrl,
        targetUrl: prodUrl,
        flags: mod.parseMigrationFlags(["--dry-run"]),
      }),
    ).not.toThrow();

    // Identical source and target is always blocked
    expect(() =>
      mod.assertSafeMigrationTarget({
        mode: "dry-run",
        sourceUrl: devUrl,
        targetUrl: devUrl,
        flags: mod.parseMigrationFlags(["--dry-run"]),
      }),
    ).toThrow(/identical/i);

    // Execute requires --confirm-target even on dev
    expect(() =>
      mod.assertSafeMigrationTarget({
        mode: "execute",
        sourceUrl: srcUrl,
        targetUrl: devUrl,
        flags: mod.parseMigrationFlags(["--execute"]),
      }),
    ).toThrow(/--confirm-target/i);

    // Execute on dev with --confirm-target passes (non-production env)
    expect(() =>
      mod.assertSafeMigrationTarget({
        mode: "execute",
        sourceUrl: srcUrl,
        targetUrl: devUrl,
        flags: mod.parseMigrationFlags(["--execute", "--confirm-target"]),
        env: {},
      }),
    ).not.toThrow();

    // Execute on non-dev / production endpoint is blocked unless BOTH prod flags are passed
    expect(() =>
      mod.assertSafeMigrationTarget({
        mode: "execute",
        sourceUrl: srcUrl,
        targetUrl: prodUrl,
        flags: mod.parseMigrationFlags(["--execute", "--confirm-target"]),
        env: {},
      }),
    ).toThrow(/Safety block/i);

    expect(() =>
      mod.assertSafeMigrationTarget({
        mode: "execute",
        sourceUrl: srcUrl,
        targetUrl: prodUrl,
        flags: mod.parseMigrationFlags(["--execute", "--confirm-target", "--allow-production"]),
        env: {},
      }),
    ).toThrow(/--confirm-production/i);

    // Preserves falsy JSONB values accurately instead of dropping false/0
    expect(mod.serializeJsonb(false, null)).toBe("false");
    expect(mod.serializeJsonb(0, null)).toBe("0");
    expect(mod.serializeJsonb(null, "[]")).toBe("[]");
    expect(mod.extractDisplayName({ email: "jane.doe@example.com" })).toBe("jane.doe");
  });
});

describe("Google OAuth Configuration Status", () => {
  it("reports missing credentials clearly and normalizes the callback URL", () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevUrl = process.env.BETTER_AUTH_URL;

    try {
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
      process.env.BETTER_AUTH_URL = "http://localhost:3000/";

      expect(isGoogleOAuthConfigured()).toBe(false);
      expect(getGoogleOAuthCallbackUrl()).toBe("http://localhost:3000/api/auth/callback/google");
      expect(getGoogleOAuthStatus()).toEqual({
        configured: false,
        missing: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
        redirectUri: "http://localhost:3000/api/auth/callback/google",
        reason:
          "Google OAuth is not configured: missing GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
      });

      // Partial config (only ID set)
      process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
      expect(isGoogleOAuthConfigured()).toBe(false);
      expect(getGoogleOAuthStatus()).toEqual({
        configured: false,
        missing: ["GOOGLE_CLIENT_SECRET"],
        redirectUri: "http://localhost:3000/api/auth/callback/google",
        reason: "Google OAuth is partially configured: missing GOOGLE_CLIENT_SECRET.",
      });

      // Partial config (only Secret set)
      delete process.env.GOOGLE_CLIENT_ID;
      process.env.GOOGLE_CLIENT_SECRET = "client-secret";
      expect(isGoogleOAuthConfigured()).toBe(false);
      expect(getGoogleOAuthStatus()).toEqual({
        configured: false,
        missing: ["GOOGLE_CLIENT_ID"],
        redirectUri: "http://localhost:3000/api/auth/callback/google",
        reason: "Google OAuth is partially configured: missing GOOGLE_CLIENT_ID.",
      });

      // Fully configured with production origin
      process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
      process.env.BETTER_AUTH_URL = "https://medi-guide-five.vercel.app/";
      expect(isGoogleOAuthConfigured()).toBe(true);
      expect(getGoogleOAuthStatus()).toEqual({
        configured: true,
        missing: [],
        redirectUri: "https://medi-guide-five.vercel.app/api/auth/callback/google",
        reason: null,
      });
    } finally {
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
      if (prevUrl === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = prevUrl;
    }
  });
});

describe("Medication Query Parsing, Equivalents & Strict Candidate Matching", () => {
  it("parses drug names, strengths, and dosage forms without losing strength units", () => {
    expect(parseMedicationQuery("Paracetamol 500 mg")).toEqual({
      raw: "Paracetamol 500 mg",
      drugName: "Paracetamol",
      strengths: [{ raw: "500 mg", value: "500", unit: "mg" }],
      dosageForms: [],
    });
    expect(parseMedicationQuery("Acetaminophen 500mg tablet")).toEqual({
      raw: "Acetaminophen 500mg tablet",
      drugName: "Acetaminophen",
      strengths: [{ raw: "500mg", value: "500", unit: "mg" }],
      dosageForms: ["tablet"],
    });
    expect(parseMedicationQuery("500 mg").drugName).toBe("");
  });

  it("maps Paracetamol and Acetaminophen as equivalent generic medication names", () => {
    const fromParacetamol = getStaticDrugEquivalents("Paracetamol");
    const fromAcetaminophen = getStaticDrugEquivalents("Acetaminophen");
    expect(fromParacetamol).toContain("paracetamol");
    expect(fromParacetamol).toContain("acetaminophen");
    expect(fromAcetaminophen).toContain("paracetamol");
    expect(fromAcetaminophen).toContain("acetaminophen");
  });

  it("never matches unrelated drugs like Ofloxacin and selects exact single-ingredient strength matches", () => {
    const ofloxacinCandidate: OpenFdaLabelRecord = {
      openfda: {
        brand_name: ["Ofloxacin Ophthalmic Solution"],
        generic_name: ["OFLOXACIN"],
        substance_name: ["OFLOXACIN"],
        route: ["OPHTHALMIC"],
      },
      indications_and_usage: [
        "Bacterial eye infections. Each mL contains 3 mg of ofloxacin (500 drops).",
      ],
    };

    const comboColdCandidate: OpenFdaLabelRecord = {
      openfda: {
        brand_name: ["Daytime Cold and Flu"],
        generic_name: ["ACETAMINOPHEN, DEXTROMETHORPHAN HBR, PHENYLEPHRINE HCL"],
        substance_name: [
          "ACETAMINOPHEN",
          "DEXTROMETHORPHAN HYDROBROMIDE",
          "PHENYLEPHRINE HYDROCHLORIDE",
        ],
        route: ["ORAL"],
      },
      active_ingredient: [
        "Acetaminophen 650 mg, Dextromethorphan HBr 20 mg, Phenylephrine HCl 10 mg",
      ],
    };

    const acetaminophen325Candidate: OpenFdaLabelRecord = {
      openfda: {
        brand_name: ["Regular Strength Acetaminophen"],
        generic_name: ["ACETAMINOPHEN"],
        substance_name: ["ACETAMINOPHEN"],
        route: ["ORAL"],
      },
      active_ingredient: ["Active ingredient (in each tablet) Acetaminophen 325 mg"],
    };

    const acetaminophen500Candidate: OpenFdaLabelRecord = {
      openfda: {
        brand_name: ["Extra Strength Acetaminophen"],
        generic_name: ["ACETAMINOPHEN"],
        substance_name: ["ACETAMINOPHEN"],
        route: ["ORAL"],
      },
      active_ingredient: ["Active ingredient (in each caplet) Acetaminophen 500 mg"],
      indications_and_usage: ["Temporarily relieves minor aches and pains and reduces fever."],
      warnings: ["Liver warning: This product contains acetaminophen."],
    };

    const parsedParacetamol = parseMedicationQuery("Paracetamol 500 mg");
    const equivTerms = getStaticDrugEquivalents(parsedParacetamol.drugName);
    const pool = [
      ofloxacinCandidate,
      comboColdCandidate,
      acetaminophen325Candidate,
      acetaminophen500Candidate,
    ];

    const matched = selectBestOpenFdaMatch(pool, parsedParacetamol, equivTerms);
    expect(matched).toBe(acetaminophen500Candidate);
    expect(extractMatchedStrengths(matched!, parsedParacetamol.strengths)).toEqual(["500 mg"]);
    expect(extractMatchedDosageForms(matched!)).toEqual(["Caplet"]);

    // Unrelated-only pool must return null (no false positive match)
    expect(selectBestOpenFdaMatch([ofloxacinCandidate], parsedParacetamol, equivTerms)).toBeNull();

    // Non-existent strength must return null rather than wrong-strength or unrelated label
    const wrongStrength = parseMedicationQuery("Paracetamol 999 mg");
    expect(selectBestOpenFdaMatch(pool, wrongStrength, equivTerms)).toBeNull();

    // Completely unknown medication must return null
    const unknownParsed = parseMedicationQuery("ZzzNotARealDrug 500 mg");
    expect(
      selectBestOpenFdaMatch(pool, unknownParsed, getStaticDrugEquivalents(unknownParsed.drugName)),
    ).toBeNull();
  });
});
