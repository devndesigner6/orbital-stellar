"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useStellar } from "@/components/providers/StellarProvider";
import { color, typography } from "@/constants";
import { List as Menu, X } from "@phosphor-icons/react";
import { setLang, useLang, useT } from "@/lib/i18n";

const LINKS = [
  { href: "/app/save",         label: "Save",         es: "Ahorrar"       },
  { href: "/app/swap",         label: "Swap",         es: "Swap"          },
  { href: "/app/pools",        label: "Pools",        es: "Pools"         },
  { href: "/app/positions",    label: "Positions",    es: "Posiciones"    },
  { href: "/app/transactions", label: "Transactions", es: "Transacciones" },
] as const;

function short(addr: string) {
  return addr.slice(0, 6) + "…" + addr.slice(-4);
}

// Deterministic wallet avatar: a 2-stop gradient seeded by the address.
function avatarGradient(addr: string) {
  const seed = [...addr].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 0) >>> 0;
  const h1 = seed % 360;
  const h2 = (seed >>> 8) % 360;
  return `linear-gradient(135deg, hsl(${h1} 70% 56%), hsl(${h2} 72% 46%))`;
}

export function AppNav() {
  const pathname = usePathname();
  const { owner: address, connect, connectPasskey, disconnect } = useStellar();
  const isConnected = !!address;
  const [isPending, setPending] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === pathname;
  const showConnectedWallet = isConnected && address;
  const lang = useLang();
  const t = useT();
  // Screen readers pick pronunciation from <html lang>, which the server renders as "en".
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  return (
    <>
      <nav
        className="sticky top-0 z-40 flex items-center h-14 px-4 md:px-12 gap-4 sm:gap-8"
        style={{
          backgroundColor: color.bg,
        }}
      >
        <Link href="/" aria-label="Orbital home" className="flex items-center shrink-0">
          <span
            role="img"
            aria-label="Orbital"
            style={{
              display: "inline-block",
              width: 26,
              height: 26,
              backgroundColor: color.textPrimary,
              WebkitMaskImage: "url(/logo.svg)",
              maskImage: "url(/logo.svg)",
              WebkitMaskSize: "contain",
              maskSize: "contain",
              WebkitMaskRepeat: "no-repeat",
              maskRepeat: "no-repeat",
              WebkitMaskPosition: "center",
              maskPosition: "center",
            }}
          />
        </Link>

        <div className="hidden sm:flex items-center gap-6 shrink-0">
          {LINKS.map(({ href, label, es }) => {
            const active =
              pathname === href ||
              (href !== "/app/swap" && pathname.startsWith(href)) ||
              (href === "/app/pools" && pathname.startsWith("/app/pool/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                style={{
                  fontFamily: typography.p2.family,
                  fontSize: typography.p2.size,
                  letterSpacing: "-0.01em",
                  color: active ? color.textPrimary : color.textMuted,
                }}
              >
                {lang === "es" ? es : label}
              </Link>
            );
          })}
        </div>

        {/* push everything below to the right end */}
        <div className="flex-1" />

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            onClick={() => setLang(lang === "es" ? "en" : "es")}
            aria-label={lang === "es" ? "Switch to English" : "Cambiar a español"}
            className="h-9 px-2"
            style={{ color: color.textMuted, fontFamily: "var(--font-mono)", fontSize: "11px", cursor: "pointer" }}
          >
            {lang === "es" ? "EN" : "ES"}
          </button>
          {showConnectedWallet ? (
            <button
              onClick={() => disconnect()}
              aria-label={`Disconnect ${"Stellar"} wallet ${short(address)}`}
              className="flex items-center gap-2 h-9 px-3 hover:bg-(--color-surface-3) transition-colors"
              style={{
                color: color.textPrimary,
                backgroundColor: color.surface2,
                fontFamily: "var(--font-mono)",
                fontSize: "11px",
                letterSpacing: "0.02em",
                cursor: "pointer",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <span
                aria-hidden
                style={{ width: 16, height: 16, borderRadius: "50%", background: avatarGradient(address), flexShrink: 0 }}
              />
              {short(address)}
            </button>
          ) : (<>
            <details className="relative">
              <summary
                className="flex items-center h-9 px-2 sm:px-3 list-none hover:bg-(--color-surface-3) transition-colors"
                style={{ backgroundColor: color.surface2, color: color.textPrimary, fontFamily: typography.p2.family, fontSize: typography.p2.size, letterSpacing: "-0.01em", cursor: isPending ? "not-allowed" : "pointer", whiteSpace: "nowrap", pointerEvents: isPending ? "none" : undefined }}
              >
                Passkey
              </summary>
              <div className="absolute right-0 top-10 z-50 flex flex-col min-w-56" style={{ backgroundColor: color.surface2 }}>
                {([[t("Create passkey account", "Crear cuenta con passkey"), true], [t("Use existing passkey", "Usar passkey existente"), false]] as const).map(([label, create]) => (
                  <button
                    key={label}
                    onClick={async (event) => {
                      event.currentTarget.closest("details")?.removeAttribute("open");
                      setPending(true); setWalletError("");
                      try { await connectPasskey(create); } catch (error) { setWalletError(error instanceof Error ? error.message : "Passkey connection failed."); }
                      finally { setPending(false); }
                    }}
                    className="text-left px-4 py-3 hover:bg-(--color-surface-3) transition-colors"
                    style={{ color: color.textPrimary, fontFamily: typography.p2.family, fontSize: typography.p2.size, cursor: "pointer" }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </details>
            <button
              onClick={async () => {
                setPending(true); setWalletError("");
                try { await connect(); } catch (error) { setWalletError(error instanceof Error ? error.message : "Wallet connection failed."); }
                finally { setPending(false); }
              }}
              disabled={isPending}
              className="flex items-center h-9 px-3 sm:px-4"
              style={{
                backgroundColor: color.textPrimary,
                color: color.bg,
                opacity: isPending ? 0.6 : 1,
                fontFamily: typography.p2.family,
                fontSize: typography.p2.size,
                letterSpacing: "-0.01em",
                cursor: isPending ? "not-allowed" : "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {isPending ? t("Connecting…", "Conectando…") : <><span className="sm:hidden">{t("Connect", "Conectar")}</span><span className="hidden sm:inline">{t("Connect Wallet", "Conectar billetera")}</span></>}
            </button>
          </>)}

          <button
            className="sm:hidden flex items-center justify-center w-9 h-9"
            onClick={() => setMenuPath(menuOpen ? null : pathname)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
            aria-controls="app-mobile-menu"
          >
            {menuOpen
              ? <X size={16} color={color.textPrimary} weight="regular" />
              : <Menu size={16} color={color.textPrimary} weight="regular" />}
          </button>
        </div>
      </nav>


      {walletError && <p role="alert" className="px-4 md:px-12 py-2" style={{ color: color.error }}>{walletError}</p>}
      {menuOpen && (
        <div
          id="app-mobile-menu"
          className="sm:hidden fixed top-14 left-0 right-0 z-50 px-4 md:px-12 py-4"
          style={{ backgroundColor: color.bg }}
        >
          {LINKS.map(({ href, label, es }) => {
            const active =
              pathname === href ||
              (href !== "/app/swap" && pathname.startsWith(href)) ||
              (href === "/app/pools" && pathname.startsWith("/app/pool/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuPath(null)}
                className="flex items-center py-3"
                style={{
                  fontFamily: typography.p2.family,
                  fontSize: "16px",
                  letterSpacing: "-0.01em",
                  color: active ? color.textPrimary : color.textMuted,
                }}
              >
                {lang === "es" ? es : label}
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}

