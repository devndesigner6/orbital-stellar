"use client";

import { useCallback, useEffect, useState } from "react";
import { ORACLE, reflectorPrices } from "../lib/reflector";
import {
  EXPLORER, POOL, TOKENS, BANDS, addTrustline, amounts, connectFreighter, decimal,
  i128, invoke, poolState, read, receipt, server, u32, units, walletState,
  type Band,
} from "../lib/stellar";

type Mode = "Swap" | "Deposit" | "Withdraw";
type Preview = { mode: Mode; shares: bigint; values: bigint[]; ledger: number; fee?: bigint };
type Wallet = Awaited<ReturnType<typeof walletState>>;
const INITIAL_WALLET: Wallet = { balances: [], positions: [] };
const TOLERANCE = 50n;
const MIN_MULTIPLIER = 10_000n - TOLERANCE;
const MAX_MULTIPLIER = 10_000n + TOLERANCE;

export default function Orbital() {
  const [mode, setMode] = useState<Mode>("Swap");
  const [band, setBand] = useState(2);
  const [input, setInput] = useState("");
  const [from, setFrom] = useState(0);
  const [account, setAccount] = useState("");
  const [wallet, setWallet] = useState<Wallet>(INITIAL_WALLET);
  const [pool, setPool] = useState<Band[] | null>(null);
  const [ledger, setLedger] = useState<number | null>(null);
  const [networkError, setNetworkError] = useState("");
  const [prices, setPrices] = useState<Awaited<ReturnType<typeof reflectorPrices>>>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState("");

  const refresh = useCallback(async () => {
    const [chain, liquidity, balances, references] = await Promise.allSettled([
      server.getLatestLedger(), poolState(), account ? walletState(account) : Promise.resolve(INITIAL_WALLET),
      reflectorPrices(),
    ]);
    setLedger(chain.status === "fulfilled" ? chain.value.sequence : null);
    setPool(liquidity.status === "fulfilled" ? liquidity.value : null);
    setWallet(balances.status === "fulfilled" ? balances.value : INITIAL_WALLET);
    setPrices(references.status === "fulfilled" ? references.value : null);
    setNetworkError(chain.status === "rejected" ? "Stellar RPC is unavailable. Refresh to retry."
      : liquidity.status === "rejected" ? "Pool data could not be verified. Refresh to retry."
        : balances.status === "rejected" ? "Wallet balances could not be loaded." : "");
  }, [account]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  function change(fn: () => void) {
    fn();
    setPreview(null);
    setMessage("");
  }

  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Stellar could not complete this action.");
    } finally {
      setBusy(false);
    }
  }

  async function getPreview() {
    if (!POOL || !pool) throw new Error("A verified pool is required to request a quote.");
    const shares = units(input);
    const modeMethod = { Swap: "quote", Deposit: "preview_deposit", Withdraw: "preview_withdraw" } as const;
    const args = mode === "Swap" ? [u32(band), u32(from), u32(1 - from), i128(shares)] : [u32(band), i128(shares)];
    const quote = await read(POOL, modeMethod[mode], args);
    if (!Array.isArray(quote.value)) throw new Error("The Stellar quote response is invalid.");
    const values = quote.value.map(BigInt);
    if (mode === "Swap" && (values.length !== 2 || values[0] < 2n)) throw new Error("Swap output is too small.");
    if (mode !== "Swap" && values.length !== TOKENS.length) throw new Error("Invalid liquidity amounts.");
    setPreview({ mode, shares, values: mode === "Swap" ? values.slice(0, 1) : values, ledger: quote.ledger, fee: mode === "Swap" ? values[1] : undefined });
  }

  async function broadcast(send: () => Promise<string>) {
    setHash("");
    const tx = await send();
    setHash(tx);
    try {
      setMessage(await receipt(tx));
    } catch {
      setMessage("Submitted. Check your transaction in the explorer.");
    }
    await refresh();
  }

  async function confirm() {
    if (!account || !preview) return;
    const deadline = preview.ledger + 12;
    if ((await server.getLatestLedger()).sequence > deadline) {
      setPreview(null);
      throw new Error("Quote expired. Request a new quote before signing.");
    }
    const minimums = preview.values.map((amount) => (amount * MIN_MULTIPLIER) / 10_000n);
    const maximums = preview.values.map((amount) => (amount * MAX_MULTIPLIER + 9_999n) / 10_000n);
    await broadcast(() => preview.mode === "Swap"
      ? invoke(account, "swap", [u32(band), u32(from), u32(1 - from), i128(preview.shares), i128(minimums[0]), u32(deadline)])
      : invoke(account, preview.mode === "Deposit" ? "deposit" : "withdraw",
        [u32(band), i128(preview.shares), amounts(preview.mode === "Deposit" ? maximums : minimums), u32(deadline)]));
    setPreview(null);
  }

  return <>
    <header className="site-header">
      <nav className="shell nav" aria-label="Primary">
        <a className="brand" href="#top"><span className="mark" aria-hidden="true" /> Orbital</a>
        <div className="nav-links"><a href="#trade">Trade</a><a href="#pools">Pools</a><a href="#positions">Positions</a></div>
        <button className="connect" disabled={busy} onClick={() => void action(async () => {
          if (account) { setAccount(""); setWallet(INITIAL_WALLET); setPreview(null); return; }
          setAccount(await connectFreighter());
        })}>{account ? account.slice(0, 5) + "…" + account.slice(-5) + " · Disconnect" : "Connect Freighter"}</button>
      </nav>
    </header>
    <main id="top" className="shell">
      <div className="network"><span className={ledger ? "dot" : "dot offline"} /> Stellar Testnet <span className="ledger">{ledger ? `Ledger ${ledger.toLocaleString("en-US")}` : "Awaiting ledger connection"}</span></div>
      <section className="hero">
        <div><p className="eyebrow">USD STABLECOIN LIQUIDITY</p><h1>Swap stablecoins.<br /><em>Choose your depth.</em></h1><p className="intro">Trade issuer-provided testnet assets through Soroban. Supply liquidity in the concentration band that fits your strategy and verify every transaction on Stellar.</p><a className="primary jump" href="#trade">Open trading panel <span aria-hidden="true">↗</span></a></div>
        <div className="orbit" aria-hidden="true"><div className="orbital-core" /><div className="ring r1" /><div className="ring r2" /><div className="ring r3" /><span>STELLAR / SOROBAN</span></div>
      </section>
      {networkError && <p className="notice" role="status">{networkError} <button onClick={() => void refresh()}>Retry</button></p>}
      <div className="workspace">
        <section className="panel" id="trade" aria-labelledby="trade-title">
          <div className="panel-heading"><div><p className="eyebrow">TRANSACTIONS</p><h2 id="trade-title">Trade &amp; liquidity</h2></div><span className="badge">SOROBAN</span></div>
          <div className="switches" aria-label="Action">{(["Swap", "Deposit", "Withdraw"] as const).map((item) =>
            <button key={item} disabled={busy} aria-pressed={mode === item} onClick={() => change(() => setMode(item))}>{item}</button>)}</div>
          <label htmlFor="band">Concentration band</label>
          <select id="band" value={band} disabled={busy} onChange={(event) => change(() => setBand(Number(event.target.value)))}>
            {BANDS.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          {mode === "Swap" && <div className="pair">
            <div><label htmlFor="from">Pay with</label><select id="from" value={from} disabled={busy} onChange={(event) => change(() => setFrom(Number(event.target.value)))}>{TOKENS.map((token, index) => <option key={token.symbol} value={index}>{token.symbol}</option>)}</select></div>
            <button className="flip" aria-label="Reverse swap direction" disabled={busy} onClick={() => change(() => setFrom(1 - from))}>⇆</button>
            <div><label>Receive</label><div className="output-token">{TOKENS[1 - from].symbol}</div></div>
          </div>}
          <form onSubmit={(event) => { event.preventDefault(); void action(getPreview); }}>
            <label htmlFor="amount">{mode === "Swap" ? "Amount" : "LP shares"}</label>
            <input id="amount" value={input} inputMode="decimal" autoComplete="off" disabled={busy} onChange={(event) => change(() => setInput(event.target.value))} />
            <button className="primary" disabled={busy || !pool || !input} type="submit">{busy ? "Working…" : "Get " + mode.toLowerCase() + " quote"}</button>
          </form>
          {!POOL && <p className="notice">Trading opens once the Soroban pool is deployed and funded.</p>}
          {preview && <div className="preview" aria-live="polite">
            <p>Simulated at ledger {preview.ledger.toLocaleString("en-US")}</p>
            {preview.values.map((value, index) => <strong key={index}>{decimal(value)} {TOKENS[preview.mode === "Swap" ? 1 - from : index].symbol}</strong>)}
            {preview.mode === "Swap" && <p>Minimum {decimal(preview.values[0] * MIN_MULTIPLIER / 10_000n)} {TOKENS[1 - from].symbol} · Fee {decimal(preview.fee ?? 0n)} {TOKENS[from].symbol}</p>}
            <p>Slippage tolerance 0.50%. Stellar network fee shown in Freighter.</p>
            <button className="primary" disabled={!account || busy} onClick={() => void action(confirm)}>{account ? "Review and sign" : "Connect wallet to sign"}</button>
          </div>}
          <div aria-live="polite">{message && <p className="notice">{message}</p>}{hash && <a href={EXPLORER + "/tx/" + hash} target="_blank" rel="noreferrer">View Stellar transaction ↗</a>}</div>
        </section>
        <aside className="panels">
          <section className="panel" id="pools" aria-labelledby="pools-title">
            <div className="panel-heading"><div><p className="eyebrow">POOL STATE</p><h2 id="pools-title">Liquidity bands</h2></div>{POOL && <a href={EXPLORER + "/contract/" + POOL} target="_blank" rel="noreferrer">Contract ↗</a>}</div>
            {BANDS.map((item) => <div key={item.id} className="row"><div><strong>{item.title}</strong><small>{item.factor}× center coefficient</small></div><div className="right">{pool ? (pool[item.id].shares === 0n ? "Unfunded" : pool[item.id].reserves.map((value, index) => <small key={index}>{decimal(value)} {TOKENS[index].symbol}</small>)) : "Reserve data unavailable"}</div></div>)}
          </section>
          {ORACLE && <section className="panel" aria-labelledby="reference-title">
            <div className="panel-heading"><div><p className="eyebrow">MARKET REFERENCE</p><h2 id="reference-title">Reflector prices</h2></div><a href={EXPLORER + "/contract/" + ORACLE} target="_blank" rel="noreferrer">Oracle ↗</a></div>
            {TOKENS.map((token, index) => {
              const price = prices?.[index];
              return <div key={token.symbol} className="row"><strong>{token.symbol} / USD</strong><div className="right">
                {price ? <><span>${price.price}</span><small>{price.stale ? "Stale · " : `${price.deltaBps} bps vs USD · `}{new Date(price.timestamp * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</small></> : "Reference unavailable"}
              </div></div>;
            })}
            <p>Market references come from Reflector. Swap quotes come from the pool.</p>
          </section>}
          <section className="panel" id="positions" aria-labelledby="positions-title">
            <div className="panel-heading"><div><p className="eyebrow">WALLET</p><h2 id="positions-title">Positions &amp; balances</h2></div></div>
            {!account && <p>Connect Freighter on Stellar Testnet to view your positions and balances.</p>}
            {account && BANDS.map((item) => <div className="row" key={item.id}><strong>{item.title} shares</strong><span>{wallet.positions[item.id] == null ? "Unavailable" : decimal(wallet.positions[item.id])}</span></div>)}
            {TOKENS.map((token, index) => <div className="row" key={token.symbol}>
              <div><a href={EXPLORER + "/contract/" + token.contract} target="_blank" rel="noreferrer">{token.symbol} asset ↗</a><small>{account ? (wallet.balances[index] == null ? "Balance unavailable" : decimal(wallet.balances[index]) + " " + token.symbol) : "Issuer contract"}</small></div>
              <div className="asset-actions"><a href={token.faucet} target="_blank" rel="noreferrer">Get test tokens ↗</a>{account && <button disabled={busy} onClick={() => void action(() => broadcast(() => addTrustline(account, index)))}>Add trustline</button>}</div>
            </div>)}
          </section>
        </aside>
      </div>
    </main>
    <footer className="shell footer"><span>Orbital on Stellar</span><span>Developer <a href="https://hemanthme.in">Hemanth Peddada</a></span></footer>
  </>;
}
