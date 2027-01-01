import { describe, expect, it } from "vitest";
import { parseLabText, validateLabFile } from "@/lib/lab-parser";
import { detectEmergencyRedFlags } from "@/lib/ai.server";
import { parseAppointmentNotes } from "@/lib/appointments.functions";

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
