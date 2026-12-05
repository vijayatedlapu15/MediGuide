import type { AppointmentRecord } from "./appointments.functions";

export async function exportAppointmentPdf(appointment: AppointmentRecord): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 52;
    }
  };

  const addSection = (heading: string, body: string | undefined | null) => {
    if (!body || !body.trim()) return;
    ensureSpace(44);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(30, 58, 95);
    doc.text(heading, margin, y);
    y += 16;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(35, 45, 60);
    const lines = doc.splitTextToSize(body.trim(), maxWidth) as string[];
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin, y);
      y += 14;
    }
    y += 10;
  };

  // Header bar
  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, pageWidth, 38, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text("MediGuide AI — Appointment Preparation Summary", margin, 24);

  y = 64;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(20, 32, 50);
  const titleLines = doc.splitTextToSize(appointment.title, maxWidth) as string[];
  for (const l of titleLines) {
    doc.text(l, margin, y);
    y += 22;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(90, 102, 120);
  const metaParts: string[] = [];
  if (appointment.clinician) metaParts.push(`Clinician: ${appointment.clinician}`);
  if (appointment.scheduled_for) {
    metaParts.push(`Date/Time: ${new Date(appointment.scheduled_for).toLocaleString()}`);
  }
  metaParts.push(`Prepared: ${new Date().toLocaleDateString()}`);
  doc.text(metaParts.join("   |   "), margin, y);
  y += 18;

  doc.setDrawColor(215, 224, 234);
  doc.line(margin, y, pageWidth - margin, y);
  y += 20;

  addSection("Primary Reason for Visit", appointment.reason);
  addSection("Visit Summary", appointment.details.summary);
  addSection("Health Concerns", appointment.details.concerns);
  addSection("Symptoms & Timeline", appointment.details.symptoms);
  addSection("Relevant Medical History", appointment.details.medicalHistory);
  addSection("Medication Notes", appointment.details.medicationNotes);
  addSection("Laboratory Report Notes", appointment.details.labNotes);

  if (appointment.questions && appointment.questions.length > 0) {
    ensureSpace(44);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(30, 58, 95);
    doc.text("Questions to Ask My Clinician", margin, y);
    y += 16;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(35, 45, 60);
    appointment.questions.forEach((q, idx) => {
      const qLines = doc.splitTextToSize(`${idx + 1}. ${q}`, maxWidth - 10) as string[];
      ensureSpace(qLines.length * 14 + 6);
      for (const l of qLines) {
        doc.text(l, margin + 6, y);
        y += 14;
      }
      y += 4;
    });
  }

  // Disclaimer footer on last page
  ensureSpace(48);
  y += 12;
  doc.setDrawColor(215, 224, 234);
  doc.line(margin, y, pageWidth - margin, y);
  y += 14;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 110, 125);
  const disclaimerLines = doc.splitTextToSize(
    "Prepared with MediGuide AI for educational and appointment communication purposes only. Not a medical record or diagnosis.",
    maxWidth,
  ) as string[];
  for (const l of disclaimerLines) {
    doc.text(l, margin, y);
    y += 11;
  }

  const slug = appointment.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 48);
  doc.save(`${slug || "appointment"}-summary.pdf`);
}
