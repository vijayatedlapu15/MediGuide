export type LabValueStatus = "low" | "normal" | "high" | "unverified";

export type ExtractedLabItem = {
  testName: string;
  value: string;
  numericValue: number | null;
  unit: string | null;
  referenceRange: string | null;
  status: LabValueStatus;
  explanation: string;
};

export const MAX_LAB_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const ACCEPTED_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/jpg", "image/png"]);

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];

export function validateLabFile(
  file: File,
): { ok: true; kind: "pdf" | "image" } | { ok: false; error: string } {
  const lowerName = file.name.toLowerCase();
  const hasValidExt = ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime = ACCEPTED_MIME_TYPES.has(file.type.toLowerCase());

  if (!hasValidExt && !hasValidMime) {
    return {
      ok: false,
      error: "Unsupported file type. Please upload a PDF, JPG, JPEG, or PNG lab report.",
    };
  }
  if (file.size === 0) {
    return { ok: false, error: "The selected file is empty." };
  }
  if (file.size > MAX_LAB_FILE_BYTES) {
    return {
      ok: false,
      error: "File exceeds the 10 MB size limit. Please upload a smaller file.",
    };
  }
  const isPdf = lowerName.endsWith(".pdf") || file.type === "application/pdf";
  return { ok: true, kind: isPdf ? "pdf" : "image" };
}

const COMMON_LAB_GLOSSARY: Array<{ pattern: RegExp; explanation: string }> = [
  {
    pattern: /\b(?:hemoglobin|hgb|hb)\b/i,
    explanation:
      "Hemoglobin is the protein in red blood cells that carries oxygen from your lungs to the rest of your body.",
  },
  {
    pattern: /\b(?:hematocrit|hct)\b/i,
    explanation:
      "Hematocrit measures the percentage of your blood volume made up of red blood cells.",
  },
  {
    pattern: /\b(?:wbc|white\s*blood\s*cell|leukocytes)\b/i,
    explanation:
      "White blood cells are part of your immune system and help defend the body against infection and inflammation.",
  },
  {
    pattern: /\b(?:rbc|red\s*blood\s*cell|erythrocytes)\b/i,
    explanation: "Red blood cells transport oxygen throughout your body.",
  },
  {
    pattern: /\b(?:platelet(?:s)?|plt)\b/i,
    explanation: "Platelets are tiny cell fragments that help blood clot to stop bleeding.",
  },
  {
    pattern: /\b(?:glucose|fasting\s*glucose|blood\s*sugar)\b/i,
    explanation: "Glucose measures the amount of sugar in your blood at the time of the test.",
  },
  {
    pattern: /\b(?:hba1c|a1c|hemoglobin\s*a1c|glycated)\b/i,
    explanation: "HbA1c reflects average blood sugar levels over roughly the past 2 to 3 months.",
  },
  {
    pattern: /\b(?:total\s*cholesterol|cholesterol[, ]*total|\bcholesterol\b)\b/i,
    explanation:
      "Total cholesterol measures the overall amount of cholesterol circulating in your blood.",
  },
  {
    pattern: /\bldl\b/i,
    explanation:
      "LDL (low-density lipoprotein) carries cholesterol through the bloodstream; higher levels can contribute to plaque buildup.",
  },
  {
    pattern: /\bhdl\b/i,
    explanation:
      "HDL (high-density lipoprotein) helps carry excess cholesterol away from blood vessels.",
  },
  {
    pattern: /\btriglycerides\b/i,
    explanation:
      "Triglycerides are a type of fat (lipid) found in the blood that stores unused energy.",
  },
  {
    pattern: /\btsh\b|thyroid\s*stimulating/i,
    explanation:
      "TSH (thyroid-stimulating hormone) helps regulate how much hormone your thyroid gland produces.",
  },
  {
    pattern: /\bcreatinine\b/i,
    explanation:
      "Creatinine is a waste product filtered by the kidneys and is commonly used to assess kidney function.",
  },
  {
    pattern: /\begfr\b/i,
    explanation: "eGFR estimates how efficiently your kidneys are filtering blood.",
  },
  {
    pattern: /\b(?:alt|sgpt|ast|sgot)\b/i,
    explanation: "ALT and AST are enzymes commonly measured to evaluate liver cell health.",
  },
  {
    pattern: /\b(?:sodium|na\+?)\b/i,
    explanation:
      "Sodium is an electrolyte essential for fluid balance, nerve signaling, and muscle function.",
  },
  {
    pattern: /\b(?:potassium|k\+?)\b/i,
    explanation:
      "Potassium is an electrolyte important for heart rhythm, nerve signals, and muscle contraction.",
  },
  {
    pattern: /\bvitamin\s*d\b|25-oh/i,
    explanation: "Vitamin D supports bone strength, calcium absorption, and immune function.",
  },
  {
    pattern: /\bferritin\b/i,
    explanation: "Ferritin reflects the amount of iron stored in your body.",
  },
];

