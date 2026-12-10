import {
  Account, Address, Keypair, Networks, Operation, StrKey, TransactionBuilder, rpc, xdr,
} from "@stellar/stellar-sdk";
import type { SmartAccountKit } from "smart-account-kit";
import { contractError } from "./orbital-v2";

// Testnet deployments from the Smart Account Kit (stellar-accounts v0.8.0).
const RPC_URL = "https://soroban-testnet.stellar.org";
const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const FEE_PAYER_KEY = "orbital.passkey.feePayer.v1";
const server = new rpc.Server(RPC_URL);

let initialized: Promise<SmartAccountKit> | undefined;

async function passkeyKit() {
  initialized ??= import("smart-account-kit").then(({ SmartAccountKit, IndexedDBStorage }) => new SmartAccountKit({
    rpcUrl: RPC_URL, networkPassphrase: Networks.TESTNET, accountWasmHash: ACCOUNT_WASM_HASH,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER, storage: new IndexedDBStorage(), rpName: "Orbital",
  })).catch((error) => { initialized = undefined; throw error; });
  return initialized;
}

// The smart account authorizes with its passkey; this throwaway Testnet key only pays fees.
// shortcut: Friendbot-funded browser key as fee payer, Testnet only; use a relayer before any mainnet use.
async function feePayer() {
  let secret = localStorage.getItem(FEE_PAYER_KEY);
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) {
    secret = Keypair.random().secret();
    localStorage.setItem(FEE_PAYER_KEY, secret);
  }
  const keypair = Keypair.fromSecret(secret);
  try { return { keypair, account: await server.getAccount(keypair.publicKey()) }; }
  catch (error) {
    // Fund only a key the network has never seen; any other failure is an RPC problem, not a funding one.
    if (!/not found/i.test(error instanceof Error ? error.message : "")) throw new Error("Stellar RPC is unavailable. Retry in a moment.");
    const funded = await fetch("https://friendbot.stellar.org/?addr=" + keypair.publicKey());
    if (!funded.ok) throw new Error("Testnet fee funding failed. Retry in a minute.");
    return { keypair, account: await server.getAccount(keypair.publicKey()) };
  }
}

async function send(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], source?: Awaited<ReturnType<typeof feePayer>>) {
  const { keypair, account } = source ?? await feePayer();
  const build = (from: Account) => new TransactionBuilder(from, { fee: "1000", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeHostFunction({ func, auth })).setTimeout(180).build();
  const raw = build(new Account(account.accountId(), account.sequenceNumber()));
  const sim = await server.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(contractError(rpc.Api.isSimulationError(sim) ? sim.error : undefined, "Transaction simulation failed. Check your smart account balances and quote."));
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(keypair);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Error("Stellar did not accept the transaction. Refresh before retrying.");
  return sent.hash;
}

async function confirmed(hash: string) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await server.getTransaction(hash);
    if (result.status === "SUCCESS") return;
    if (result.status === "FAILED") throw new Error("Smart account deployment failed on-chain.");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }
  throw new Error("Smart account deployment is still pending. Retry connecting in a minute.");
}

export async function createPasskeyAccount() {
  const kit = await passkeyKit();
  const created = await kit.createWallet("Orbital", "Orbital Testnet account", { autoSubmit: false });
  if (!created.relayerPayload) throw new Error("The passkey account could not be prepared.");
  const { func, auth } = created.relayerPayload;
  await confirmed(await send(xdr.HostFunction.fromXDR(func, "base64"), auth.map((entry) => xdr.SorobanAuthorizationEntry.fromXDR(entry, "base64"))));
  const connected = await kit.connectWallet({ contractId: created.contractId, credentialId: created.credentialId });
  if (!connected) throw new Error("The passkey account was deployed but could not connect. Use your existing passkey.");
  return connected.contractId;
}

export async function connectPasskeyAccount() {
  const kit = await passkeyKit();
  const connected = await kit.connectWallet({ prompt: true });
  if (!connected) throw new Error("No passkey account was found. Create one first.");
  return connected.contractId;
}

export async function disconnectPasskeyAccount() {
  await (await passkeyKit()).disconnect();
}

// Simulate, have the passkey sign the smart account's auth entries, then submit with signed auth.
export async function invokeWithPasskey(owner: string, operation: xdr.Operation) {
  const kit = await passkeyKit();
  if (kit.contractId !== owner) throw new Error("Your passkey account changed. Reconnect before signing.");
  const func = operation.body().invokeHostFunctionOp().hostFunction();
  const payer = await feePayer();
  const recording = new TransactionBuilder(new Account(payer.account.accountId(), payer.account.sequenceNumber()), { fee: "1000", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeHostFunction({ func, auth: [] })).setTimeout(180).build();
  const sim = await server.simulateTransaction(recording);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error(contractError(rpc.Api.isSimulationError(sim) ? sim.error : undefined, "Transaction simulation failed. Check your smart account balances and quote."));
  const auth: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of sim.result.auth) {
    const credentials = entry.credentials();
    const isOwner = credentials.switch() === xdr.SorobanCredentialsType.sorobanCredentialsAddress() &&
      Address.fromScAddress(credentials.address().address()).toString() === owner;
    // Only the account's default rule (id 0) holds the passkey signer.
    auth.push(isOwner ? xdr.SorobanAuthorizationEntry.fromXDR(await kit.signAuthEntry(entry.toXDR("base64"), { contextRuleIds: [0] }), "base64") : entry);
  }
  return send(func, auth, payer);
}
