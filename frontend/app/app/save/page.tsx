"use client";

import { useEffect, useState } from "react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { StellarLiquidity } from "@/components/app/lp/StellarLiquidity";
import { BAND_BPS, FULL_RANGE_BAND, bandLabel } from "@/lib/bands";
import { reflectorPrices } from "@/lib/reflector";
import { useT } from "@/lib/i18n";
import { POOL_LABEL, TOKENS, decimal } from "@/lib/stellar";

// Three protection levels mapped onto the pool's fixed depeg bands.
const LEVELS = [
  { band: BAND_BPS.indexOf(9900), en: "Steady", es: "Estable", noteEn: "Earns the most near $1. Stops trading the moment any coin slips under $0.99.", noteEs: "Gana más cerca de $1. Deja de operar apenas una moneda baja de $0.99." },
  { band: BAND_BPS.indexOf(9500), en: "Balanced", es: "Equilibrado", noteEn: "Keeps earning through small wobbles. Stops trading under $0.95.", noteEs: "Sigue ganando en oscilaciones pequeñas. Deja de operar bajo $0.95." },
  { band: FULL_RANGE_BAND, en: "Always on", es: "Siempre activo", noteEn: "Trades at every price. Earns the least per dollar and is never switched off.", noteEs: "Opera a cualquier precio. Gana menos por dólar y nunca se apaga." },
];

export default function SavePage() {
  const t = useT();
  const { wallet } = useStellar();
  const [level, setLevel] = useState(1);
  const [prices, setPrices] = useState<Awaited<ReturnType<typeof reflectorPrices>>>(null);
  const band = LEVELS[level].band;
  const floor = BAND_BPS[band] / 10_000;

  useEffect(() => {
    let live = true;
    reflectorPrices().then((result) => { if (live) setPrices(result); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const held = wallet?.holdings.filter((holding) => holding.r > 0n) ?? [];
  const sum = (pick: (holding: (typeof held)[number]) => bigint[] | null) =>
    TOKENS.map((_, index) => held.reduce((total, holding) => total + (pick(holding)?.[index] ?? 0n), 0n));
  const saved = sum((holding) => holding.claimable);
  const earned = sum((holding) => holding.fees);
  const total = (values: bigint[]) => decimal(values.reduce((a, b) => a + b, 0n));

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-10 max-w-2xl">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / {t("Save", "Ahorrar")}</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-4">{t("Earn on digital dollars, with a floor you choose", "Gana con dólares digitales, con un piso que tú eliges")}</h1>
      <p className="text-sm leading-6" style={{ color: color.textMuted }}>{t(
        `Your dollars sit in one pool of ${POOL_LABEL} and earn a fee on every swap. Pick how far a coin may fall before your savings stop trading. Below that floor the pool no longer sells you more of the falling coin, so a depeg cannot drain your deposit into it.`,
        `Tus dólares quedan en un pool de ${POOL_LABEL} y ganan una comisión en cada swap. Elige cuánto puede caer una moneda antes de que tus ahorros dejen de operar. Bajo ese piso el pool ya no te vende más de la moneda que cae, así una pérdida de paridad no vacía tu depósito hacia ella.`,
      )}</p>
    </header>

    {held.length > 0 && <div className="grid sm:grid-cols-2 gap-px mb-10" style={{ backgroundColor: color.borderSubtle }}>
      <div className="p-6" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>{t("Your savings now", "Tus ahorros ahora")}</p><p className="font-mono text-3xl tabular-nums">${total(saved)}</p><p className="text-xs mt-2" style={{ color: color.textMuted }}>{TOKENS.map((token, index) => `${decimal(saved[index])} ${token.symbol}`).join(" · ")}</p></div>
      <div className="p-6" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>{t("Fees earned, not yet collected", "Comisiones ganadas, sin cobrar")}</p><p className="font-mono text-3xl tabular-nums">${total(earned)}</p><p className="text-xs mt-2" style={{ color: color.textMuted }}>{t("Collect them from Positions.", "Cóbralas en Posiciones.")}</p></div>
    </div>}

    <h2 className="text-xl mb-4">{t("1. Choose your protection", "1. Elige tu protección")}</h2>
    <div className="grid sm:grid-cols-3 gap-px mb-10" role="radiogroup" style={{ backgroundColor: color.borderSubtle }}>{LEVELS.map((option, index) =>
      <button key={option.band} role="radio" aria-checked={index === level} onClick={() => setLevel(index)} className="p-6 text-left"
        style={{ backgroundColor: index === level ? color.surface2 : color.surface1, outline: index === level ? `1px solid ${color.textPrimary}` : "none" }}>
        <p className="text-lg mb-1">{t(option.en, option.es)}</p>
        <p className="font-mono text-xs mb-3" style={{ color: color.textMuted }}>{t("Floor", "Piso")}: {option.band === FULL_RANGE_BAND ? t("none", "ninguno") : bandLabel(option.band)}</p>
        <p className="text-sm leading-6" style={{ color: color.textSecondary }}>{t(option.noteEn, option.noteEs)}</p>
      </button>)}
    </div>

    <div className="grid lg:grid-cols-2 gap-10">
      <div>
        <h2 className="text-xl mb-4">{t("2. Deposit", "2. Deposita")}</h2>
        <StellarLiquidity fixedBand={band} />
      </div>
      <div>
        <h2 className="text-xl mb-4">{t("What if a coin depegs?", "¿Y si una moneda pierde la paridad?")}</h2>
        <div className="p-6 space-y-4 text-sm leading-6" style={{ backgroundColor: color.surface1 }}>
          <p>{floor > 0
            ? t(`Above $${floor.toFixed(2)} your deposit keeps trading and earning. If any coin falls under $${floor.toFixed(2)}, your band pins at its boundary and stops trading until prices come back.`,
                `Sobre $${floor.toFixed(2)} tu depósito sigue operando y ganando. Si una moneda cae bajo $${floor.toFixed(2)}, tu banda queda fija en su límite y deja de operar hasta que los precios vuelvan.`)
            : t("This level never stops trading. It earns through any depeg but can end up holding more of a falling coin.",
                "Este nivel nunca deja de operar. Gana durante cualquier pérdida de paridad, pero puede terminar con más de la moneda que cae.")}</p>
          <p>{t("On top of that, the pool contract reads Reflector's on-chain USD prices and refuses to buy any coin priced under $0.99, for every saver.",
                "Además, el contrato del pool lee los precios en USD de Reflector en la cadena y se niega a comprar cualquier moneda bajo $0.99, para todos los ahorristas.")}</p>
          <div className="border-t pt-4" style={{ borderColor: color.borderSubtle }}>
            <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>{t("Reflector prices now", "Precios de Reflector ahora")}</p>
            {TOKENS.map((token, index) => <div key={token.symbol} className="flex justify-between py-1"><span>{token.symbol}</span><span className="font-mono">{prices?.[index] ? `$${prices[index]!.price}${prices[index]!.stale ? t(" · stale", " · desactualizado") : ""}` : t("No feed", "Sin feed")}</span></div>)}
          </div>
        </div>
      </div>
    </div>
  </section>;
}
