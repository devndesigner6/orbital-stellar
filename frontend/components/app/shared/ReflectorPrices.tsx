"use client";

import { useEffect, useState } from "react";
import { color } from "@/constants";
import { useT } from "@/lib/i18n";
import { NO_FEED, reflectorPrices, type ReflectorReading } from "@/lib/reflector";
import { TOKENS } from "@/lib/stellar";

const list = (symbols: string[], and: string) =>
  symbols.length < 2 ? symbols.join("") : `${symbols.slice(0, -1).join(", ")} ${and} ${symbols.at(-1)}`;

/** Live Reflector USD prices for the pool assets, and which of them the on-chain breaker can guard. */
export function ReflectorPrices() {
  const t = useT();
  const [prices, setPrices] = useState<ReflectorReading[] | undefined>(undefined);

  useEffect(() => {
    let live = true;
    const update = (force = false) => { if (force || !document.hidden) void reflectorPrices().then((result) => { if (live) setPrices(result); }); };
    update(true);
    const timer = setInterval(() => update(), 60_000);
    return () => { live = false; clearInterval(timer); };
  }, []);

  const and = t("and", "y");
  const uncovered = prices ? TOKENS.filter((_, index) => prices[index] === NO_FEED).map((token) => token.symbol) : [];
  const covered = prices ? TOKENS.filter((_, index) => prices[index] && prices[index] !== NO_FEED).map((token) => token.symbol) : [];
  const unreachable = prices ? TOKENS.some((_, index) => prices[index] === null) : false;

  return <div>
    {TOKENS.map((token, index) => {
      const reading = prices?.[index];
      const text = prices === undefined ? t("Reading…", "Leyendo…")
        : reading === NO_FEED ? t("No Testnet feed", "Sin feed en Testnet")
        : !reading ? t("Feed unavailable", "Feed no disponible")
        : `$${reading.price}${reading.stale ? t(" · Stale", " · Desactualizado") : reading.tripped ? t(" · Breaker tripped", " · Freno activado") : ""}`;
      return <div key={token.symbol} className="flex justify-between py-2"><span>{token.symbol}</span><span className="font-mono" style={{ color: reading && reading !== NO_FEED ? color.textPrimary : color.textMuted }}>{text}</span></div>;
    })}
    <p className="text-xs mt-3 leading-5" style={{ color: color.textMuted }}>
      {covered.length > 0 && t(
        `The pool reads this Reflector oracle on-chain and refuses to buy ${list(covered, and)} priced below $0.99. `,
        `El pool lee este oráculo de Reflector en la cadena y se niega a comprar ${list(covered, and)} con precio bajo $0.99. `,
      )}
      {uncovered.length > 0 && t(
        `Reflector's Testnet oracle publishes no price for ${list(uncovered, and)}, so ${uncovered.length > 1 ? "they trade" : "it trades"} with band floors as the only depeg protection. `,
        `El oráculo de Reflector en Testnet no publica precio para ${list(uncovered, and)}, así que ${uncovered.length > 1 ? "operan" : "opera"} solo con el piso de cada banda como protección. `,
      )}
      {unreachable && t("Reflector could not be read just now; retrying every minute. ", "No se pudo leer Reflector ahora; se reintenta cada minuto. ")}
      {t("A missing or stale price never blocks a swap.", "Un precio ausente o desactualizado nunca bloquea un swap.")}
    </p>
  </div>;
}
