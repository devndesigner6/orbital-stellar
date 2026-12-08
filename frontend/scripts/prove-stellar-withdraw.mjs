import { readFile } from "node:fs/promises";
import {
  Address, Contract, Keypair, Networks, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const SEEDER = "GCY7JEODWJB5P3KU6SDN52GE5WWVMJOUVQUTLMQKKPBZVPDGLOLF3K2B";
const BAND = 1;
const SHARES = 10_000_000n; // Withdraw one of ten seeded LP shares.
const deployment = JSON.parse(await readFile(new URL("../../soroban/deployments.json", import.meta.url), "utf8")).testnet;
const DRY_RUN = process.argv.includes("--dry-run"); // Simulate only; never signs or broadcasts.
const secret = process.env.ORBITAL_TEST_SIGNER;
if (!DRY_RUN && !secret) throw new Error("ORBITAL_TEST_SIGNER must be set in the process environment.");
const signer = DRY_RUN ? null : Keypair.fromSecret(secret);
if (signer && signer.publicKey() !== SEEDER) throw new Error("The signer does not own the funded Testnet account.");
const server = new rpc.Server("https://soroban-testnet.stellar.org");
if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("Refusing to sign on a non-Testnet network.");
const pool = new Contract(deployment.pool);
const u32 = (value) => nativeToScVal(value, { type: "u32" });
const i128 = (value) => nativeToScVal(value, { type: "i128" });
const transaction = async (method, args) => new TransactionBuilder(await server.getAccount(SEEDER), {
  fee: "1000", networkPassphrase: Networks.TESTNET,
}).addOperation(pool.call(method, ...args)).setTimeout(75).build();
const read = async (method, args = [], contract = pool) => {
  const tx = new TransactionBuilder(await server.getAccount(SEEDER), { fee: "1000", networkPassphrase: Networks.TESTNET })
    .addOperation(contract.call(method, ...args)).setTimeout(75).build();
  const simulation = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error(`${method} simulation failed.`);
  return scValToNative(simulation.result.retval);
};

const assets = await read("assets");
if (!Array.isArray(assets) || assets.length !== deployment.assets.length ||
  assets.some((asset, index) => asset !== deployment.assets[index])) throw new Error("Unexpected pool assets or asset order.");
const owned = await read("position", [new Address(SEEDER).toScVal(), u32(BAND)]);
if (typeof owned !== "bigint" || owned < SHARES * 2n) throw new Error("Refusing to withdraw more than half the LP position.");
const amounts = await read("preview_withdraw", [u32(BAND), i128(SHARES)]);
if (!Array.isArray(amounts) || amounts.length !== assets.length || amounts.some((amount) => typeof amount !== "bigint" || amount <= 0n)) {
  throw new Error("Pool returned invalid withdrawal amounts.");
}
const snapshot = async () => ({
  band: await read("band", [u32(BAND)]),
  position: await read("position", [new Address(SEEDER).toScVal(), u32(BAND)]),
  balances: await Promise.all(assets.map((asset) => read("balance", [new Address(SEEDER).toScVal()], new Contract(asset)))),
});
const json = (value) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
const before = await snapshot();
console.log(json({ before, shares: SHARES, preview: amounts }));
const { sequence } = await server.getLatestLedger();
const raw = await transaction("withdraw", [new Address(SEEDER).toScVal(), u32(BAND), i128(SHARES),
  xdr.ScVal.scvVec(amounts.map(i128)), u32(sequence + 12)]);
const simulation = await server.simulateTransaction(raw);
if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error("Withdrawal simulation failed.");
if (DRY_RUN) {
  console.log(json({ dryRun: "simulation succeeded", minResourceFee: simulation.minResourceFee }));
  process.exit(0);
}
const prepared = rpc.assembleTransaction(raw, simulation).build();
prepared.sign(signer);
const sent = await server.sendTransaction(prepared);
if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
  throw new Error(`Withdrawal rejected: ${sent.status} ${sent.errorResult?.result().switch().name ?? "unknown"}`);
}
for (let attempt = 0; attempt < 20; attempt++) {
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const receipt = await server.getTransaction(sent.hash);
  if (receipt.status === "SUCCESS") {
    const horizon = await fetch(`https://horizon-testnet.stellar.org/transactions/${sent.hash}`).then((response) => response.json());
    console.log(json({ hash: sent.hash, shares: SHARES, amounts, feeCharged: horizon.fee_charged ?? null,
      ledger: receipt.ledger, after: await snapshot() }));
    process.exit(0);
  }
  if (receipt.status === "FAILED") throw new Error(`Withdrawal failed on chain: ${sent.hash}`);
}
throw new Error(`Withdrawal confirmation pending: ${sent.hash}`);
