import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { labResults, type JsonValue } from "@/db/schema";
import { requireAuth } from "@/lib/auth-middleware";
import { parseLabText, type ExtractedLabItem } from "./lab-parser";

export type LabReportAnalysis = {
  summary: string;
  items: ExtractedLabItem[];
  clinicianQuestions: string[];
  unreadableWarning: string | null;
  extractionMethod: string;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  aiEnhanced: boolean;
  disclaimer: string;
};

export type LabResultRecord = {
  id: string;
  label: string;
  raw_input: string;
  explanation: JsonValue | null;
  created_at: string;
};

const analyzeLabSchema = z.object({
  label: z.string().trim().min(1, "Please provide a report title.").max(140),
  rawText: z
    .string()
    .trim()
    .min(10, "Not enough readable text was found in this report.")
    .max(40000),
  extractionMethod: z.enum(["pasted", "pdf-text", "pdf-ocr", "image-ocr"]).default("pasted"),
  fileName: z.string().max(260).nullable().optional(),
  fileSize: z
    .number()
    .int()
    .min(0)
    .max(10 * 1024 * 1024)
    .nullable()
    .optional(),
  mimeType: z
    .enum(["application/pdf", "image/jpeg", "image/jpg", "image/png"])
    .nullable()
    .optional(),
});

export const analyzeLabReport = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => analyzeLabSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { enforceRateLimit, getConfiguredAiProvider, callMedicalEducationAI } =
      await import("./ai.server");

    enforceRateLimit(context.userId);

    const parsedItems = parseLabText(data.rawText);

    if (parsedItems.length === 0 && data.rawText.trim().length < 25) {
      throw new Error(
        "The report could not be read clearly. Please upload a sharper image, selectable-text PDF, or paste the values manually.",
      );
    }

    let summary =
      parsedItems.length > 0
        ? `Extracted ${parsedItems.length} lab item(s) from your report. Values without a printed reference range are marked "unverified" so nothing is assumed.`
        : "Readable text was extracted, but standard numeric lab rows (test name, value, unit, reference range) could not be automatically separated.";

    let clinicianQuestions: string[] = [
      "Which of these results are most important to review together?",
      "Do any values outside the printed reference range require follow-up or repeat testing?",
      "How do these results relate to my current symptoms or medications?",
    ];

    let aiEnhanced = false;

    if (getConfiguredAiProvider()) {
      try {
        const ai = await callMedicalEducationAI({
          history: [],
          systemPrompt: `You are MediGuide AI explaining laboratory results in plain English.
STRICT RULES:
- Never invent missing lab values, units, or reference ranges. If a unit or reference range is missing, explicitly state that it was not provided.
- Never diagnose conditions or prescribe treatments.
- Respond with ONLY valid JSON:
{
  "summary": string,
  "educational_info": string,
  "clinician_questions": string[],
  "severity": "routine" | "soon" | "urgent"
}`,
          userMessage: `Extracted structured items: ${JSON.stringify(parsedItems)}\n\nRaw report text:\n${data.rawText.slice(0, 6000)}`,
        });
        const combined = [ai.summary, ai.educational_info].filter(Boolean).join("\n\n");
        if (combined) summary = combined;
        if (ai.clinician_questions && ai.clinician_questions.length > 0) {
          clinicianQuestions = ai.clinician_questions;
        }
        aiEnhanced = true;
      } catch {
        // Non-fatal: deterministic extraction and glossary remain intact
      }
    }

    const analysis: LabReportAnalysis = {
      summary,
      items: parsedItems,
      clinicianQuestions,
      unreadableWarning:
        parsedItems.length === 0
          ? "No structured numeric lab values were detected automatically. Review the extracted text below or verify the original document with your clinician."
          : null,
      extractionMethod: data.extractionMethod,
      fileName: data.fileName ?? null,
      fileSize: data.fileSize ?? null,
      mimeType: data.mimeType ?? null,
      aiEnhanced,
      disclaimer:
        "Educational only. MediGuide AI never invents missing lab values, units, or reference ranges. Always confirm results with your ordering clinician.",
    };

    const [saved] = await db
      .insert(labResults)
      .values({
        userId: context.userId,
        label: data.label,
        rawInput: data.rawText.slice(0, 20000),
        explanation: analysis as unknown as JsonValue,
      })
      .returning();

    return {
      id: saved.id,
      label: saved.label,
      raw_input: saved.rawInput,
      explanation: saved.explanation,
      created_at: saved.createdAt.toISOString(),
    } satisfies LabResultRecord;
  });

export const listLabResults = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const rows = await db
      .select()
      .from(labResults)
      .where(eq(labResults.userId, context.userId))
      .orderBy(desc(labResults.createdAt))
      .limit(30);

    return rows.map((r): LabResultRecord => ({
      id: r.id,
      label: r.label,
      raw_input: r.rawInput,
      explanation: r.explanation,
      created_at: r.createdAt.toISOString(),
    }));
  });

export const deleteLabResult = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const deleted = await db
      .delete(labResults)
      .where(and(eq(labResults.id, data.id), eq(labResults.userId, context.userId)))
      .returning({ id: labResults.id });

    if (deleted.length === 0) {
      throw new Error("Lab report not found or access denied.");
    }
    return { deleted: true };
  });
