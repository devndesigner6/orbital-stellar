import { typography } from "@/constants";

/** Symbols with a hand-supplied SVG in `public/icons/`. These are full-bleed
 *  32x32 discs with the glyph already on top, so they need no backing shape
 *  unlike the @token-icons variants, which are either outline art or a knockout
 *  that has to be composited over a disc. */
const CUSTOM_ICONS = new Set(["USDC", "USDT", "DAI", "FRAX"]);

/** Brand colors, used only by the fallback badge for symbols with no SVG. */
export const TOKEN_COLORS: Record<string, string> = {
  USDC: "#2775CA",
  PYUSD: "#0070E0",
  BUSDC: "#2775CA",
  USDT: "#26A17B",
  DAI: "#F4B731",
  FRAX: "#BFBFBF",
  CRVUSD: "#FF6B35",
  USDS: "#7C5CFC",
};

export function tokenColor(symbol: string, fallback = "#555"): string {
  return TOKEN_COLORS[symbol.toUpperCase()] ?? fallback;
}

/** A token's icon, or a colored initials badge if we have no SVG for it. */
export function TokenIcon({
  symbol,
  size = 22,
  color: override,
}: {
  symbol: string;
  size?: number;
  /** Overrides the fallback badge color (ignored when an SVG exists). */
  color?: string;
}) {
  const upper = symbol.toUpperCase();

  return CUSTOM_ICONS.has(upper) ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/icons/${upper}.svg`}
      alt={upper}
      width={size}
      height={size}
      style={{ display: "block", width: size, height: size, flexShrink: 0 }}
    />
  ) : (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        backgroundColor: override ?? tokenColor(symbol),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        lineHeight: 1,
        fontSize: Math.max(6, size * 0.38),
        color: "#fff",
        fontFamily: typography.caption.family,
        fontWeight: 700,
      }}
    >
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}
