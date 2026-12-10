import { color } from "@/constants";
import Link from "next/link";
import { POOL_LABEL } from "@/lib/stellar";

export function AppFooter() {
  return (
    <footer
      className="shrink-0 flex min-h-12 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 md:px-12"
    >
      <Link
        href="/#stellar"
        className="w-full underline underline-offset-4"
        style={{ fontFamily: "var(--font-mono)", fontSize: "10px", letterSpacing: "0.06em", color: color.textSecondary }}
      >
        Stellar Testnet
      </Link>
      <span
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: "10px",
          letterSpacing: "0.06em",
          color: color.textMuted,
        }}
      >
        {POOL_LABEL}
      </span>
      <span
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: "10px",
          letterSpacing: "0.06em",
          color: color.textMuted,
        }}
      >
        © 2026 ORBITAL · <a href="https://hemanthme.in" className="underline underline-offset-4">Hemanth Peddada</a>
      </span>
    </footer>
  );
}
