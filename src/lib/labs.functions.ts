import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => analyzeLabSchema.parse(d))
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

    const { data: saved, error } = await context.supabase
      .from("lab_results")
      .insert({
        user_id: context.userId,
        label: data.label,
        raw_input: data.rawText.slice(0, 20000),
        explanation: analysis as unknown as never,
      })
      .select("id,label,raw_input,explanation,created_at")
      .single();

    if (error) throw error;
    return saved;
  });

export const listLabResults = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("lab_results")
      .select("id,label,raw_input,explanation,created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) throw error;
    return data ?? [];
  });

export const deleteLabResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("lab_results")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw error;
    return { deleted: true };
  });
