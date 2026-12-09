// Orbital V2 Testnet lifecycle: `deploy`, `seed`, `prove` (two swaps, partial
// LP exit, fee collect). Every step simulates first; `--dry-run` stops there.
// Receipts are appended to soroban/deployments.json under `testnetV2`.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import {
  Address, Contract, Keypair, Networks, Operation, StrKey, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const SEEDER = "GCY7JEODWJB5P3KU6SDN52GE5WWVMJOUVQUTLMQKKPBZVPDGLOLF3K2B";
const WASM = new URL("../../soroban-v2/target/orbital_v2.optimized.wasm", import.meta.url);
const RECORD = new URL("../../soroban/deployments.json", import.meta.url);
const SALT = createHash("sha256").update("orbital-v2/testnet/2").digest(); // /1 is the pre-2bb7e52 deploy (testnetV2Legacy)
const WAD = 10n ** 18n;
const FEE = 100; // hundredths of a bip: 1 bp
const SEED_BANDS = [30, 15]; // full range, and the 0.98 depeg band
const SEED_PER_BAND = 30_000_000n; // ~3 tokens of each asset per band

const step = process.argv[2];
const DRY_RUN = process.argv.includes("--dry-run");
if (!["deploy", "seed", "prove"].includes(step)) throw new Error("usage: v2-testnet.mjs deploy|seed|prove [--dry-run]");
const record = JSON.parse(await readFile(RECORD, "utf8"));
const v1 = record.testnet;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("Refusing to sign on a non-Testnet network.");
const secret = process.env.ORBITAL_TEST_SIGNER;
if (!DRY_RUN && !secret) throw new Error("ORBITAL_TEST_SIGNER must be set in the process environment.");
const signer = secret ? Keypair.fromSecret(secret) : null;
if (signer && signer.publicKey() !== SEEDER) throw new Error("The signer does not own the funded Testnet account.");

const u32 = (v) => nativeToScVal(v, { type: "u32" });
const i128 = (v) => nativeToScVal(v, { type: "i128" });
const vecI128 = (vs) => xdr.ScVal.scvVec(vs.map(i128));
const me = () => new Address(SEEDER).toScVal();
const json = (v) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const build = async (op) => new TransactionBuilder(await server.getAccount(SEEDER), {
  fee: "10000000", networkPassphrase: Networks.TESTNET,
}).addOperation(op).setTimeout(120).build();

async function simulate(op) {
  const sim = await server.simulateTransaction(await build(op));
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`Simulation failed: ${sim.error ?? "unknown"}`);
  return sim;
}

async function read(contract, method, args = []) {
  const sim = await simulate(new Contract(contract).call(method, ...args));
  return scValToNative(sim.result.retval);
}

// Simulate, print resources, then (unless dry run) sign, send and confirm once.
async function send(label, op) {
  const raw = await build(op);
  const sim = await server.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${label} simulation failed: ${sim.error ?? "unknown"}`);
  const cpu = sim.transactionData?.build().resources().instructions();
  console.log(json({ step: label, simulated: true, minResourceFee: sim.minResourceFee, cpuInstructions: cpu,
    result: sim.result ? scValToNative(sim.result.retval) : null }));
  if (DRY_RUN) return null;
  const tx = rpc.assembleTransaction(raw, sim).build();
  if (tx.networkPassphrase !== Networks.TESTNET) throw new Error("Envelope is not bound to Testnet.");
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`${label} rejected: ${sent.status}`);
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((r) => setTimeout(r, 2_000));
    const receipt = await server.getTransaction(sent.hash);
    if (receipt.status === "SUCCESS") {
      const horizon = await fetch(`https://horizon-testnet.stellar.org/transactions/${sent.hash}`).then((r) => r.json());
      if (!horizon.successful) throw new Error(`${label}: Horizon does not report success for ${sent.hash}`);
      const out = { step: label, hash: sent.hash, ledger: receipt.ledger, feeCharged: horizon.fee_charged, cpuInstructions: cpu,
        result: receipt.returnValue ? scValToNative(receipt.returnValue) : null };
      console.log(json(out));
      return out;
    }
    if (receipt.status === "FAILED") throw new Error(`${label} failed on chain: ${sent.hash}`);
  }
  throw new Error(`${label} confirmation pending: ${sent.hash}. Check it before rerunning.`);
}

async function saveEvidence(entry) {
  const fresh = JSON.parse(await readFile(RECORD, "utf8"));
  fresh.testnetV2 = { ...(fresh.testnetV2 ?? {}), ...entry };
  await writeFile(RECORD, JSON.stringify(JSON.parse(json(fresh)), null, 2) + "\n");
}

