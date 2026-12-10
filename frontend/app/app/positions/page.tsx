"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { TokenIcon } from "@/components/app/shared/TokenIcon";
import { StellarLiquidity } from "@/components/app/lp/StellarLiquidity";
import { bandLabel } from "@/lib/bands";
import { bandStatus, radiusShare } from "@/lib/orbital-v2";
import { EXPLORER, POOL, TOKENS, decimal, invoke, u32 } from "@/lib/stellar";

export default function PositionsPage() {
  const { owner, wallet, pool, connect, submit, transactions, error } = useStellar();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const [hash, setHash] = useState("");
  const [connectError, setConnectError] = useState("");
  const holdings = wallet?.holdings ?? [];
  const active = holdings.filter((holding) => holding.r > 0n).length;

  async function send(label: string, action: string, method: "collect" | "claim_owed", index: number) {
    setBusy(label); setFailure(""); setHash("");
    try { setHash(await submit(action, () => invoke(owner, method, [u32(index)]))); }
    catch (error) { setFailure(error instanceof Error ? error.message : "The request failed."); }
    finally { setBusy(""); }
  }

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-9">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Your liquidity</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Positions</h1>
      <p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>Your band liquidity, what it redeems for now, uncollected swap fees and Stellar asset balances. Values come from the Soroban pool and issuer contracts.</p>
    </header>

    {error && <p role="alert" className="mb-6" style={{ color: color.error }}>{error}</p>}
    {!owner && <div className="p-8 sm:p-12" style={{ backgroundColor: color.surface1 }}><p className="text-xl mb-3">Connect your Stellar wallet</p><p className="text-sm mb-6" style={{ color: color.textMuted }}>Your position balances are tied to your account.</p><button onClick={() => { setConnectError(""); connect().catch((error) => setConnectError(error instanceof Error ? error.message : "Wallet connection failed.")); }} className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Connect Wallet</button>{connectError && <p role="alert" className="mt-4 text-sm" style={{ color: color.error }}>{connectError}</p>}</div>}
    {owner && !wallet && !error && <p role="status" className="py-8" style={{ color: color.textMuted }}>Reading your positions…</p>}
    {wallet && <>
      <div className="mb-10">
        <h2 className="text-xl mb-4">Wallet assets</h2>
        <div className="grid sm:grid-cols-3 gap-px" style={{ backgroundColor: color.borderSubtle }}>{TOKENS.map((token, index) => <div key={token.symbol} className="p-5" style={{ backgroundColor: color.surface1 }}>
          <div className="flex items-center gap-3 mb-5"><TokenIcon symbol={token.symbol} size={28} /><span>{token.symbol}</span></div>
          <p className="font-mono text-2xl tabular-nums">{wallet.balances[index] === null ? "Unavailable" : decimal(wallet.balances[index]!)}</p>
          {wallet.owed[index] > 0n && <div className="mt-4 text-sm space-y-2"><p style={{ color: color.textMuted }}>{decimal(wallet.owed[index])} {token.symbol} is held for you because a transfer to your account was refused (for example, a missing trustline).</p><button className="underline disabled:opacity-40" disabled={!!busy} onClick={() => void send(`claim-${index}`, "Claim", "claim_owed", index)}>{busy === `claim-${index}` ? "Awaiting wallet…" : `Claim ${token.symbol}`}</button></div>}
        </div>)}</div>
      </div>

      <div className="flex items-end justify-between gap-4 mb-4"><div><h2 className="text-xl">Your bands</h2><p className="text-xs mt-1" style={{ color: color.textMuted }}>{active} active {active === 1 ? "position" : "positions"}</p></div><Link className="text-sm underline underline-offset-4" href={`/app/pool/${POOL}/add`}>Add liquidity ↗</Link></div>
      {holdings.length === 0 && <div className="border-t border-b py-10" style={{ borderColor: color.borderSubtle }}><p className="text-lg mb-2">No liquidity positions yet.</p><p className="text-sm" style={{ color: color.textMuted }}>Deposit into a depeg band to start earning swap fees.</p></div>}
      <div className="grid gap-px" style={{ backgroundColor: color.borderSubtle }}>{holdings.map((holding) => {
        const band = pool?.bands[holding.id];
        const fees = holding.fees?.some((fee) => fee > 0n);
        return <article key={holding.id} className="p-5 sm:p-7" style={{ backgroundColor: color.surface1 }}>
          <div className="flex flex-wrap justify-between gap-3 mb-6"><div><p className="text-xs uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Band {holding.id + 1}{band ? ` / ${bandStatus(band)}` : ""}</p><h3 className="text-2xl">{bandLabel(holding.id)}</h3></div><Link className="text-sm underline underline-offset-4" href={`/app/pool/${POOL}`}>View pool <ArrowUpRight size={14} className="inline" /></Link></div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Your share of the band</p><p className="font-mono text-lg tabular-nums">{band ? radiusShare(holding.r, band.r) : "Reading…"}</p></div>
            {TOKENS.map((token, index) => <div key={token.symbol}><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Redeemable <span className="normal-case">{token.symbol}</span></p><p className="font-mono text-lg tabular-nums">{holding.claimable ? decimal(holding.claimable[index]) : "Unavailable"}</p></div>)}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 mt-6 pt-5 border-t" style={{ borderColor: color.borderSubtle }}>
            <p className="text-sm">Uncollected fees: {holding.fees ? TOKENS.map((token, index) => `${decimal(holding.fees![index])} ${token.symbol}`).join(" · ") : "Unavailable"}</p>
            <button className="px-4 py-2.5 text-sm disabled:opacity-40" style={{ backgroundColor: color.surface2 }} disabled={!fees || !!busy} onClick={() => void send(`collect-${holding.id}`, "Collect", "collect", holding.id)}>{busy === `collect-${holding.id}` ? "Awaiting wallet…" : "Collect fees"}</button>
          </div>
        </article>;
      })}</div>
      {failure && <p role="alert" className="mt-4 text-sm" style={{ color: color.error }}>{failure}</p>}
      {hash && <div className="mt-4 text-sm space-y-2"><p role="status">{transactions.find((transaction) => transaction.hash === hash)?.status ?? "Submitted"}</p><a className="underline break-all" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction ↗</a></div>}
      {active > 0 && <div className="mt-10"><StellarLiquidity withdraw /></div>}
    </>}
  </section>;
}
