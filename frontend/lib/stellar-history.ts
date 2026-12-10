import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

// Amount formatter is passed in so this module stays importable by the node test runner.
type Fmt = (amount: bigint) => string;

export type HistoryAction = "Swap" | "Add" | "Remove" | "Collect" | "Claim" | "Deferred";
export type HistoryRow = { id: string; hash: string; ledger: number; time: string; action: HistoryAction; detail: string };

// `#[contractevent]` names each event by its snake_case struct name in topic 0.
const ACTIONS: Record<string, HistoryAction> = {
  swap: "Swap", mint: "Add", burn: "Remove", collect: "Collect", owed_claimed: "Claim", payout_deferred: "Deferred",
};

type RawEvent = { id: string; txHash: string; ledger: number; ledgerClosedAt: string; topic: xdr.ScVal[]; value: xdr.ScVal; inSuccessfulContractCall?: boolean };

const list = (decimal: Fmt, symbols: readonly string[], values: unknown) =>
  Array.isArray(values) ? values.map((v, i) => `${decimal(BigInt(v))} ${symbols[i] ?? `#${i}`}`).join(" + ") : "";

/// One chain event to one row, or null for anything this page does not show. Never invents a row.
export function parseEvent(event: RawEvent, owner: string, symbols: readonly string[], decimal: Fmt): HistoryRow | null {
  if (event.inSuccessfulContractCall === false || event.topic.length < 2) return null;
  const name = scValToNative(event.topic[0]);
  const action = typeof name === "string" ? ACTIONS[name] : undefined;
  if (!action || scValToNative(event.topic[1]) !== owner) return null;
  const band = event.topic.length > 2 ? Number(scValToNative(event.topic[2])) : undefined;
  const data = scValToNative(event.value) as Record<string, unknown>;
  if (!data || typeof data !== "object") return null;
  const asset = (i: unknown) => symbols[Number(i)] ?? `#${i}`;
  let detail: string;
  if (action === "Swap") detail = `${decimal(BigInt(data.input as bigint))} ${asset(data.from)} for ${decimal(BigInt(data.output as bigint))} ${asset(data.to)}`;
  else if (action === "Claim" || action === "Deferred") detail = `${decimal(BigInt(data.amount as bigint))} ${asset(data.asset)}`;
  else detail = `Band ${band}: ${list(decimal, symbols, data.amounts)}`;
  return { id: event.id, hash: event.txHash, ledger: event.ledger, time: event.ledgerClosedAt, action, detail };
}

const PAGE = 200;
const MAX_PAGES = 25;

export type History = { rows: HistoryRow[]; from: number; truncated: boolean };

/// The owner's events for `contract`, newest first. Starts at the deploy ledger or the
/// oldest ledger the RPC still retains, whichever is later, and pages by cursor.
export async function fetchHistory(server: rpc.Server, contract: string, deployLedger: number, owner: string, symbols: readonly string[], decimal: Fmt): Promise<History> {
  const { oldestLedger } = await server.getHealth();
  const from = Math.max(deployLedger, oldestLedger);
  const who = new Address(owner).toScVal().toXDR("base64");
  // Swap, OwedClaimed and PayoutDeferred carry [name, owner]; Mint, Burn and Collect add the band.
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contract], topics: [["*", who], ["*", who, "*"]] }];
  const seen = new Map<string, HistoryRow>();
  let next: string | undefined;
  let pages = 0;
  for (; pages < MAX_PAGES; pages++) {
    const res = next
      ? await server.getEvents({ filters, cursor: next, limit: PAGE })
      : await server.getEvents({ filters, startLedger: from, limit: PAGE });
    for (const event of res.events) {
      // One malformed event drops its own row, not the whole history.
      try {
        const row = parseEvent(event as unknown as RawEvent, owner, symbols, decimal);
        if (row) seen.set(row.id, row);
      } catch { /* skip */ }
    }
    next = res.cursor;
    if (res.events.length < PAGE || !next) break;
  }
  const rows = [...seen.values()].sort((a, b) => b.ledger - a.ledger || b.id.localeCompare(a.id));
  return { rows, from, truncated: pages === MAX_PAGES };
}
