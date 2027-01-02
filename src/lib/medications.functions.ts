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
  dosageForm: string[];
  strength: string[];
  uses: string | null;
  sideEffects: string | null;
  precautions: string | null;
  interactions: string | null;
  plainLanguageSummary: string | null;
  clinicianQuestions: string[];
  suggestions: string[];
  noMatchReason?: string | null;
  sourceLabel: string;
  disclaimer: string;
};

export type MedicationLookupRecord = {
  id: string;
  medication: string;
  info: JsonValue | null;
  created_at: string;
};

export type ParsedMedicationStrength = {
  raw: string;
  value: string;
  unit: string;
};

export type ParsedMedicationQuery = {
  raw: string;
  drugName: string;
  strengths: ParsedMedicationStrength[];
  dosageForms: string[];
};

const lookupSchema = z.object({
  medication: z.string().trim().min(1, "Please enter a medication name.").max(120),
  question: z.string().trim().max(500).optional(),
});

// Bidirectional INN <-> USAN equivalence groups (all entries are verified generic equivalents)
const EQUIVALENT_GENERIC_GROUPS: ReadonlyArray<readonly string[]> = [
  ["paracetamol", "acetaminophen"],
  ["salbutamol", "albuterol"],
  ["adrenaline", "epinephrine"],
  ["noradrenaline", "norepinephrine"],
  ["lignocaine", "lidocaine"],
  ["frusemide", "furosemide"],
  ["amoxycillin", "amoxicillin"],
  ["glibenclamide", "glyburide"],
  ["pethidine", "meperidine"],
  ["ciclosporin", "cyclosporine"],
  ["bendrofluazide", "bendroflumethiazide"],
  ["chlorphenamine", "chlorpheniramine"],
  ["phenobarbitone", "phenobarbital"],
  ["ergometrine", "ergonovine"],
  ["thyroxine", "levothyroxine"],
];

const DOSAGE_FORM_KEYWORDS = [
  "tablet",
  "tablets",
  "caplet",
  "caplets",
  "capsule",
  "capsules",
  "gelcap",
  "gelcaps",
  "softgel",
  "softgels",
  "syrup",
  "suspension",
  "solution",
  "elixir",
  "drops",
  "ophthalmic",
  "otic",
  "nasal",
  "cream",
  "ointment",
  "gel",
  "lotion",
  "inhaler",
  "spray",
  "injection",
  "patch",
  "suppository",
  "lozenge",
  "chewable",
  "extended-release",
  "er",
  "xr",
  "sr",
];

const SALT_SUFFIXES = new Set([
  "hcl",
  "hydrochloride",
  "sodium",
  "potassium",
  "calcium",
  "maleate",
  "tartrate",
  "succinate",
  "citrate",
  "fumarate",
  "besylate",
  "mesylate",
  "phosphate",
  "sulfate",
  "acetate",
  "usp",
]);

const STRENGTH_RE =
  /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(mg\/ml|mcg\/ml|mg\/5ml|mg|mcg|ug|µg|g|kg|ml|l|iu|units|meq|%)\b|\b(\d+(?:\.\d+)?)\s*(%)/gi;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeUnit(unit: string): string {
  const lower = unit.toLowerCase().trim();
  if (lower === "ug" || lower === "µg") return "mcg";
  return lower;
}

