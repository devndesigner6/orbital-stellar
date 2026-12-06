import {
  Account, Address, Asset, Contract, Networks, Operation, StrKey, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

export const NETWORK = Networks.TESTNET;
export const RPC = "https://soroban-testnet.stellar.org";
export const EXPLORER = "https://stellar.expert/explorer/testnet";
export const TOKENS = [
  { symbol: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", faucet: "https://faucet.circle.com/" },
  { symbol: "PYUSD", issuer: "GBT2KJDKUZYZTQPCSR57VZT5NJHI4H7FOB5LT5FPRWSR7I5B4FS3UU7G", contract: "CACZL3MGXXP3O6ROMB4Q36ROFULRWD6QARPE3AKWPSWMYZVF2474CBXP", faucet: "https://faucet.paxos.com/" },
] as const;
export const BANDS = [
  { id: 0, title: "Wide", factor: 5 },
  { id: 1, title: "Balanced", factor: 20 },
  { id: 2, title: "Tight", factor: 100 },
] as const;
const pool = process.env.NEXT_PUBLIC_ORBITAL_POOL?.trim();
export const POOL = pool && StrKey.isValidContract(pool) ? pool : undefined;
export const server = new rpc.Server(RPC);
const UNIT = 10_000_000n;
const MAX = 10_000_000_000_000_000n;

export function units(value: string): bigint {
  if (!/^\d{1,10}(\.\d{1,7})?$/.test(value.trim())) {
    throw new Error("Enter an amount with up to seven decimal places.");
  }
  const [whole, fractional = ""] = value.trim().split(".");
  const amount = BigInt(whole) * UNIT + BigInt(fractional.padEnd(7, "0"));
  if (amount <= 0n || amount > MAX) throw new Error("Amount is outside the pool limits.");
  return amount;
}

export function decimal(amount: bigint) {
  const negative = amount < 0n ? "-" : "";
  const absolute = amount < 0n ? -amount : amount;
  const fraction = (absolute % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return negative + (absolute / UNIT).toString() + (fraction ? "." + fraction : "");
}

export const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
export const i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });
export const address = (value: string) => new Address(value).toScVal();
export const amounts = (values: bigint[]) => xdr.ScVal.scvVec(values.map(i128));

function operation(contract: string, method: string, args: xdr.ScVal[]) {
  return new Contract(contract).call(method, ...args);
}

function transaction(source: Account, op: ReturnType<typeof operation> | ReturnType<typeof Operation.changeTrust>) {
  return new TransactionBuilder(source, { fee: "1000", networkPassphrase: NETWORK })
    .addOperation(op).setTimeout(75).build();
}

export async function read(contract: string, method: string, args: xdr.ScVal[] = []) {
  const tx = transaction(new Account(TOKENS[0].issuer, "0"), operation(contract, method, args));
  const simulation = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) {
    throw new Error("Stellar RPC could not read " + method + ".");
  }
  return { value: scValToNative(simulation.result.retval), ledger: simulation.latestLedger };
}

export type Band = { reserves: bigint[]; shares: bigint };
export async function poolState() {
  if (!POOL) return null;
  const [assets, ...states] = await Promise.all([
    read(POOL, "assets"), ...BANDS.map(({ id }) => read(POOL, "band", [u32(id)])),
  ]);
  if (!Array.isArray(assets.value) || assets.value.length !== TOKENS.length ||
      TOKENS.some((token, index) => token.contract !== assets.value[index])) {
    throw new Error("Pool assets do not match the configured issuer contracts.");
  }
  return states.map(({ value }) => value as Band);
}

export async function walletState(owner: string) {
  const [positions, balances] = await Promise.all([
    POOL ? Promise.all(BANDS.map(({ id }) => read(POOL, "position", [address(owner), u32(id)]))) : Promise.resolve([]),
    Promise.allSettled(TOKENS.map((token) => read(token.contract, "balance", [address(owner)]))),
  ]);
  return {
    positions: positions.map((result) => BigInt(result.value)),
    balances: balances.map((result) => result.status === "fulfilled" ? BigInt(result.value.value) : null),
  };
}

export async function connectFreighter() {
  const { isConnected, requestAccess, getNetwork } = await import("@stellar/freighter-api");
  if (!(await isConnected()).isConnected) throw new Error("Install or unlock Freighter to connect.");
  const network = await getNetwork();
  if (network.error || network.networkPassphrase !== NETWORK) throw new Error("Switch Freighter to Stellar Testnet.");
  const result = await requestAccess();
  if (result.error || !StrKey.isValidEd25519PublicKey(result.address)) {
    throw new Error("Freighter did not authorize a Stellar account.");
  }
  return result.address;
}

async function submit(owner: string, tx: ReturnType<typeof transaction>) {
  const { getNetwork, signTransaction } = await import("@stellar/freighter-api");
  const network = await getNetwork();
  if (network.error || network.networkPassphrase !== NETWORK) throw new Error("Switch Freighter to Stellar Testnet.");
  const signed = await signTransaction(tx.toXDR(), { address: owner, networkPassphrase: NETWORK });
  if (signed.error || !signed.signedTxXdr) throw new Error("Freighter did not sign the transaction.");
  const envelope = TransactionBuilder.fromXDR(signed.signedTxXdr, NETWORK);
  if (envelope.hash().toString("hex") !== tx.hash().toString("hex")) {
    throw new Error("The signed transaction does not match the requested operation.");
  }
  const sent = await server.sendTransaction(envelope);
  if (sent.status === "ERROR") throw new Error("Stellar rejected the transaction before confirmation.");
  return sent.hash;
}

export async function invoke(owner: string, method: "swap" | "deposit" | "withdraw", args: xdr.ScVal[]) {
  if (!POOL) throw new Error("The Stellar pool deployment is unavailable.");
  const raw = transaction(await server.getAccount(owner), operation(POOL, method, [address(owner), ...args]));
  const sim = await server.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    throw new Error("Transaction simulation failed. Check your token balances, trustlines and quote.");
  }
  return submit(owner, rpc.assembleTransaction(raw, sim).build());
}

export async function addTrustline(owner: string, index: number) {
  const token = TOKENS[index];
  const account = await server.getAccount(owner);
  return submit(owner, transaction(account, Operation.changeTrust({ asset: new Asset(token.symbol, token.issuer) })));
}

export async function receipt(hash: string) {
  for (let attempt = 0; attempt < 16; attempt++) {
    const result = await server.getTransaction(hash);
    if (result.status === "SUCCESS") return "Confirmed";
    if (result.status === "FAILED") return "Failed on-chain";
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return "Confirmation pending";
}
