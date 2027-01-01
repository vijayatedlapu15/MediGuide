import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { medicationLookups, type JsonValue } from "@/db/schema";
import { requireAuth } from "@/lib/auth-middleware";

export type MedicationInfo = {
  found: boolean;
  query: string;
  brandNames: string[];
  genericNames: string[];
  drugClasses: string[];
  route: string[];
  uses: string | null;
  sideEffects: string | null;
  precautions: string | null;
  interactions: string | null;
  plainLanguageSummary: string | null;
  clinicianQuestions: string[];
  suggestions: string[];
  sourceLabel: string;
  disclaimer: string;
};

export type MedicationLookupRecord = {
  id: string;
  medication: string;
  info: JsonValue | null;
  created_at: string;
};

const lookupSchema = z.object({
  medication: z.string().trim().min(1, "Please enter a medication name.").max(120),
  question: z.string().trim().max(500).optional(),
});

function cleanFdaText(arr: unknown, maxLen = 1800): string | null {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const joined = arr
    .map((s) =>
      String(s ?? "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
  if (!joined) return null;
  return joined.length > maxLen ? `${joined.slice(0, maxLen).trim()}…` : joined;
}

async function fetchOpenFdaLabel(name: string) {
  const safe = name.replace(/["\\]/g, " ").trim();
  const queries = [
    `openfda.brand_name:"${safe}"+openfda.generic_name:"${safe}"`,
    `openfda.brand_name:${encodeURIComponent(safe)}+openfda.generic_name:${encodeURIComponent(safe)}`,
  ];

  for (const q of queries) {
    const url = `https://api.fda.gov/drug/label.json?search=${q}&limit=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
      if (json.results && json.results.length > 0) {
        return json.results[0];
      }
    }
  }
  return null;
}

async function fetchRxNormSuggestions(name: string): Promise<string[]> {
  try {
    const url = `https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json?name=${encodeURIComponent(name)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      suggestionGroup?: { suggestionList?: { suggestion?: string[] } };
    };
    return (json.suggestionGroup?.suggestionList?.suggestion ?? []).slice(0, 6);
  } catch {
    return [];
  }
}

export const lookupMedication = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => lookupSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit, getConfiguredAiProvider, callMedicalEducationAI } =
      await import("./ai.server");

    enforceRateLimit(context.userId);

    const query = data.medication.trim();
    const fda = await fetchOpenFdaLabel(query);

    if (!fda) {
      const suggestions = await fetchRxNormSuggestions(query);
      const notFound: MedicationInfo = {
        found: false,
        query,
        brandNames: [],
        genericNames: [],
        drugClasses: [],
        route: [],
        uses: null,
        sideEffects: null,
        precautions: null,
        interactions: null,
        plainLanguageSummary: null,
        clinicianQuestions: [
          `Could you confirm the exact spelling or generic name of "${query}"?`,
          "What is this medication prescribed for and what should I watch for?",
        ],
        suggestions,
        sourceLabel: "U.S. FDA Drug Label Database (OpenFDA) & NLM RxNorm",
        disclaimer:
          "MediGuide AI never fabricates medication information. Verify any medication details with a licensed pharmacist or clinician.",
      };
      return notFound;
    }

    const openfda = (fda.openfda as Record<string, unknown> | undefined) ?? {};
    const toList = (val: unknown) =>
      Array.isArray(val)
        ? Array.from(new Set(val.map((v) => String(v).trim()).filter(Boolean)))
        : [];

    const brandNames = toList(openfda.brand_name).slice(0, 6);
    const genericNames = toList(openfda.generic_name).slice(0, 6);
    const drugClasses = toList(openfda.pharm_class_epc).slice(0, 4);
    const route = toList(openfda.route).slice(0, 4);

    const uses = cleanFdaText(fda.indications_and_usage) || cleanFdaText(fda.purpose) || null;
    const sideEffects =
      cleanFdaText(fda.adverse_reactions) || cleanFdaText(fda.side_effects) || null;
    const precautions =
      cleanFdaText(fda.boxed_warning, 1200) ||
      cleanFdaText(fda.warnings_and_cautions) ||
      cleanFdaText(fda.warnings) ||
      cleanFdaText(fda.precautions) ||
      null;
    const interactions = cleanFdaText(fda.drug_interactions) || null;

    let plainLanguageSummary: string | null = null;
    let clinicianQuestions: string[] = [
      "What side effects should prompt me to contact you or a pharmacist?",
      "Could this interact with any other medications, supplements, or foods I take?",
      "What should I do if I miss a dose?",
    ];

    // If an AI provider is configured, generate a plain-language summary strictly grounded in the retrieved FDA label
    if (getConfiguredAiProvider()) {
      try {
        const ai = await callMedicalEducationAI({
          history: [],
          systemPrompt: `You are MediGuide AI summarizing an official FDA drug label into plain, patient-friendly English.
STRICT RULES:
- Use ONLY the provided FDA label excerpts. Do NOT invent uses, side effects, interactions, or recommend dosages or dosage changes.
- Respond with valid JSON: { "summary": string, "educational_info": string, "clinician_questions": string[], "severity": "routine" }`,
          userMessage: `Medication: ${query} (Generic: ${genericNames.join(", ") || "unknown"}; Brand: ${brandNames.join(", ") || "unknown"}).
User question: ${data.question || "General overview in plain language."}
FDA Uses: ${uses ?? "Not provided"}
FDA Side Effects: ${sideEffects ?? "Not provided"}
FDA Precautions: ${precautions ?? "Not provided"}
FDA Interactions: ${interactions ?? "Not provided"}`,
        });
        plainLanguageSummary =
          [ai.summary, ai.educational_info].filter(Boolean).join("\n\n") || null;
        if (ai.clinician_questions && ai.clinician_questions.length > 0) {
          clinicianQuestions = ai.clinician_questions;
        }
      } catch {
        // Non-fatal: still return authentic FDA label sections
      }
    }

    const info: MedicationInfo = {
      found: true,
      query,
      brandNames,
      genericNames,
      drugClasses,
      route,
      uses,
      sideEffects,
      precautions,
      interactions,
      plainLanguageSummary,
      clinicianQuestions,
      suggestions: [],
      sourceLabel: "U.S. FDA Drug Label Database (OpenFDA)",
      disclaimer:
        "Educational information sourced from official FDA drug labels. Never start, stop, or change a medication dose without consulting your clinician or pharmacist.",
    };

    // Save to user's medication_lookups history
    await db.insert(medicationLookups).values({
      userId: context.userId,
      medication: genericNames[0] || brandNames[0] || query,
      info: info as unknown as JsonValue,
    });

    return info;
  });

export const listMedicationLookups = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const rows = await db
      .select()
      .from(medicationLookups)
      .where(eq(medicationLookups.userId, context.userId))
      .orderBy(desc(medicationLookups.createdAt))
      .limit(20);

    return rows.map((r): MedicationLookupRecord => ({
      id: r.id,
      medication: r.medication,
      info: r.info,
      created_at: r.createdAt.toISOString(),
    }));
  });

export const deleteMedicationLookup = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const deleted = await db
      .delete(medicationLookups)
      .where(and(eq(medicationLookups.id, data.id), eq(medicationLookups.userId, context.userId)))
      .returning({ id: medicationLookups.id });

    if (deleted.length === 0) {
      throw new Error("Medication lookup not found or access denied.");
    }
    return { deleted: true };
  });