export function explainTestName(testName: string): string {
  const match = COMMON_LAB_GLOSSARY.find((entry) => entry.pattern.test(testName));
  return (
    match?.explanation ??
    "Measured laboratory marker. Ask your ordering clinician what this test evaluates in the context of your health."
  );
}

function evaluateStatus(
  numericValue: number | null,
  referenceRange: string | null,
): LabValueStatus {
  if (numericValue === null || !referenceRange) return "unverified";

  const cleanRange = referenceRange.replace(/,/g, "");

  const rangeMatch = cleanRange.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)/i);

  if (rangeMatch) {
    const low = Number(rangeMatch[1]);
    const high = Number(rangeMatch[2]);

    if (!Number.isNaN(low) && !Number.isNaN(high) && low <= high) {
      if (numericValue < low) return "low";
      if (numericValue > high) return "high";
      return "normal";
    }
  }

  const ltMatch = cleanRange.match(/^(?:<|<=|under|below)\s*(-?\d+(?:\.\d+)?)/i);

  if (ltMatch) {
    return numericValue <= Number(ltMatch[1]) ? "normal" : "high";
  }

  const gtMatch = cleanRange.match(/^(?:>|>=|over|above)\s*(-?\d+(?:\.\d+)?)/i);

  if (gtMatch) {
    return numericValue >= Number(gtMatch[1]) ? "normal" : "low";
  }

  return "unverified";
}

const KNOWN_UNIT_RE =
  /^(?:g\/dL|mg\/dL|mmol\/L|µmol\/L|umol\/L|mEq\/L|U\/L|IU\/L|mIU\/L|µIU\/mL|uIU\/mL|ng\/mL|pg\/mL|ng\/dL|K\/uL|M\/uL|10\^3\/uL|10\^6\/uL|cells\/uL|cells\/mcL|cells\/µL|cells\/mL|fL|pg|%|mm\/hr|sec|mL\/min(?:\/1\.73m2)?)$/i;

/**
 * Deterministically parses laboratory lines without inventing missing values, units, or ranges.
 */

