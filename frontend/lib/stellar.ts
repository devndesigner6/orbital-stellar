import deployments from "../../soroban/deployments.json";
import { signStellarTransaction } from "./stellar-wallet";
import { invokeWithPasskey } from "./passkey-wallet";
import { signedEnvelope } from "./stellar-transaction";
import { NUM_BANDS } from "./bands";
import { contractError, decodePool, positionRadius } from "./orbital-v2";
import {
  Account, Address, Asset, Contract, Keypair, Networks, Operation, StrKey, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

export const NETWORK = Networks.TESTNET;
export const RPC = "https://soroban-testnet.stellar.org";
export const EXPLORER = "https://stellar.expert/explorer/testnet";
/** `symbol` is for display; `code` is the classic asset code the trustline needs (Blend USDC shows as bUSDC but its code is USDC). */
type Token = { symbol: string; code: string; issuer: string; contract: string; faucet: string; feed?: string; dex?: boolean };
const KNOWN: Record<string, Omit<Token, "contract" | "issuer" | "code"> & { issuer?: string }> = {
  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA: { symbol: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", faucet: "https://faucet.circle.com/" },
  CACZL3MGXXP3O6ROMB4Q36ROFULRWD6QARPE3AKWPSWMYZVF2474CBXP: { symbol: "PYUSD", issuer: "GBT2KJDKUZYZTQPCSR57VZT5NJHI4H7FOB5LT5FPRWSR7I5B4FS3UU7G", faucet: "https://faucet.paxos.com/" },
  // Blend's testnet USDC (blend-capital/blend-utils); its issuer comes from the deploy record.
  // Blend's faucet does not hand it out, so the UI points at its Testnet DEX market instead.
  CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU: { symbol: "bUSDC", faucet: "", dex: true },
};
const v2 = deployments.testnetV2 as { assets: string[]; assetNames?: string[]; feeds?: (string | null)[] };
/** Pool assets in contract index order, read from the deploy record. */
export const TOKENS: Token[] = v2.assets.map((contract, i) => {
  const known = KNOWN[contract];
  const [code, issuer] = v2.assetNames?.[i]?.split(":") ?? [known?.symbol, known?.issuer];
  if (!known || !code || !issuer) throw new Error(`Pool asset ${contract} has no known issuer.`);
  // Reflector tickers come from the deploy record, the same list the pool contract was built with.
  return { ...known, contract, code, issuer, feed: v2.feeds?.[i] ?? undefined, faucet: known.dex ? `${EXPLORER}/asset/${code}-${issuer}` : known.faucet };
});
export const POOL_LABEL = TOKENS.map((token) => token.symbol).join(" / ");
// V2 reads its own variable so a deployment still configured for V1 cannot point this UI at the V1 ABI.
const pool = (process.env.NEXT_PUBLIC_ORBITAL_V2_POOL ?? deployments.testnetV2.pool).trim();
export const POOL = pool && StrKey.isValidContract(pool) ? pool : undefined;
export const LEGACY_POOL = deployments.testnet.pool;
export const server = new rpc.Server(RPC);
export { units, decimal } from "./stellar-amounts";

export const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
export const i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });
export const address = (value: string) => new Address(value).toScVal();
export const amounts = (values: bigint[]) => xdr.ScVal.scvVec(values.map(i128));

function operation(contract: string, method: string, args: xdr.ScVal[]) {
  return new Contract(contract).call(method, ...args);
}

function transaction(source: Account, op: ReturnType<typeof operation> | ReturnType<typeof Operation.changeTrust>) {
  return new TransactionBuilder(source, { fee: "1000", networkPassphrase: NETWORK })
    .addOperation(op).setTimeout(180).build();
}

export async function read(contract: string, method: string, args: xdr.ScVal[] = []) {
  const tx = transaction(new Account(TOKENS[0].issuer, "0"), operation(contract, method, args));
  const simulation = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) {
    throw new Error(contractError(rpc.Api.isSimulationError(simulation) ? simulation.error : undefined, "Stellar RPC could not read " + method + "."));
  }
  return { value: scValToNative(simulation.result.retval), ledger: simulation.latestLedger };
}

const ids = Array.from({ length: NUM_BANDS }, (_, id) => id);
const storageKey = (name: string, ...fields: xdr.ScVal[]) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...fields]);
const persistent = (key: xdr.ScVal) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(POOL!).toScAddress(), key, durability: xdr.ContractDataDurability.persistent(),
}));

/** Every band's radius and status plus real reserves, from one read of the pool's instance storage. */
export async function poolState() {
  if (!POOL) return null;
  const entry = await server.getContractData(POOL, xdr.ScVal.scvLedgerKeyContractInstance());
  const storage = entry.val.contractData().val().instance().storage() ?? [];
  const value = (name: string) => storage.find((item) => scValToNative(item.key())?.[0] === name)?.val();
  const assets = value("Tokens");
  const bytes = value("Pool");
  if (!assets || !bytes) throw new Error("The pool has no recorded state.");
  const tokens = scValToNative(assets);
  if (!Array.isArray(tokens) || tokens.length !== TOKENS.length || TOKENS.some((token, index) => token.contract !== tokens[index])) {
    throw new Error("Pool assets do not match the configured issuer contracts.");
  }
  return decodePool(bytes.bytes());
}
export type PoolState = NonNullable<Awaited<ReturnType<typeof poolState>>>;

