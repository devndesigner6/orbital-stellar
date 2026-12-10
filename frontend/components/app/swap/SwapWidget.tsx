"use client";

import { useEffect, useState } from "react";
import { ArrowDown } from "@phosphor-icons/react";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { POOL, POOL_LABEL, TOKENS, EXPLORER, decimal, units, read, u32, i128, invoke, server } from "@/lib/stellar";
import { minimumOutput } from "@/lib/stellar-amounts";
import { reflectorPrices } from "@/lib/reflector";

export function SwapWidget() {
  const { owner, pool, wallet, connect, submit, transactions, error: rpcError } = useStellar();
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const [input, setInput] = useState("");
  const [slippage, setSlippage] = useState("10");
  const [quote, setQuote] = useState<{ output: bigint; fee: bigint; input: string; from: number; to: number; time: number } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [prices, setPrices] = useState<Awaited<ReturnType<typeof reflectorPrices>>>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState("");

  useEffect(() => {
    let live = true;
    const update = () => reflectorPrices().then((result) => { if (live) setPrices(result); }).catch(() => { if (live) setPrices(null); });
    void update();
    const timer = setInterval(() => void update(), 60_000);
    return () => { live = false; clearInterval(timer); };
  }, []);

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
  }, [input, from, to, pool]);

  const current = quote && quote.input === input && quote.from === from && quote.to === to ? quote : null;

  async function swap() {
    setBusy(true); setError(""); setHash("");
    try {
      if (!owner) { await connect(); return; }
      if (!quote || quote.input !== input || quote.from !== from || quote.to !== to || Date.now() - quote.time > 60_000) throw new Error("Refresh the quote before signing.");
      const amount = units(input);
      if (!wallet || wallet.balances[from] === null) throw new Error("Wait for your balance to load.");
      if (wallet.balances[from]! < amount) throw new Error("Your token balance is too low.");
      if (!/^\d+$/.test(slippage)) throw new Error("Enter slippage in whole basis points.");
      const minimum = minimumOutput(quote.output, Number(slippage));
      const { sequence } = await server.getLatestLedger();
      const result = await submit("Swap", () => invoke(owner, "swap", [u32(from), u32(to), i128(amount), i128(minimum), u32(sequence + 12)]));
      setHash(result); setInput("");
    } catch (error) { setError(error instanceof Error ? error.message : "Swap failed."); }
    finally { setBusy(false); }
  }

  return <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,480px)] gap-8 lg:gap-20 py-10 sm:py-16" style={{ color: color.textPrimary }}>
    <div>
      <p className="text-xs uppercase tracking-widest mb-5" style={{ color: color.textMuted }}>Stellar Testnet / Stablecoin liquidity</p>
      <h1 className="text-5xl sm:text-7xl tracking-tight mb-6">One pool.<br />Your depth.</h1>
      <p className="max-w-md text-lg leading-relaxed" style={{ color: color.textSecondary }}>Swap {POOL_LABEL} through one Soroban pool. Liquidity from every depeg band trades along a single curve, and the contract quotes the exact output before you sign.</p>
      <div className="mt-10 border-t py-5" style={{ borderColor: color.border }}>
        <p className="text-xs uppercase tracking-widest mb-4">Reflector / USD reference</p>
        {TOKENS.map((token, index) => <div key={token.symbol} className="flex justify-between max-w-md py-2">
          <span>{token.symbol}</span><span>{prices?.[index] ? `$${prices[index]!.price}${prices[index]!.stale ? " · Stale" : Number(prices[index]!.deltaBps) <= -100 ? " · Breaker tripped" : ""}` : "Feed unavailable"}</span>
        </div>)}
        <p className="text-xs mt-3" style={{ color: color.textMuted }}>The pool reads the same Reflector feed on-chain and refuses to buy an asset priced below $0.99. Missing or stale feeds never block a swap.</p>
      </div>
    </div>
    <div className="flex flex-col gap-px self-start">
      <div className="flex justify-between px-6 py-4" style={{ backgroundColor: color.surface1 }}><h2>Swap</h2><span className="text-xs">Stellar Testnet</span></div>
      <div className="px-6 py-5" style={{ backgroundColor: color.surface1 }}>
        <label htmlFor="swap-amount" className="text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>You pay</label>
        <div className="flex gap-3 items-center mt-3"><input id="swap-amount" inputMode="decimal" value={input} onChange={(event) => setInput(event.target.value)} disabled={busy} placeholder="0.00" className="bg-transparent text-3xl w-full min-w-0 outline-none" /><select aria-label="Input token" value={from} onChange={(event) => { const next = Number(event.target.value); if (next === to) setTo(from); setFrom(next); }} disabled={busy} style={{ backgroundColor: color.surface2 }} className="p-2">{TOKENS.map((token, index) => <option value={index} key={token.symbol}>{token.symbol}</option>)}</select></div>
        <p className="text-xs mt-3" style={{ color: color.textMuted }}>Balance: {wallet?.balances[from] != null ? decimal(wallet.balances[from]!) : owner ? "Unavailable" : "Connect wallet"}</p>
      </div>
      <button aria-label="Reverse swap direction" className="self-center p-3" disabled={busy} onClick={() => { setFrom(to); setTo(from); }}><ArrowDown size={18} /></button>
      <div className="px-6 py-5" style={{ backgroundColor: color.surface1 }}><div className="flex justify-between items-center"><p className="text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>You receive</p><select aria-label="Output token" value={to} onChange={(event) => { const next = Number(event.target.value); if (next === from) setFrom(to); setTo(next); }} disabled={busy} style={{ backgroundColor: color.surface2 }} className="p-2">{TOKENS.map((token, index) => <option value={index} key={token.symbol}>{token.symbol}</option>)}</select></div><p className="text-3xl mt-3" aria-live="polite">{quoting ? "Quoting…" : current ? decimal(current.output) : "0.00"}</p></div>
      <div className="px-6 py-5 space-y-4" style={{ backgroundColor: color.surface1 }}>
        <label className="flex justify-between items-center gap-4">Slippage (bps)<input aria-label="Slippage in basis points" inputMode="numeric" value={slippage} onChange={(event) => setSlippage(event.target.value)} disabled={busy} className="w-20 p-2" style={{ backgroundColor: color.surface2 }} /></label>
        <p className="text-sm">Fee: {current ? `${decimal(current.fee)} ${TOKENS[from].symbol}` : pool ? `${pool.fee / 100} bp` : "Reading…"}</p>
        {current && <p className="text-sm">Peg deviation including fee: {((units(current.input) - current.output) * 10_000n / units(current.input)).toString()} bps</p>}
        <button onClick={() => void swap()} disabled={busy || (!!owner && (!current || quoting))} className="w-full py-4 disabled:opacity-40" style={{ backgroundColor: color.textPrimary, color: color.bg }}>{busy ? "Awaiting wallet and network…" : owner ? "Review and swap" : "Connect Wallet"}</button>
        {(error || rpcError) && <p role="alert" className="text-sm" style={{ color: color.error }}>{error || rpcError}</p>}
        {hash && <div className="text-sm space-y-2"><p role="status">{transactions.find((transaction) => transaction.hash === hash)?.status ?? "Submitted"}</p><a className="block underline break-all" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction ↗</a></div>}
      </div>
    </div>
  </div>;
}