const wasm = await readFile(WASM);
const wasmHash = createHash("sha256").update(wasm).digest();
const contractId = StrKey.encodeContract(createHash("sha256").update(xdr.HashIdPreimage.envelopeTypeContractId(
  new xdr.HashIdPreimageContractId({
    networkId: createHash("sha256").update(Networks.TESTNET).digest(),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({
      address: new Address(SEEDER).toScAddress(), salt: SALT })),
  })).toXDR()).digest());
const exists = async () => {
  try { await server.getContractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance()); return true; } catch { return false; }
};

if (step === "deploy") {
  if (await exists()) throw new Error(`V2 already deployed at ${contractId}; refusing a duplicate deploy.`);
  for (const [i, asset] of v1.assets.entries()) {
    const decimals = await read(asset, "decimals");
    if (decimals !== 7) throw new Error(`Asset ${i} has ${decimals} decimals.`);
  }
  console.log(json({ contractId, wasmSha256: wasmHash.toString("hex"), wasmBytes: wasm.length }));
  const upload = await send("upload", Operation.uploadContractWasm({ wasm }));
  const created = await send("deploy", Operation.createCustomContract({
    address: new Address(SEEDER), wasmHash, salt: SALT,
    constructorArgs: [xdr.ScVal.scvVec(v1.assets.map((a) => new Address(a).toScVal())), u32(FEE)],
  }));
  if (!DRY_RUN) {
    const assets = await read(contractId, "assets");
    if (json(assets) !== json(v1.assets)) throw new Error("Deployed V2 reports unexpected assets.");
    await saveEvidence({ networkPassphrase: Networks.TESTNET, pool: contractId, wasmSha256: wasmHash.toString("hex"),
      fee: FEE, assets, uploadTx: upload.hash, deployTx: created.hash, deployLedger: created.ledger });
  }
}

if (step === "seed") {
  if (!(await exists())) throw new Error("Deploy V2 first.");
  const deposits = [];
  for (const band of SEED_BANDS) {
    if ((await read(contractId, "position", [me(), u32(band)])) > 0n) throw new Error(`Band ${band} is already seeded.`);
    const unit = await read(contractId, "preview_deposit", [u32(band), i128(WAD)]);
    const r = (SEED_PER_BAND * WAD) / unit[0];
    const amounts = await read(contractId, "preview_deposit", [u32(band), i128(r)]);
    const { sequence } = await server.getLatestLedger();
    const out = await send(`deposit band ${band}`, new Contract(contractId).call("deposit", me(), u32(band), i128(r),
      vecI128(amounts), u32(sequence + 20)));
    if (out) deposits.push({ band, r, amounts, ...out });
  }
  if (!DRY_RUN) await saveEvidence({ deposits, stateAfterSeed: await read(contractId, "state") });
}

if (step === "prove") {
  if (!(await exists())) throw new Error("Deploy and seed V2 first.");
  const evidence = { swaps: [], before: await read(contractId, "state") };
  for (const [from, to] of [[0, 1], [1, 0]]) {
    const amount = 1_000_000n; // 0.1 token
    const [quoted, fee] = await read(contractId, "quote", [u32(from), u32(to), i128(amount)]);
    const { sequence } = await server.getLatestLedger();
    const out = await send(`swap ${from}->${to}`, new Contract(contractId).call("swap", me(), u32(from), u32(to),
      i128(amount), i128(quoted), u32(sequence + 20)));
    if (out) evidence.swaps.push({ from, to, input: amount, output: out.result, quoted, fee,
      executionDifferenceBps: Number(((amount - BigInt(out.result)) * 10_000n) / amount), ...out });
  }
  const band = SEED_BANDS[0];
  const owned = await read(contractId, "position", [me(), u32(band)]);
  const half = owned / 2n;
  const preview = await read(contractId, "preview_withdraw", [me(), u32(band), i128(half)]);
  const { sequence } = await server.getLatestLedger();
  const exit = await send(`withdraw half of band ${band}`, new Contract(contractId).call("withdraw", me(), u32(band), i128(half),
    vecI128(preview), u32(sequence + 20)));
  if (exit) evidence.withdraw = { band, r: half, amounts: preview, ...exit };
  const owed = await read(contractId, "fees_owed", [me(), u32(band)]);
  if (owed.some((x) => x > 0n)) {
    const got = await send(`collect band ${band}`, new Contract(contractId).call("collect", me(), u32(band)));
    if (got) evidence.collect = { band, ...got };
  } else {
    console.log(json({ step: "collect", skipped: "fees below one stroop", owed }));
  }
  evidence.after = await read(contractId, "state");
  if (!DRY_RUN) await saveEvidence({ prove: evidence });
}