export function parseMedicationQuery(rawInput: string): ParsedMedicationQuery {
  const cleaned = rawInput.replace(/\s+/g, " ").trim();
  const strengths: ParsedMedicationStrength[] = [];

  const withoutStrength = cleaned.replace(
    STRENGTH_RE,
    (full, v1?: string, u1?: string, v2?: string, u2?: string) => {
      const value = (v1 ?? v2 ?? "").replace(/,/g, "");
      const unit = normalizeUnit(u1 ?? u2 ?? "");
      if (value && unit) {
        strengths.push({
          raw: full.trim(),
          value,
          unit,
        });
      }
      return " ";
    },
  );

  const dosageForms: string[] = [];
  const formSet = new Set(DOSAGE_FORM_KEYWORDS);
  const remainingTokens = withoutStrength
    .replace(/[,()]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const drugTokens: string[] = [];
  for (const token of remainingTokens) {
    const lower = token.toLowerCase();
    if (formSet.has(lower)) {
      dosageForms.push(lower);
    } else {
      drugTokens.push(token);
    }
  }

  return {
    raw: cleaned,
    drugName: drugTokens.join(" ").trim(),
    strengths,
    dosageForms,
  };
}

export function getStaticDrugEquivalents(drugName: string): string[] {
  const normalized = drugName.toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  const terms = new Set<string>([normalized]);
  const tokens = normalized.split(" ").filter(Boolean);

  // Also include base drug name without common salt suffix (e.g., "metformin hcl" -> "metformin")
  const baseTokens = tokens.filter((t) => !SALT_SUFFIXES.has(t));
  if (baseTokens.length > 0 && baseTokens.length < tokens.length) {
    terms.add(baseTokens.join(" "));
  }

  for (const group of EQUIVALENT_GENERIC_GROUPS) {
    for (const member of group) {
      if (normalized === member || baseTokens.join(" ") === member) {
        for (const equiv of group) {
          terms.add(equiv);
        }
      }
    }
  }

  return Array.from(terms);
}

async function fetchRxNormEquivalentNames(drugName: string): Promise<string[]> {
  if (!drugName.trim()) return [];
  const resolved: string[] = [];
  try {
    const rxcuiUrl = `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(drugName)}&search=2`;
    const res = await fetch(rxcuiUrl, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return [];
    const json = (await res.json()) as { idGroup?: { rxnormId?: string[] } };
    const ids = (json.idGroup?.rxnormId ?? []).slice(0, 3);

    for (const id of ids) {
      const [propsRes, relRes] = await Promise.all([
        fetch(`https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(id)}/properties.json`, {
          signal: AbortSignal.timeout(5_000),
        }).catch(() => null),
        fetch(
          `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(id)}/related.json?tty=IN`,
          { signal: AbortSignal.timeout(5_000) },
        ).catch(() => null),
      ]);

      if (propsRes?.ok) {
        const propsJson = (await propsRes.json()) as {
          properties?: { name?: string };
        };
        const propName = propsJson.properties?.name?.trim().toLowerCase();
        if (propName) resolved.push(propName);
      }

      if (relRes?.ok) {
        const relJson = (await relRes.json()) as {
          relatedGroup?: {
            conceptGroup?: Array<{
              conceptProperties?: Array<{ name?: string }>;
            }>;
          };
        };
        for (const group of relJson.relatedGroup?.conceptGroup ?? []) {
          for (const cp of group.conceptProperties ?? []) {
            const name = cp.name?.trim().toLowerCase();
            if (name) resolved.push(name);
          }
        }
      }
    }
  } catch {
    return [];
  }

  return Array.from(new Set(resolved)).filter((n) => n.length >= 2 && n.length <= 80);
}

export async function resolveSearchTerms(drugName: string): Promise<string[]> {
  const staticTerms = getStaticDrugEquivalents(drugName);
  const rxNormTerms = await fetchRxNormEquivalentNames(drugName);
  // Put USAN/RxNorm canonical names and static equivalents first while retaining the original term
  const ordered = Array.from(new Set([...staticTerms, ...rxNormTerms]));
  // Prefer FDA-standard USAN terms before INN synonyms when searching OpenFDA
  const hasAcetaminophen = ordered.includes("acetaminophen");
  if (hasAcetaminophen) {
    return ["acetaminophen", ...ordered.filter((t) => t !== "acetaminophen")];
  }
  return ordered;
}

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

function matchesAllTermTokens(haystack: string, term: string): boolean {
  const lower = haystack.toLowerCase();
  const tokens = term
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return false;
  return tokens.every((tok) => new RegExp(`\\b${escapeRegex(tok)}\\b`, "i").test(lower));
}

function matchesStrengthInText(text: string, s: ParsedMedicationStrength): boolean {
  const valPattern = escapeRegex(s.value);
  const unitPattern =
    s.unit === "%" ? "%" : s.unit === "mcg" ? "(?:mcg|ug|µg)" : escapeRegex(s.unit);
  // Match "500 mg", "500mg", "0.3%", "0.3 %" (allowing optional comma formatting on 4-digit numbers)
  const commaVal =
    s.value.length >= 4 && !s.value.includes(".")
      ? `${s.value.slice(0, -3)},?${s.value.slice(-3)}`
      : valPattern;
  const re = new RegExp(`(?:^|[^0-9.])${commaVal}\\s*${unitPattern}(?:\\b|(?![a-z0-9]))`, "i");
  return re.test(text);
}

export type OpenFdaLabelRecord = Record<string, unknown> & {
  openfda?: Record<string, unknown>;
};

function candidateMatchesDrug(
  candidate: OpenFdaLabelRecord,
  acceptableTerms: string[],
): { matched: boolean; exactGenericMatch: boolean; singleIngredient: boolean } {
  const openfda = candidate.openfda ?? {};
  const toLowerList = (val: unknown) =>
    Array.isArray(val) ? val.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];

  const generics = toLowerList(openfda.generic_name);
  const substances = toLowerList(openfda.substance_name);
  const brands = toLowerList(openfda.brand_name);
  const spl = toLowerList(candidate.spl_product_data_elements);
  const activeIng = toLowerList(candidate.active_ingredient);

  const primaryFields = [...generics, ...substances, ...brands];
  const fallbackFields = primaryFields.length > 0 ? primaryFields : [...activeIng, ...spl];

  let matched = false;
  let exactGenericMatch = false;

  for (const term of acceptableTerms) {
    if (generics.some((g) => g === term || matchesAllTermTokens(g, term))) {
      matched = true;
      if (generics.some((g) => g === term)) exactGenericMatch = true;
    }
    if (substances.some((s) => s === term || matchesAllTermTokens(s, term))) {
      matched = true;
      if (substances.some((s) => s === term)) exactGenericMatch = true;
    }
    if (brands.some((b) => b === term || matchesAllTermTokens(b, term))) {
      matched = true;
    }
    if (!matched && fallbackFields.some((f) => matchesAllTermTokens(f, term))) {
      matched = true;
    }
  }

  const singleIngredient =
    substances.length === 1 ||
    (substances.length === 0 &&
      generics.length === 1 &&
      !generics[0].includes(",") &&
      !/\band\b|\//i.test(generics[0]));

  return { matched, exactGenericMatch, singleIngredient };
}

function candidateMatchesStrength(
  candidate: OpenFdaLabelRecord,
  strengths: ParsedMedicationStrength[],
): { matchesAll: boolean; matchedInPrimaryField: boolean } {
  if (strengths.length === 0) return { matchesAll: true, matchedInPrimaryField: false };

  const primaryParts = [
    ...(Array.isArray(candidate.active_ingredient) ? candidate.active_ingredient : []),
    ...(Array.isArray(candidate.how_supplied) ? candidate.how_supplied : []),
    ...(Array.isArray(candidate.spl_product_data_elements)
      ? candidate.spl_product_data_elements
      : []),
  ].map(String);

  const secondaryParts = [
    ...(Array.isArray(candidate.dosage_and_administration)
      ? candidate.dosage_and_administration
      : []),
    ...(Array.isArray(candidate.description) ? candidate.description : []),
    ...(Array.isArray(candidate.purpose) ? candidate.purpose : []),
    ...(Array.isArray(candidate.indications_and_usage) ? candidate.indications_and_usage : []),
  ].map(String);

  const primaryText = primaryParts.join(" ");
  const allText = `${primaryText} ${secondaryParts.join(" ")}`;

  const matchesAll = strengths.every((s) => matchesStrengthInText(allText, s));
  const matchedInPrimaryField = strengths.every((s) => matchesStrengthInText(primaryText, s));
  return { matchesAll, matchedInPrimaryField };
}

export function selectBestOpenFdaMatch(
  candidates: OpenFdaLabelRecord[],
  parsed: ParsedMedicationQuery,
  acceptableTerms: string[],
): OpenFdaLabelRecord | null {
  const isSingleDrugQuery = !/,|\band\b|\bwith\b|\+/i.test(parsed.drugName);
  const scored: Array<{ candidate: OpenFdaLabelRecord; score: number }> = [];

  for (const candidate of candidates) {
    const drugCheck = candidateMatchesDrug(candidate, acceptableTerms);
    if (!drugCheck.matched) {
      continue; // Never accept an unrelated drug
    }

    const strengthCheck = candidateMatchesStrength(candidate, parsed.strengths);
    if (parsed.strengths.length > 0 && !strengthCheck.matchesAll) {
      continue; // Strength was explicitly requested and does not match this label
    }

    let score = 0;
    if (drugCheck.exactGenericMatch) score += 120;
    if (isSingleDrugQuery && drugCheck.singleIngredient) score += 200;
    if (parsed.strengths.length > 0 && strengthCheck.matchedInPrimaryField) score += 150;

    // Prefer labels with richer official clinical sections
    if (candidate.indications_and_usage || candidate.purpose) score += 25;
    if (candidate.adverse_reactions || candidate.side_effects) score += 20;
    if (candidate.boxed_warning || candidate.warnings_and_cautions || candidate.warnings) {
      score += 15;
    }
    if (candidate.drug_interactions) score += 10;

    // Prefer matching route / dosage form if user specified one (e.g. "ophthalmic" or "tablet")
    const openfda = candidate.openfda ?? {};
    const routeText = Array.isArray(openfda.route) ? openfda.route.join(" ").toLowerCase() : "";
    const formText = [
      ...(Array.isArray(openfda.dosage_form) ? openfda.dosage_form : []),
      ...(Array.isArray(candidate.active_ingredient) ? candidate.active_ingredient : []),
      ...(Array.isArray(candidate.how_supplied) ? candidate.how_supplied : []),
    ]
      .join(" ")
      .toLowerCase();

    for (const form of parsed.dosageForms) {
      if (formText.includes(form) || routeText.includes(form)) {
        score += 60;
      }
    }
    if (parsed.dosageForms.length === 0 && routeText.includes("oral")) {
      score += 15;
    }

    scored.push({ candidate, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.candidate ?? null;
}

export function extractMatchedStrengths(
  candidate: OpenFdaLabelRecord,
  requestedStrengths: ParsedMedicationStrength[],
): string[] {
  const fields = [
    ...(Array.isArray(candidate.active_ingredient) ? candidate.active_ingredient : []),
    ...(Array.isArray(candidate.how_supplied) ? candidate.how_supplied : []),
    ...(Array.isArray(candidate.dosage_and_administration)
      ? candidate.dosage_and_administration
      : []),
    ...(Array.isArray(candidate.description) ? candidate.description : []),
  ]
    .map(String)
    .join(" ");

  if (requestedStrengths.length > 0) {
    const confirmed = requestedStrengths
      .filter((s) => matchesStrengthInText(fields, s))
      .map((s) => `${s.value} ${s.unit === "%" ? "%" : s.unit}`.replace(" %", "%"));
    if (confirmed.length > 0) return Array.from(new Set(confirmed));
  }

  const found: string[] = [];
  const primaryOnly = (
    Array.isArray(candidate.active_ingredient) ? candidate.active_ingredient : []
  )
    .map(String)
    .join(" ");
  if (primaryOnly) {
    const matches = primaryOnly.match(STRENGTH_RE);
    if (matches) {
      for (const m of matches.slice(0, 4)) found.push(m.trim());
    }
  }
  return Array.from(new Set(found));
}

export function extractMatchedDosageForms(candidate: OpenFdaLabelRecord): string[] {
  const openfda = candidate.openfda ?? {};
  const explicit = Array.isArray(openfda.dosage_form)
    ? openfda.dosage_form.map((v) => String(v).trim()).filter(Boolean)
    : [];
  if (explicit.length > 0) return Array.from(new Set(explicit)).slice(0, 4);

  const labelText = [
    ...(Array.isArray(candidate.active_ingredient) ? candidate.active_ingredient : []),
    ...(Array.isArray(candidate.how_supplied) ? candidate.how_supplied : []),
  ]
    .map(String)
    .join(" ");

  const detected: string[] = [];
  for (const form of [
    "Tablet",
    "Caplet",
    "Capsule",
    "Gelcap",
    "Softgel",
    "Oral Solution",
    "Oral Suspension",
    "Ophthalmic Solution",
    "Solution",
    "Suspension",
    "Cream",
    "Ointment",
    "Injection",
    "Spray",
  ]) {
    if (new RegExp(`\\b${escapeRegex(form)}s?\\b`, "i").test(labelText)) {
      detected.push(form);
    }
  }
  return Array.from(new Set(detected)).slice(0, 3);
}

function escapeOpenFdaPhrase(value: string): string {
  return value.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim();
}

async function fetchOpenFdaCandidates(
  parsed: ParsedMedicationQuery,
  searchTerms: string[],
): Promise<OpenFdaLabelRecord[]> {
  const collected: OpenFdaLabelRecord[] = [];
  const seenSetIds = new Set<string>();

  const addResults = (rows: OpenFdaLabelRecord[] | undefined) => {
    for (const row of rows ?? []) {
      const id = String(row.set_id ?? row.id ?? Math.random());
      if (!seenSetIds.has(id)) {
        seenSetIds.add(id);
        collected.push(row);
      }
    }
  };

  for (const rawTerm of searchTerms.slice(0, 4)) {
    const safeTerm = escapeOpenFdaPhrase(rawTerm);
    if (!safeTerm || safeTerm.length < 2) continue;

    const drugScope = `(openfda.generic_name:"${encodeURIComponent(safeTerm)}"+OR+openfda.substance_name:"${encodeURIComponent(safeTerm)}"+OR+openfda.brand_name:"${encodeURIComponent(safeTerm)}")`;
    const urls: string[] = [];

    if (parsed.strengths.length > 0) {
      const primaryStrength = parsed.strengths[0];
      const val = encodeURIComponent(primaryStrength.value);
      urls.push(
        `https://api.fda.gov/drug/label.json?search=${drugScope}+AND+(active_ingredient:"${val}"+OR+how_supplied:"${val}"+OR+dosage_and_administration:"${val}"+OR+spl_product_data_elements:"${val}")&limit=20`,
      );
    }
    urls.push(`https://api.fda.gov/drug/label.json?search=${drugScope}&limit=20`);

    for (const url of urls) {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) continue;
      const json = (await res.json()) as { results?: OpenFdaLabelRecord[] };
      addResults(json.results);
      // Stop early once we already have an exact verified match for the query
      if (selectBestOpenFdaMatch(collected, parsed, searchTerms)) {
        return collected;
      }
    }
  }

  return collected;
}

export async function searchOpenFdaMedication(rawQuery: string): Promise<{
  match: OpenFdaLabelRecord | null;
  parsed: ParsedMedicationQuery;
  searchTerms: string[];
  hadDrugNameMatchesWithoutStrength: boolean;
}> {
  const parsed = parseMedicationQuery(rawQuery);
  if (!parsed.drugName || parsed.drugName.length < 2) {
    return {
      match: null,
      parsed,
      searchTerms: [],
      hadDrugNameMatchesWithoutStrength: false,
    };
  }

  const searchTerms = await resolveSearchTerms(parsed.drugName);
  const candidates = await fetchOpenFdaCandidates(parsed, searchTerms);
  const match = selectBestOpenFdaMatch(candidates, parsed, searchTerms);

  let hadDrugNameMatchesWithoutStrength = false;
  if (!match && parsed.strengths.length > 0 && candidates.length > 0) {
    hadDrugNameMatchesWithoutStrength = candidates.some(
      (c) => candidateMatchesDrug(c, searchTerms).matched,
    );
  }

  return { match, parsed, searchTerms, hadDrugNameMatchesWithoutStrength };
}

async function fetchRxNormSuggestions(name: string): Promise<string[]> {
  if (!name.trim()) return [];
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
    const {
      match: fda,
      parsed,
      searchTerms,
      hadDrugNameMatchesWithoutStrength,
    } = await searchOpenFdaMedication(query);

    if (!fda) {
      const spellingSuggestions = await fetchRxNormSuggestions(parsed.drugName || query);
      const strengthFallbackSuggestions = hadDrugNameMatchesWithoutStrength
        ? Array.from(
            new Set([parsed.drugName, ...searchTerms.filter((t) => t !== parsed.drugName)]),
          )
            .map((t) => t.replace(/\b\w/g, (c) => c.toUpperCase()))
            .slice(0, 3)
        : [];
      const suggestions = Array.from(
        new Set([...strengthFallbackSuggestions, ...spellingSuggestions]),
      ).slice(0, 6);

      const noMatchReason =
        !parsed.drugName || parsed.drugName.length < 2
          ? "Please include a medication name (for example, Acetaminophen 500 mg or Ibuprofen 200 mg)."
          : hadDrugNameMatchesWithoutStrength
            ? `No official FDA drug label matching "${parsed.drugName}" at strength "${parsed.strengths.map((s) => s.raw).join(", ")}" was found.`
            : `No matching medication found in the official FDA drug label database for "${query}".`;

      const notFound: MedicationInfo = {
        found: false,
        query,
        brandNames: [],
        genericNames: [],
        drugClasses: [],
        route: [],
        dosageForm: [],
        strength: [],
        uses: null,
        sideEffects: null,
        precautions: null,
        interactions: null,
        plainLanguageSummary: null,
        clinicianQuestions: [
          `Could you confirm the exact generic name and strength of "${query}"?`,
          "What is this medication prescribed for and what should I watch for?",
        ],
        suggestions,
        noMatchReason,
        sourceLabel: "U.S. FDA Drug Label Database (OpenFDA) & NLM RxNorm",
        disclaimer:
          "MediGuide AI never fabricates medication information. Verify any medication details with a licensed pharmacist or clinician.",
      };
      return notFound;
    }

    const openfda = fda.openfda ?? {};
    const toList = (val: unknown) =>
      Array.isArray(val)
        ? Array.from(new Set(val.map((v) => String(v).trim()).filter(Boolean)))
        : [];

    const brandNames = toList(openfda.brand_name).slice(0, 6);
    const genericNames = toList(openfda.generic_name).slice(0, 6);
    const drugClasses = toList(openfda.pharm_class_epc).slice(0, 4);
    const route = toList(openfda.route).slice(0, 4);
    const dosageForm = extractMatchedDosageForms(fda);
    const strength = extractMatchedStrengths(fda, parsed.strengths);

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
          userMessage: `Medication: ${query} (Generic: ${genericNames.join(", ") || "unknown"}; Brand: ${brandNames.join(", ") || "unknown"}; Strength: ${strength.join(", ") || "not specified"}; Dosage form: ${dosageForm.join(", ") || "not specified"}; Route: ${route.join(", ") || "not specified"}).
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
      dosageForm,
      strength,
      uses,
      sideEffects,
      precautions,
      interactions,
      plainLanguageSummary,
      clinicianQuestions,
      suggestions: [],
      noMatchReason: null,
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
