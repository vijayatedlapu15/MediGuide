import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export const Route = createFileRoute("/accessibility")({
  head: () => ({
    meta: [
      { title: "Accessibility — MediGuide AI" },
      {
        name: "description",
        content:
          "MediGuide AI is designed to be usable by everyone. Keyboard navigation, visible focus, semantic HTML and high-contrast text.",
      },
      { property: "og:title", content: "Accessibility — MediGuide AI" },
      {
        property: "og:description",
        content: "Our commitment to accessible healthcare technology.",
      },
    ],
  }),
  component: AccessibilityPage,
});

function AccessibilityPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Accessibility</h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">
          MediGuide AI is designed to be usable by as many people as possible. We work to meet
          modern web accessibility guidelines.
        </p>
        <ul className="mt-8 space-y-3 text-sm text-muted-foreground leading-relaxed">
          <li>• Keyboard navigation throughout the app</li>
          <li>• Visible focus indicators on every interactive control</li>
          <li>• ARIA labels and semantic HTML for screen readers</li>
          <li>• High-contrast text and color choices</li>
          <li>• Urgency communicated with icons and labels, never color alone</li>
          <li>• Support for light and dark themes</li>
        </ul>
        <p className="mt-8 text-sm text-muted-foreground">
          If you encounter an accessibility barrier, please{" "}
          <Link to="/contact" className="text-primary font-medium underline">
            contact us
          </Link>{" "}
          — we take these reports seriously.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
