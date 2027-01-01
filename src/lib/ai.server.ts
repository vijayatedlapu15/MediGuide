export type StructuredResponse = {
  summary?: string;
  educational_info?: string;
  possibilities?: string[];
  self_care?: string[];
  when_to_seek_care?: string[];
  clinician_questions?: string[];
  disclaimer?: string;
  severity?: "routine" | "soon" | "urgent" | "emergency";
};

export const EDUCATIONAL_DISCLAIMER =
  "MediGuide AI provides general educational information only and is not a medical diagnosis, prescription, or substitute for professional healthcare.";

export const EMERGENCY_PATTERNS: RegExp[] = [
  /\bchest\s*pain\b/i,
  /\bpressure\s+in\s+(?:my|the)\s+chest\b/i,
  /\b(?:can'?t|cannot|unable\s+to|hard\s+to|difficulty)\s*breath(?:e|ing)\b/i,
  /\bshortness\s+of\s+breath\b/i,
  /\bsuicid(?:e|al)\b/i,
  /\bkill\s+myself\b/i,
  /\bend\s+my\s+life\b/i,
  /\bself[- ]?harm\b/i,
  /\bface\s+droop(?:ing)?\b/i,
  /\bslurred\s+speech\b/i,
  /\bstroke\b/i,
  /\bsudden\s+severe\s+headache\b/i,
  /\bworst\s+headache\b/i,
  /\banaphylaxis\b/i,
  /\bthroat\s+swell(?:ing)?\b/i,
  /\bsevere\s+bleeding\b/i,
  /\bunconscious(?:ness)?\b/i,
  /\bpassed\s+out\b/i,
  /\boverdose\b/i,
];

export function detectEmergencyRedFlags(text: string): boolean {
  return EMERGENCY_PATTERNS.some((re) => re.test(text));
}

// Per-user sliding-window rate limiter (server memory)
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 25;

export function enforceRateLimit(userId: string): void {
  const now = Date.now();
  const timestamps = (rateBuckets.get(userId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    throw new Error(
      "You have reached the temporary request limit. Please wait a few minutes and try again.",
    );
  }
  timestamps.push(now);
  rateBuckets.set(userId, timestamps);
}

export function getConfiguredAiProvider(): "gemini" | "openai" | null {
  if (process.env.GEMINI_API_KEY?.trim()) return "gemini";
  if (process.env.OPENAI_API_KEY?.trim()) return "openai";
  return null;
}

const DEFAULT_SYSTEM_PROMPT = `You are MediGuide AI, an educational health information assistant.

STRICT RULES:
- You are NOT a doctor. You do NOT diagnose, prescribe, recommend medication dosages, or provide personalized medical advice.
- Always frame answers as general education. Encourage consultation with a qualified clinician.
- Explain any medical terminology in plain language.
- Never fabricate statistics, lab values, or medication facts.
- If the user describes red-flag / emergency symptoms (chest pain, stroke signs, severe bleeding, difficulty breathing, suicidal ideation, anaphylaxis, sudden severe headache, loss of consciousness, overdose), set "severity" to "emergency" and instruct them to call local emergency services immediately.

Respond with ONLY valid JSON matching this schema:
{
  "summary": string,
  "educational_info": string,
  "possibilities": string[],
  "self_care": string[],
  "when_to_seek_care": string[],
  "clinician_questions": string[],
  "disclaimer": string,
  "severity": "routine" | "soon" | "urgent" | "emergency"
}`;

export type ChatTurn = { role: "user" | "assistant" | "system"; content: string };

function normalizeStructured(raw: unknown, hasRedFlag: boolean): StructuredResponse {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const toStringList = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((x) => String(x)).filter(Boolean) : [];

  const allowedSeverities = new Set(["routine", "soon", "urgent", "emergency"]);
  const rawSeverity = typeof obj.severity === "string" ? obj.severity.toLowerCase() : "routine";
  const severity = (
    hasRedFlag ? "emergency" : allowedSeverities.has(rawSeverity) ? rawSeverity : "routine"
  ) as StructuredResponse["severity"];

  const whenToSeekCare = toStringList(obj.when_to_seek_care);
  if (hasRedFlag && whenToSeekCare.length === 0) {
    whenToSeekCare.unshift(
      "Call your local emergency number (e.g., 911 in the US, 112 in the EU, 999 in the UK) or go to the nearest emergency department immediately.",
    );
  }

  return {
    summary: typeof obj.summary === "string" ? obj.summary : undefined,
    educational_info: typeof obj.educational_info === "string" ? obj.educational_info : undefined,
    possibilities: toStringList(obj.possibilities),
    self_care: hasRedFlag ? [] : toStringList(obj.self_care),
    when_to_seek_care: whenToSeekCare,
    clinician_questions: toStringList(obj.clinician_questions),
    disclaimer: typeof obj.disclaimer === "string" ? obj.disclaimer : EDUCATIONAL_DISCLAIMER,
    severity,
  };
}

function parseJsonResponse(text: string): Record<string, unknown> {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  return JSON.parse(cleaned) as Record<string, unknown>;
}

export async function callMedicalEducationAI(opts: {
  history: ChatTurn[];
  userMessage: string;
  systemPrompt?: string;
}): Promise<StructuredResponse> {
  const provider = getConfiguredAiProvider();
  if (!provider) {
    throw new Error(
      "AI assistant is not configured on the server. Add GEMINI_API_KEY or OPENAI_API_KEY to your .env file or deployment environment variables.",
    );
  }

  const systemPrompt = opts.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
  const hasRedFlag = detectEmergencyRedFlags(opts.userMessage);

  let rawText = "";

  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY!.trim();
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const contents = [
      ...opts.history
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
      { role: "user", parts: [{ text: opts.userMessage }] },
    ];

    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    });

    let res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(30_000),
      body: requestBody,
    });

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await new Promise((r) => setTimeout(r, 800));
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30_000),
        body: requestBody,
      });
    }

    if (!res.ok) {
      if (res.status === 429) {
        throw new Error("AI provider rate limit exceeded. Please wait a moment and try again.");
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error("AI provider authentication failed. Please check GEMINI_API_KEY.");
      }
      throw new Error(`AI provider returned an error (HTTP ${res.status}). Please try again.`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  } else {
    const apiKey = process.env.OPENAI_API_KEY!.trim();
    const baseUrl = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(
      /\/+$/,
      "",
    );
    const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

    const messages = [
      { role: "system", content: systemPrompt },
      ...opts.history.map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: opts.userMessage },
    ];

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages,
        response_format: { type: "json_object" },
      }),
    });

    if (!res.ok) {
      if (res.status === 429) {
        throw new Error("AI provider rate limit exceeded. Please wait a moment and try again.");
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error("AI provider authentication failed. Please check OPENAI_API_KEY.");
      }
      throw new Error(`AI provider returned an error (HTTP ${res.status}). Please try again.`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    rawText = json.choices?.[0]?.message?.content ?? "";
  }

  if (!rawText.trim()) {
    throw new Error("AI provider returned an empty response. Please try again.");
  }

  try {
    const parsed = parseJsonResponse(rawText);
    return normalizeStructured(parsed, hasRedFlag);
  } catch {
    return normalizeStructured(
      {
        summary: rawText,
        disclaimer: EDUCATIONAL_DISCLAIMER,
        severity: hasRedFlag ? "emergency" : "routine",
      },
      hasRedFlag,
    );
  }
}