export type Holding = { id: number; r: bigint; claimable: bigint[] | null; fees: bigint[] | null };
/** The owner's radius in every band, deferred payouts, live claimable amounts and fees, and token balances. */
export async function walletState(owner: string) {
  const positions = ids.map(() => 0n);
  const owed = TOKENS.map(() => 0n);
  const recorded = new Set<number>(); // a fully withdrawn band keeps its entry while fees are uncollected
  if (POOL) {
    const { entries } = await server.getLedgerEntries(
      ...ids.map((id) => persistent(storageKey("Position", address(owner), u32(id)))),
      ...TOKENS.map((_, asset) => persistent(storageKey("Owed", address(owner), u32(asset)))),
    );
    for (const entry of entries) {
      const [kind, , index] = scValToNative(entry.key.contractData().key()) as [string, string, number];
      const value = entry.val.contractData().val();
      if (kind === "Position") { positions[index] = positionRadius(value.bytes()); recorded.add(index); }
      if (kind === "Owed") owed[index] = BigInt(scValToNative(value));
    }
  }
  const optional = (method: string, args: xdr.ScVal[]) => read(POOL!, method, args).then(({ value }) => value as bigint[]).catch(() => null);
  const [holdings, balances] = await Promise.all([
    Promise.all(ids.filter((id) => recorded.has(id)).map(async (id): Promise<Holding> => {
      const [claimable, fees] = await Promise.all([
        positions[id] > 0n ? optional("preview_withdraw", [address(owner), u32(id), i128(positions[id])]) : TOKENS.map(() => 0n),
        optional("fees_owed", [address(owner), u32(id)]),
      ]);
      return { id, r: positions[id], claimable, fees };
    })),
    Promise.allSettled(TOKENS.map((token) => read(token.contract, "balance", [address(owner)]))),
  ]);
  return {
    positions, holdings, owed,
    balances: balances.map((result) => result.status === "fulfilled" ? BigInt(result.value.value) : null),
  };
}

async function submit(owner: string, tx: ReturnType<typeof transaction>) {
  const network = await server.getNetwork();
  if (network.passphrase !== NETWORK) throw new Error("The RPC endpoint is not Stellar Testnet.");
  const signed = await signStellarTransaction(tx.toXDR(), owner);
  if (!signed.signedTxXdr) throw new Error("The wallet did not sign the transaction.");
  const envelope = signedEnvelope(tx, signed.signedTxXdr, signed.signerAddress);
  const sent = await server.sendTransaction(envelope);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error("Stellar did not accept the transaction. Refresh before retrying.");
  return sent.hash;
}

export async function invoke(owner: string, method: "swap" | "deposit" | "withdraw" | "collect" | "claim_owed", args: xdr.ScVal[]) {
  if (!POOL) throw new Error("The Stellar pool deployment is unavailable.");
  const call = operation(POOL, method, [address(owner), ...args]);
  if (StrKey.isValidContract(owner)) return invokeWithPasskey(owner, call);
  const raw = transaction(await server.getAccount(owner), call);
  const sim = await server.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    throw new Error(contractError(rpc.Api.isSimulationError(sim) ? sim.error : undefined, "Transaction simulation failed. Check your token balances, trustlines and quote."));
  }
  return submit(owner, rpc.assembleTransaction(raw, sim).build());
}

export async function addTrustline(owner: string, index: number) {
  const token = TOKENS[index];
  if (!token) throw new Error("Unknown Stellar asset.");
  const account = await server.getAccount(owner);
  return submit(owner, transaction(account, Operation.changeTrust({ asset: new Asset(token.code, token.issuer) })));
}

/** True only when the ledger shows a classic account with no trustline for this pool asset. Smart accounts need none; read errors return false. */
export async function missingTrustline(owner: string, index: number) {
  const token = TOKENS[index];
  if (!token || !StrKey.isValidEd25519PublicKey(owner) || owner === token.issuer) return false;
  const key = xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({
    accountId: Keypair.fromPublicKey(owner).xdrAccountId(),
    asset: new Asset(token.code, token.issuer).toTrustLineXDRObject(),
  }));
  try { return (await server.getLedgerEntries(key)).entries.length === 0; }
  catch { return false; }
}

export async function receipt(hash: string) {
  // Poll for the whole 180 s validity window so a late confirmation is not left as pending.
  for (let attempt = 0; attempt < 60; attempt++) {
    const result = await server.getTransaction(hash);
    if (result.status === "SUCCESS") return "Confirmed";
    if (result.status === "FAILED") return "Failed on-chain";
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  return "Confirmation pending";
}