export function parseLabText(rawText: string): ExtractedLabItem[] {
  // Preserve existing line breaks. If PDF extraction flattened the report,
  // insert boundaries before recognized laboratory test names.
  const hasLineBreaks = /[\r\n;]/.test(rawText);

  const preparedText = hasLineBreaks
    ? rawText.replace(/\r/g, "\n")
    : rawText
        .replace(/\s+/g, " ")
        .replace(
          /\b(?=(?:hemoglobin|hematocrit|white\s*blood\s*cell(?:\s*\(wbc\))?(?:\s*count)?|wbc|red\s*blood\s*cell|rbc|platelet(?:s)?(?:\s*count)?|plt|fasting\s*blood\s*glucose|fasting\s*glucose|glucose|blood\s*sugar|hba1c|a1c|total\s*cholesterol|cholesterol|ldl|hdl|triglycerides|tsh|creatinine|egfr|alt|sgpt|ast|sgot|sodium|potassium|vitamin\s*d|ferritin)\b)/gi,
          "\n",
        );

  const normalized = preparedText
    .split(/\n|;/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 3);

  const results: ExtractedLabItem[] = [];
  const seen = new Set<string>();

  for (const line of normalized) {
    const match = line.match(
      /^([A-Za-z][A-Za-z0-9\s,./()\-+%#]{1,60}?)\s*[:=\t ]+\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([A-Za-z/%µ^0-9.]+)?(?:\s+(?:ref(?:erence)?(?:\s*range)?\s*[:=]?\s*)?\(?([<>]=?\s*-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:-|–|to)\s*-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\)?)?/i,
    );

    if (!match) continue;

    let rawName = match[1].replace(/[:=-]+$/, "").trim();

    if (/^WBC\)\s*Count$/i.test(rawName)) {
      rawName = "White Blood Cell (WBC) Count";
    }
    if (!rawName || rawName.length < 2) continue;

    if (
      /^(?:page|date|dob|age|patient|doctor|specimen|collected|reported|report|id|phone|fax)\b/i.test(
        rawName,
      )
    ) {
      continue;
    }

    const valueStr = match[2];
    const numericValue = Number(valueStr.replace(/,/g, ""));
    const candidateUnit = match[3]?.trim() ?? null;

    const unit =
      candidateUnit && (KNOWN_UNIT_RE.test(candidateUnit) || /[/%]/.test(candidateUnit))
        ? candidateUnit
        : null;

    const referenceRange = match[4]?.trim() ?? null;

    const dedupeKey = `${rawName.toLowerCase()}::${valueStr}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      testName: rawName,
      value: valueStr,
      numericValue: Number.isNaN(numericValue) ? null : numericValue,
      unit,
      referenceRange,
      status: evaluateStatus(Number.isNaN(numericValue) ? null : numericValue, referenceRange),
      explanation: explainTestName(rawName),
    });
  }

  return results;
}

/**
 * Extracts text from a PDF or image file in the browser using pdfjs-dist and Tesseract.js OCR.
 */
export async function extractTextFromLabFile(
  file: File,
  onProgress?: (msg: string) => void,
): Promise<{ text: string; method: "pdf-text" | "pdf-ocr" | "image-ocr" }> {
  const check = validateLabFile(file);
  if (!check.ok) {
    throw new Error(check.error);
  }

  if (check.kind === "pdf") {
    onProgress?.("Reading PDF document…");
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();

    const buffer = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: buffer }).promise;
    const maxPages = Math.min(doc.numPages, 10);
    const pageTexts: string[] = [];

    for (let i = 1; i <= maxPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let pageStr = "";
      let prevY: number | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const y = Array.isArray(item.transform) ? Number(item.transform[5]) : null;
        if (prevY !== null && y !== null && Math.abs(y - prevY) > 2) {
          pageStr += "\n";
        } else if (pageStr && !pageStr.endsWith("\n") && !pageStr.endsWith(" ")) {
          pageStr += " ";
        }
        pageStr += item.str;
        if ("hasEOL" in item && item.hasEOL) {
          pageStr += "\n";
        }
        if (y !== null) prevY = y;
      }
      const trimmed = pageStr.trim();
      if (trimmed) pageTexts.push(trimmed);
    }

    const combined = pageTexts.join("\n").trim();
    if (combined.length >= 20) {
      return { text: combined, method: "pdf-text" };
    }

    // Fallback to OCR for scanned PDFs
    onProgress?.("Scanned PDF detected — running OCR on pages…");
    const { createWorker } = await import("tesseract.js");
    const worker = await createWorker("eng");
    const ocrTexts: string[] = [];
    try {
      const ocrPages = Math.min(doc.numPages, 4);
      for (let i = 1; i <= ocrPages; i++) {
        onProgress?.(`Running OCR on PDF page ${i} of ${ocrPages}…`);
        const page = await doc.getPage(i);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const { data } = await worker.recognize(canvas);
        if (data.text.trim()) ocrTexts.push(data.text.trim());
      }
    } finally {
      await worker.terminate();
    }

    return { text: ocrTexts.join("\n").trim(), method: "pdf-ocr" };
  }

  // Image OCR (JPG, JPEG, PNG)
  onProgress?.("Running OCR on uploaded image…");
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(file);
    return { text: data.text.trim(), method: "image-ocr" };
  } finally {
    await worker.terminate();
  }
}
