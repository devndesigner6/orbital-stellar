"use client";

import { useEffect, useState } from "react";
import { ArrowDown } from "@phosphor-icons/react";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { BANDS, POOL, TOKENS, EXPLORER, decimal, units, read, u32, i128, invoke, server } from "@/lib/stellar";
import { minimumOutput } from "@/lib/stellar-amounts";
import { reflectorPrices } from "@/lib/reflector";

export function SwapWidget() {
  const { owner, bands, wallet, connect, submit, transactions, error: rpcError } = useStellar();
  const [from, setFrom] = useState(0);
  const [band, setBand] = useState(1);
  const [input, setInput] = useState("");
  const [slippage, setSlippage] = useState("10");
  const [quote, setQuote] = useState<{ output: bigint; fee: bigint; input: string; from: number; band: number; time: number } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [prices, setPrices] = useState<Awaited<ReturnType<typeof reflectorPrices>>>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState("");
  const to = 1 - from;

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
        const { value } = await read(POOL!, "quote", [u32(band), u32(from), u32(to), i128(amount)]);
        const [output, fee] = value as bigint[];
        if (typeof output !== "bigint" || output <= 0n || typeof fee !== "bigint") throw new Error("The pool returned an invalid quote.");
        if (live) setQuote({ output, fee, input, from, band, time: Date.now() });
      } catch { if (live) setError("No executable quote for this amount and band. Check the available reserves."); }
      finally { if (live) setQuoting(false); }
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [input, band, from, to, bands]);

  const current = quote && quote.input === input && quote.from === from && quote.band === band ? quote : null;

  async function swap() {
    setBusy(true); setError(""); setHash("");
    try {
      if (!owner) { await connect(); return; }
      if (!quote || quote.input !== input || quote.from !== from || quote.band !== band || Date.now() - quote.time > 60_000) throw new Error("Refresh the quote before signing.");
      const amount = units(input);
      if (!wallet || wallet.balances[from] === null) throw new Error("Wait for your balance to load.");
      if (wallet.balances[from]! < amount) throw new Error("Your token balance is too low.");
      if (!/^\d+$/.test(slippage)) throw new Error("Enter slippage in whole basis points.");
      const minimum = minimumOutput(quote.output, Number(slippage));
      const { sequence } = await server.getLatestLedger();
      const result = await submit("Swap", () => invoke(owner, "swap", [u32(band), u32(from), u32(to), i128(amount), i128(minimum), u32(sequence + 12)]));
      setHash(result); setInput("");
    } catch (error) { setError(error instanceof Error ? error.message : "Swap failed."); }
    finally { setBusy(false); }
  }

  return <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,480px)] gap-8 lg:gap-20 py-10 sm:py-16" style={{ color: color.textPrimary }}>
    <div>
      <p className="text-xs uppercase tracking-widest mb-5" style={{ color: color.textMuted }}>Stellar Testnet / Stablecoin liquidity</p>
      <h1 className="text-5xl sm:text-7xl tracking-tight mb-6">One pool.<br />Your depth.</h1>
      <p className="max-w-md text-lg leading-relaxed" style={{ color: color.textSecondary }}>Swap USDC and PYUSD through Soroban. Choose a concentration band, review the contract quote, and sign with your Stellar wallet.</p>
      <div className="mt-10 border-t py-5" style={{ borderColor: color.border }}>
        <p className="text-xs uppercase tracking-widest mb-4">Reflector / USD reference</p>
        {TOKENS.map((token, index) => <div key={token.symbol} className="flex justify-between max-w-md py-2">
          <span>{token.symbol}</span><span>{prices?.[index] ? `$${prices[index]!.price}${prices[index]!.stale ? " · Stale" : ""}` : "Feed unavailable"}</span>
        </div>)}
        <p className="text-xs mt-3" style={{ color: color.textMuted }}>Oracle reference prices are separate from the executable pool quote.</p>
      </div>
    </div>
    <div className="flex flex-col gap-px self-start">
      <div className="flex justify-between px-6 py-4" style={{ backgroundColor: color.surface1 }}><h2>Swap</h2><span className="text-xs">Stellar Testnet</span></div>
      <div className="px-6 py-5" style={{ backgroundColor: color.surface1 }}>
        <label htmlFor="swap-amount" className="text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>You pay</label>
        <div className="flex gap-3 items-center mt-3"><input id="swap-amount" inputMode="decimal" value={input} onChange={(event) => setInput(event.target.value)} disabled={busy} placeholder="0.00" className="bg-transparent text-3xl w-full min-w-0 outline-none" /><select aria-label="Input token" value={from} onChange={(event) => setFrom(Number(event.target.value))} disabled={busy} style={{ backgroundColor: color.surface2 }} className="p-2">{TOKENS.map((token, index) => <option value={index} key={token.symbol}>{token.symbol}</option>)}</select></div>
        <p className="text-xs mt-3" style={{ color: color.textMuted }}>Balance: {wallet?.balances[from] != null ? decimal(wallet.balances[from]!) : owner ? "Unavailable" : "Connect wallet"}</p>
      </div>
      <button aria-label="Reverse swap direction" className="self-center p-3" disabled={busy} onClick={() => setFrom(to)}><ArrowDown size={18} /></button>
      <div className="px-6 py-5" style={{ backgroundColor: color.surface1 }}><p className="text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>You receive / {TOKENS[to].symbol}</p><p className="text-3xl mt-3" aria-live="polite">{quoting ? "Quoting…" : current ? decimal(current.output) : "0.00"}</p></div>
      <div className="px-6 py-5 space-y-4" style={{ backgroundColor: color.surface1 }}>
        <label className="flex justify-between items-center gap-4">Concentration<select value={band} onChange={(event) => setBand(Number(event.target.value))} disabled={busy} style={{ backgroundColor: color.surface2 }} className="p-2">{BANDS.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
        <label className="flex justify-between items-center gap-4">Slippage (bps)<input aria-label="Slippage in basis points" inputMode="numeric" value={slippage} onChange={(event) => setSlippage(event.target.value)} disabled={busy} className="w-20 p-2" style={{ backgroundColor: color.surface2 }} /></label>
        <p className="text-sm">Fee: {current ? `${decimal(current.fee)} ${TOKENS[from].symbol}` : "1 bp, rounded up"}</p>
        {current && <p className="text-sm">Peg deviation including fee: {((units(current.input) - current.output) * 10_000n / units(current.input)).toString()} bps</p>}
        <button onClick={() => void swap()} disabled={busy || (!!owner && (!current || quoting))} className="w-full py-4 disabled:opacity-40" style={{ backgroundColor: color.textPrimary, color: color.bg }}>{busy ? "Awaiting wallet and network…" : owner ? "Review and swap" : "Connect Wallet"}</button>
        {(error || rpcError) && <p role="alert" className="text-sm" style={{ color: color.error }}>{error || rpcError}</p>}
        {hash && <div className="text-sm space-y-2"><p role="status">{transactions.find((transaction) => transaction.hash === hash)?.status ?? "Submitted"}</p><a className="block underline break-all" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction ↗</a></div>}
      </div>
    </div>
  </div>;
}
