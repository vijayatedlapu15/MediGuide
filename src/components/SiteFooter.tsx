import { Link } from "@tanstack/react-router";
import { Logo } from "./Logo";
import { Disclaimer } from "./Disclaimer";

export function SiteFooter() {
  return (
    <footer className="border-t bg-surface print:hidden">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="md:col-span-2">
            <Logo />
            <p className="mt-3 max-w-sm text-sm text-muted-foreground">
              Clearer health information, when you need it. MediGuide AI helps you understand health
              information and prepare for conversations with clinicians.
            </p>
          </div>
          <nav aria-label="Legal">
            <h3 className="text-sm font-semibold text-foreground">Legal</h3>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link to="/privacy" className="text-muted-foreground hover:text-foreground">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="text-muted-foreground hover:text-foreground">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/disclaimer" className="text-muted-foreground hover:text-foreground">
                  Medical Disclaimer
                </Link>
              </li>
              <li>
                <Link to="/accessibility" className="text-muted-foreground hover:text-foreground">
                  Accessibility
                </Link>
              </li>
            </ul>
          </nav>
          <nav aria-label="Company">
            <h3 className="text-sm font-semibold text-foreground">Contact</h3>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link to="/contact" className="text-muted-foreground hover:text-foreground">
                  Contact us
                </Link>
              </li>
              <li>
                <Link to="/how-it-works" className="text-muted-foreground hover:text-foreground">
                  How it works
                </Link>
              </li>
            </ul>
          </nav>
        </div>

        <div className="mt-10">
          <Disclaimer variant="compact" />
        </div>

        <p className="mt-6 text-xs text-muted-foreground">
          © {new Date().getFullYear()} MediGuide AI. Not a substitute for professional medical care.
        </p>
      </div>
    </footer>
  );
}
