"use client";

import { useEffect, useState } from "react";
import { maximumInput, minimumOutput } from "@/lib/stellar-amounts";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { BANDS, POOL, TOKENS, EXPLORER, units, decimal, read, u32, i128, amounts, invoke, server, addTrustline } from "@/lib/stellar";

export function StellarLiquidity({ withdraw = false }: { withdraw?: boolean }) {
  const { owner, bands, wallet, connect, submit, transactions } = useStellar();
  const [band, setBand] = useState(1);
  const [input, setInput] = useState("");
  const [preview, setPreview] = useState<{ amounts: bigint[]; input: string; band: number; withdraw: boolean; time: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hash, setHash] = useState("");
  const method = withdraw ? "withdraw" : "deposit";

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      setPreview(null); setError("");
      if (!input || !POOL) return;
      let shares: bigint;
      try { shares = units(input); } catch (error) { setError((error as Error).message); return; }
      void read(POOL!, withdraw ? "preview_withdraw" : "preview_deposit", [u32(band), i128(shares)])
        .then(({ value }) => {
          if (!Array.isArray(value) || value.length !== TOKENS.length || value.some((amount) => typeof amount !== "bigint" || (withdraw ? amount < 0n : amount <= 0n)) || value.every((amount) => amount === 0n)) throw new Error("Invalid liquidity quote.");
          if (live) setPreview({ amounts: value, input, band, withdraw, time: Date.now() });
        }).catch(() => { if (live) setError("The pool could not quote this liquidity request."); });
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [input, band, withdraw, bands]);

  async function act(trustline?: number) {
    setBusy(true); setError(""); setHash("");
    try {
      if (!owner) { await connect(); return; }
      if (trustline !== undefined) {
        setHash(await submit("Trustline", () => addTrustline(owner, trustline)));
        return;
      }
      if (!preview || preview.input !== input || preview.band !== band || preview.withdraw !== withdraw || Date.now() - preview.time > 60_000) throw new Error("Wait for a fresh liquidity quote.");
      const shares = units(input);
      if (!wallet) throw new Error("Wait for your wallet balances to load.");
      if (withdraw && shares > (wallet.positions[band] ?? 0n)) throw new Error("You do not own enough shares in this band.");
      if (!withdraw && preview.amounts.some((amount, index) => wallet.balances[index] == null || amount > wallet.balances[index]!)) throw new Error("Insufficient balance for this deposit.");
      // Deposits cap each input at +10 bps; withdrawals guarantee -10 bps, rounded conservatively.
      const limits = preview.amounts.map((amount) => withdraw ? amount === 0n ? 0n : minimumOutput(amount, 10) : maximumInput(amount, 10));
      const { sequence } = await server.getLatestLedger();
      setHash(await submit(withdraw ? "Remove" : "Add", () => invoke(owner, method, [u32(band), i128(shares), amounts(limits), u32(sequence + 12)])));
      setInput("");
    } catch (error) { setError(error instanceof Error ? error.message : "Liquidity request failed."); }
    finally { setBusy(false); }
  }

  const current = preview && preview.input === input && preview.band === band && preview.withdraw === withdraw ? preview : null;
  return <div className="max-w-xl space-y-px">
    <div className="p-6 space-y-5" style={{ backgroundColor: color.surface1 }}>
      <h2 className="text-2xl tracking-tight">{withdraw ? "Remove liquidity" : "Add liquidity"}</h2>
      <label className="flex items-center justify-between">Band<select className="p-2" style={{ backgroundColor: color.surface2 }} value={band} onChange={(event) => setBand(Number(event.target.value))} disabled={busy}>{BANDS.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label className="block">LP shares<input inputMode="decimal" className="block w-full bg-transparent text-3xl py-3 outline-none" placeholder="0.00" value={input} onChange={(event) => setInput(event.target.value)} disabled={busy} /></label>
      <p className="text-sm" style={{ color: color.textMuted }}>Your shares: {wallet ? decimal(wallet.positions[band] ?? 0n) : "Connect wallet"}</p>
      {TOKENS.map((token, index) => <div className="flex justify-between gap-4" key={token.symbol}><span>{token.symbol}</span><span>{current ? decimal(current.amounts[index]) : "Awaiting quote"}</span></div>)}
      <p className="text-xs leading-relaxed" style={{ color: color.textMuted }}>The contract determines proportional token amounts. Input limits or minimum outputs use 10 bps tolerance. Swap fees stay in band reserves and are redeemed with your shares.</p>
      <button className="w-full py-4 disabled:opacity-40" style={{ backgroundColor: color.textPrimary, color: color.bg }} disabled={busy || (!!owner && !current)} onClick={() => void act()}>{busy ? "Awaiting wallet and network…" : !owner ? "Connect Wallet" : withdraw ? "Review withdrawal" : "Review deposit"}</button>
      {error && <p role="alert" className="text-sm" style={{ color: color.error }}>{error}</p>}
      {hash && <div className="text-sm space-y-2"><p role="status">{transactions.find((transaction) => transaction.hash === hash)?.status ?? "Submitted"}</p><a className="underline break-all" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction ↗</a></div>}
    </div>
    {!withdraw && true && <div className="p-6 space-y-3" style={{ backgroundColor: color.surface1 }}><h3>Prepare your Stellar wallet</h3><p className="text-sm" style={{ color: color.textMuted }}>Fund test XLM, add asset trustlines, then request issuer-provided testnet tokens.</p>
      <a href="https://laboratory.stellar.org/#account-creator?network=test" className="block underline" target="_blank" rel="noreferrer">Stellar Testnet funding ↗</a>
      {TOKENS.map((token, index) => <div className="flex gap-5" key={token.symbol}><button className="underline disabled:opacity-40" disabled={busy} onClick={() => void act(index)}>Add {token.symbol} trustline</button><a className="underline" href={token.faucet} target="_blank" rel="noreferrer">{token.symbol} faucet ↗</a></div>)}
    </div>}
  </div>;
}
