import { readFile } from "node:fs/promises";
import {
  Address, Contract, Keypair, Networks, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const SEEDER = "GCY7JEODWJB5P3KU6SDN52GE5WWVMJOUVQUTLMQKKPBZVPDGLOLF3K2B";
const SHARES = 100_000_000n; // 10 LP shares at Stellar's seven-decimal precision.
const BAND = 1;

const deployment = JSON.parse(await readFile(new URL("../../soroban/deployments.json", import.meta.url), "utf8")).testnet;
const secret = process.env.ORBITAL_TEST_SIGNER;
if (!secret) throw new Error("ORBITAL_TEST_SIGNER must be set in the process environment.");
const signer = Keypair.fromSecret(secret);
if (signer.publicKey() !== SEEDER) throw new Error("The configured signer does not own the funded seeder account.");

const server = new rpc.Server(RPC);
const network = await server.getNetwork();
if (network.passphrase !== Networks.TESTNET) throw new Error("Refusing to sign on a non-Testnet network.");
const pool = new Contract(deployment.pool);
const tx = async (method, args) => new TransactionBuilder(await server.getAccount(SEEDER), { fee: "1000", networkPassphrase: Networks.TESTNET })
  .addOperation(pool.call(method, ...args)).setTimeout(75).build();
const read = async (method, args = []) => {
  const simulation = await server.simulateTransaction(await tx(method, args));
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error(`${method} simulation failed.`);
  return scValToNative(simulation.result.retval);
};

const assets = await read("assets");
if (!Array.isArray(assets) || assets.length !== deployment.assets.length ||
  assets.some((asset, index) => asset !== deployment.assets[index])) throw new Error("Pool asset order differs from the deployment record.");
const u32 = (value) => nativeToScVal(value, { type: "u32" });
const i128 = (value) => nativeToScVal(value, { type: "i128" });
const state = await read("band", [u32(BAND)]);
if (state.shares !== 0n || state.reserves.some((reserve) => reserve !== 0n)) throw new Error("Refusing to seed a band that already has liquidity.");
const amounts = await read("preview_deposit", [u32(BAND), i128(SHARES)]);
if (!Array.isArray(amounts) || amounts.length !== assets.length || amounts.some((amount) => typeof amount !== "bigint" || amount <= 0n || amount > SHARES)) {
  throw new Error("Pool returned invalid deposit amounts.");
}

const ledger = await server.getLatestLedger();
const raw = await tx("deposit", [new Address(SEEDER).toScVal(), u32(BAND), i128(SHARES),
  xdr.ScVal.scvVec(amounts.map(i128)), u32(ledger.sequence + 12)]);
const simulation = await server.simulateTransaction(raw);
if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error("Deposit simulation failed. Check issuer-token balances.");
const prepared = rpc.assembleTransaction(raw, simulation).build();
prepared.sign(signer);
const sent = await server.sendTransaction(prepared);
if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
  throw new Error(`Deposit rejected: ${sent.status} ${sent.errorResult?.result().switch().name ?? "unknown"} hash=${sent.hash}`);
}
console.log(`deposit_tx=${sent.hash} band=${BAND} amounts=${amounts.map(String).join(",")}`);
for (let attempt = 0; attempt < 20; attempt++) {
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const receipt = await server.getTransaction(sent.hash);
  if (receipt.status === "SUCCESS") {
    console.log(`confirmed_ledger=${receipt.ledger}`);
    process.exit(0);
  }
  if (receipt.status === "FAILED") throw new Error(`Deposit failed on chain: ${sent.hash}`);
}
throw new Error(`Deposit confirmation pending: ${sent.hash}`);
