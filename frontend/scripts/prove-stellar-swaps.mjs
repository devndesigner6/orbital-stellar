import { readFile } from "node:fs/promises";
import {
  Address, Contract, Keypair, Networks, TransactionBuilder,
  nativeToScVal, rpc, scValToNative,
} from "@stellar/stellar-sdk";

const SEEDER = "GCY7JEODWJB5P3KU6SDN52GE5WWVMJOUVQUTLMQKKPBZVPDGLOLF3K2B";
const AMOUNT = process.argv.includes("--small") ? 100_000n : 1_000_000n; // 0.01 or 0.1 token.
const BAND = 1;
const deployment = JSON.parse(await readFile(new URL("../../soroban/deployments.json", import.meta.url), "utf8")).testnet;
const secret = process.env.ORBITAL_TEST_SIGNER;
if (!secret) throw new Error("ORBITAL_TEST_SIGNER must be set in the process environment.");
const signer = Keypair.fromSecret(secret);
if (signer.publicKey() !== SEEDER) throw new Error("The signer does not own the funded Testnet account.");
const server = new rpc.Server("https://soroban-testnet.stellar.org");
if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("Refusing to sign on a non-Testnet network.");
const pool = new Contract(deployment.pool);
const u32 = (value) => nativeToScVal(value, { type: "u32" });
const i128 = (value) => nativeToScVal(value, { type: "i128" });
const transaction = async (method, args) => new TransactionBuilder(await server.getAccount(SEEDER), {
  fee: "1000", networkPassphrase: Networks.TESTNET,
}).addOperation(pool.call(method, ...args)).setTimeout(75).build();
const read = async (method, args = []) => {
  const simulation = await server.simulateTransaction(await transaction(method, args));
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error(`${method} simulation failed.`);
  return scValToNative(simulation.result.retval);
};

const assets = await read("assets");
if (!Array.isArray(assets) || assets.length !== deployment.assets.length ||
  assets.some((asset, index) => asset !== deployment.assets[index])) throw new Error("Unexpected pool assets or asset order.");
const state = await read("band", [u32(BAND)]);
if (state.shares <= 0n || state.reserves.some((reserve) => reserve <= AMOUNT)) throw new Error("The selected band has insufficient real liquidity.");

const directions = process.argv.includes("--reverse-only") ? [[1, 0]] : [[0, 1], [1, 0]];
for (const [from, to] of directions) {
  const [output, fee] = await read("quote", [u32(BAND), u32(from), u32(to), i128(AMOUNT)]);
  if (typeof output !== "bigint" || output <= 0n || typeof fee !== "bigint") throw new Error("Invalid swap quote.");
  const { sequence } = await server.getLatestLedger();
  const raw = await transaction("swap", [new Address(SEEDER).toScVal(), u32(BAND), u32(from), u32(to),
    i128(AMOUNT), i128(output), u32(sequence + 12)]);
  const simulation = await server.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error("Swap simulation failed.");
  const prepared = rpc.assembleTransaction(raw, simulation).build();
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`Swap rejected: ${sent.status}`);
  let receipt;
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    receipt = await server.getTransaction(sent.hash);
    if (receipt.status !== "NOT_FOUND") break;
  }
  if (receipt?.status !== "SUCCESS") throw new Error(`Swap did not confirm: ${sent.hash} (${receipt?.status ?? "unknown"})`);
  const horizon = await fetch(`https://horizon-testnet.stellar.org/transactions/${sent.hash}`).then((response) => response.json());
  console.log(JSON.stringify({ hash: sent.hash, from: assets[from], to: assets[to], input: AMOUNT.toString(),
    output: output.toString(), fee: fee.toString(), priceImpactBps: ((AMOUNT - output) * 10_000n / AMOUNT).toString(),
    feeCharged: horizon.fee_charged ?? null, ledger: receipt.ledger }));
}
