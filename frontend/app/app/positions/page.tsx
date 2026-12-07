"use client";

import Link from "next/link";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { TokenIcon } from "@/components/app/shared/TokenIcon";
import { StellarLiquidity } from "@/components/app/lp/StellarLiquidity";
import { BANDS, POOL, TOKENS, decimal } from "@/lib/stellar";

export default function PositionsPage() {
  const { owner, wallet, bands, connect, error } = useStellar();
  const owned = wallet ? BANDS.filter((band) => (wallet.positions[band.id] ?? 0n) > 0n) : [];

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-9">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Your liquidity</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Positions</h1>
      <p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>Your shares, underlying reserves and Stellar asset balances. Values come from the Soroban pool and issuer contracts.</p>
    </header>

    {error && <p role="alert" className="mb-6" style={{ color: color.error }}>{error}</p>}
    {!owner && <div className="p-8 sm:p-12" style={{ backgroundColor: color.surface1 }}><p className="text-xl mb-3">Connect your Stellar wallet</p><p className="text-sm mb-6" style={{ color: color.textMuted }}>Your position balances are tied to your account.</p><button onClick={() => void connect()} className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Connect Wallet</button></div>}
    {owner && !wallet && <p role="status" className="py-8" style={{ color: color.textMuted }}>Reading your positions…</p>}
    {wallet && <>
      <div className="mb-10">
        <h2 className="text-xl mb-4">Wallet assets</h2>
        <div className="grid sm:grid-cols-2 gap-px" style={{ backgroundColor: color.borderSubtle }}>{TOKENS.map((token, index) => <div key={token.symbol} className="p-5" style={{ backgroundColor: color.surface1 }}>
          <div className="flex items-center gap-3 mb-5"><TokenIcon symbol={token.symbol} size={28} /><span>{token.symbol}</span></div>
          <p className="font-mono text-2xl tabular-nums">{wallet.balances[index] === null ? "Unavailable" : decimal(wallet.balances[index]!)}</p>
        </div>)}</div>
      </div>

      <div className="flex items-end justify-between gap-4 mb-4"><div><h2 className="text-xl">Your bands</h2><p className="text-xs mt-1" style={{ color: color.textMuted }}>{owned.length} active {owned.length === 1 ? "position" : "positions"}</p></div><Link className="text-sm underline underline-offset-4" href={`/app/pool/${POOL}/add`}>Add liquidity ↗</Link></div>
      {owned.length === 0 && <div className="border-t border-b py-10" style={{ borderColor: color.borderSubtle }}><p className="text-lg mb-2">No liquidity positions yet.</p><p className="text-sm" style={{ color: color.textMuted }}>Deposit into a band to receive proportional LP shares.</p></div>}
      <div className="grid gap-px" style={{ backgroundColor: color.borderSubtle }}>{owned.map((band) => {
        const shares = wallet.positions[band.id];
        const state = bands?.[band.id];
        return <article key={band.id} className="p-5 sm:p-7" style={{ backgroundColor: color.surface1 }}>
          <div className="flex flex-wrap justify-between gap-3 mb-6"><div><p className="text-xs uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Band {band.id + 1} / Factor {band.factor}</p><h3 className="text-2xl">{band.title}</h3></div><Link className="text-sm underline underline-offset-4" href={`/app/pool/${POOL}`}>View pool <ArrowUpRight size={14} className="inline" /></Link></div>
          <div className="grid sm:grid-cols-3 gap-5"><div><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Your LP shares</p><p className="font-mono text-lg tabular-nums">{decimal(shares)}</p></div>{TOKENS.map((token, index) => <div key={token.symbol}><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Claimable {token.symbol}</p><p className="font-mono text-lg tabular-nums">{state ? decimal(state.shares > 0n ? state.reserves[index] * shares / state.shares : 0n) : "Reading…"}</p></div>)}</div>
        </article>;
      })}</div>
      {owned.length > 0 && <div className="mt-10"><StellarLiquidity withdraw /></div>}
    </>}
  </section>;
}
