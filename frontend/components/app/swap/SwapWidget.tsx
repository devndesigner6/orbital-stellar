"use client";

import { useEffect, useState } from "react";
import { ArrowDown } from "@phosphor-icons/react";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { POOL, POOL_LABEL, TOKENS, EXPLORER, decimal, units, read, u32, i128, invoke, server, missingTrustline } from "@/lib/stellar";
import { minimumOutput } from "@/lib/stellar-amounts";
import { ReflectorPrices } from "@/components/app/shared/ReflectorPrices";
import { useT } from "@/lib/i18n";

export function SwapWidget() {
  const t = useT();
  const { owner, pool, wallet, connect, submit, transactions, error: rpcError } = useStellar();
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const [input, setInput] = useState("");
  const [slippage, setSlippage] = useState("10");
  const [quote, setQuote] = useState<{ output: bigint; fee: bigint; input: string; from: number; to: number; time: number } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState("");

  // Re-quote when reserves change, not every time the 30 s poll hands back a new pool object.
  const reserves = pool?.reserves.join();
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      setQuote(null); setError(""); setQuoting(false);
      if (!input || !POOL) return;
      let amount: bigint;
      try { amount = units(input); } catch (error) { setError((error as Error).message); return; }
      setQuoting(true);
      try {
        const { value } = await read(POOL!, "quote", [u32(from), u32(to), i128(amount)]);
        const [output, fee] = value as bigint[];
        if (typeof output !== "bigint" || output <= 0n || typeof fee !== "bigint") throw new Error("The pool returned an invalid quote.");
        if (live) setQuote({ output, fee, input, from, to, time: Date.now() });
      } catch (error) { if (live) setError(error instanceof Error && !error.message.startsWith("Stellar RPC") ? error.message : "No executable quote for this amount. Check the available reserves."); }
      finally { if (live) setQuoting(false); }
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [input, from, to, reserves]);

  const current = quote && quote.input === input && quote.from === from && quote.to === to ? quote : null;

  async function swap() {
    setBusy(true); setError(""); setHash("");
    try {
      if (!owner) { await connect(); return; }
      if (!quote || quote.input !== input || quote.from !== from || quote.to !== to || Date.now() - quote.time > 60_000) throw new Error("Refresh the quote before signing.");
      const amount = units(input);
      if (!wallet || wallet.balances[from] === null) throw new Error("Wait for your balance to load.");
      if (wallet.balances[to] === null && await missingTrustline(owner, to)) throw new Error(t(`Add a ${TOKENS[to].symbol} trustline first (Save page, Prepare your Stellar wallet). Without it the pool holds your payout until you claim it.`, `Primero agrega la línea de confianza de ${TOKENS[to].symbol} (página Ahorrar, Prepara tu billetera Stellar). Sin ella el pool retiene tu pago hasta que lo reclames.`));
      if (wallet.balances[from]! < amount) throw new Error("Your token balance is too low.");
      if (!/^\d+$/.test(slippage)) throw new Error("Enter slippage in whole basis points.");
      const minimum = minimumOutput(quote.output, Number(slippage));
      const { sequence } = await server.getLatestLedger();
      const result = await submit("Swap", () => invoke(owner, "swap", [u32(from), u32(to), i128(amount), i128(minimum), u32(sequence + 36)]));
      setHash(result); setInput("");
    } catch (error) { setError(error instanceof Error ? error.message : "Swap failed."); }
    finally { setBusy(false); }
  }

  return <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,480px)] gap-8 lg:gap-20 py-10 sm:py-16" style={{ color: color.textPrimary }}>
    <div>
      <p className="text-xs uppercase tracking-widest mb-5" style={{ color: color.textMuted }}>{t("Stellar Testnet / Stablecoin liquidity", "Stellar Testnet / Liquidez de stablecoins")}</p>
      <h1 className="text-5xl sm:text-7xl tracking-tight mb-6">{t("One pool.", "Un pool.")}<br />{t("Your depth.", "Tu profundidad.")}</h1>
      <p className="max-w-md text-lg leading-relaxed" style={{ color: color.textSecondary }}>{t(`Swap ${POOL_LABEL} through one Soroban pool. Liquidity from every depeg band trades along a single curve, and the contract quotes the exact output before you sign.`, `Intercambia ${POOL_LABEL} en un solo pool de Soroban. La liquidez de cada banda de paridad opera sobre una sola curva, y el contrato cotiza el monto exacto antes de que firmes.`)}</p>
      <div className="mt-10 border-t py-5" style={{ borderColor: color.border }}>
        <p className="text-xs uppercase tracking-widest mb-2">{t("Reflector / USD reference", "Reflector / referencia en USD")}</p>
        <div className="max-w-md"><ReflectorPrices /></div>
      </div>
    </div>
    <div className="flex flex-col gap-px self-start">
      <div className="flex justify-between px-6 py-4" style={{ backgroundColor: color.surface1 }}><h2>{t("Swap", "Intercambio")}</h2><span className="text-xs">Stellar Testnet</span></div>
      <div className="px-6 py-5" style={{ backgroundColor: color.surface1 }}>
        <label htmlFor="swap-amount" className="text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>{t("You pay", "Pagas")}</label>
        <div className="flex gap-3 items-center mt-3"><input id="swap-amount" inputMode="decimal" value={input} onChange={(event) => setInput(event.target.value)} disabled={busy} placeholder="0.00" className="bg-transparent text-3xl w-full min-w-0" /><select aria-label={t("Input token", "Token de entrada")} value={from} onChange={(event) => { const next = Number(event.target.value); if (next === to) setTo(from); setFrom(next); }} disabled={busy} style={{ backgroundColor: color.surface2 }} className="p-2">{TOKENS.map((token, index) => <option value={index} key={token.symbol}>{token.symbol}</option>)}</select></div>
        <p className="text-xs mt-3" style={{ color: color.textMuted }}>{t("Balance", "Saldo")}: {wallet?.balances[from] != null ? decimal(wallet.balances[from]!) : owner ? t("Unavailable", "No disponible") : t("Connect wallet", "Conecta tu billetera")}</p>
      </div>
      <button aria-label={t("Reverse swap direction", "Invertir dirección")} className="self-center p-3" disabled={busy} onClick={() => { setFrom(to); setTo(from); }}><ArrowDown size={18} /></button>
      <div className="px-6 py-5" style={{ backgroundColor: color.surface1 }}><div className="flex justify-between items-center"><p className="text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>{t("You receive", "Recibes")}</p><select aria-label={t("Output token", "Token de salida")} value={to} onChange={(event) => { const next = Number(event.target.value); if (next === from) setFrom(to); setTo(next); }} disabled={busy} style={{ backgroundColor: color.surface2 }} className="p-2">{TOKENS.map((token, index) => <option value={index} key={token.symbol}>{token.symbol}</option>)}</select></div><p className="text-3xl mt-3" aria-live="polite">{quoting ? t("Quoting…", "Cotizando…") : current ? decimal(current.output) : "0.00"}</p></div>
      <div className="px-6 py-5 space-y-4" style={{ backgroundColor: color.surface1 }}>
        <label className="flex justify-between items-center gap-4">{t("Slippage (bps)", "Deslizamiento (bps)")}<input aria-label={t("Slippage in basis points", "Deslizamiento en puntos básicos")} inputMode="numeric" value={slippage} onChange={(event) => setSlippage(event.target.value)} disabled={busy} className="w-20 p-2" style={{ backgroundColor: color.surface2 }} /></label>
        <p className="text-sm">{t("Fee", "Comisión")}: {current ? `${decimal(current.fee)} ${TOKENS[from].symbol}` : pool ? `${pool.fee / 100} bp` : t("Reading…", "Leyendo…")}</p>
        {current && <p className="text-sm">{t("Peg deviation including fee", "Desviación de paridad con comisión")}: {((units(current.input) - current.output) * 10_000n / units(current.input)).toString()} bps</p>}
        <button onClick={() => void swap()} disabled={busy || (!!owner && (!current || quoting))} className="w-full py-4 disabled:opacity-40" style={{ backgroundColor: color.textPrimary, color: color.bg }}>{busy ? t("Awaiting wallet and network…", "Esperando billetera y red…") : owner ? t("Review and swap", "Revisar e intercambiar") : t("Connect Wallet", "Conectar billetera")}</button>
        {(error || rpcError) && <p role="alert" className="text-sm" style={{ color: color.error }}>{error || rpcError}</p>}
        {hash && <div className="text-sm space-y-2"><p role="status">{transactions.find((transaction) => transaction.hash === hash)?.status ?? t("Submitted", "Enviada")}</p><a className="block underline break-all" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">{t("View transaction ↗", "Ver transacción ↗")}</a></div>}
      </div>
    </div>
  </div>;
}
