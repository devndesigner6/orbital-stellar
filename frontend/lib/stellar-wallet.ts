import { Networks, StrKey } from "@stellar/stellar-sdk";

let initialized: Promise<typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit> | undefined;

async function walletKit() {
  initialized ??= (async () => {
    const [{ StellarWalletsKit }, { defaultModules }] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
    ]);
    const modules = defaultModules();
    const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim();
    if (projectId) {
      const { WalletConnectModule, WalletConnectTargetChain } = await import("@creit.tech/stellar-wallets-kit/modules/wallet-connect");
      modules.push(new WalletConnectModule({
        projectId, allowedChains: [WalletConnectTargetChain.TESTNET],
        metadata: {
          name: "Orbital", description: "Stablecoin liquidity on Stellar",
          url: window.location.origin, icons: [new URL("/logo.svg", window.location.origin).href],
        },
      }));
    }
    StellarWalletsKit.init({ modules });
    StellarWalletsKit.setNetwork(Networks.TESTNET);
    return StellarWalletsKit;
  })().catch((error) => { initialized = undefined; throw error; });
  return initialized;
}

export async function connectWallet() {
  const kit = await walletKit();
  const { address } = await kit.authModal();
  if (!StrKey.isValidEd25519PublicKey(address)) throw new Error("The wallet returned an invalid Stellar account.");
  return address;
}

export async function disconnectWallet() {
  const kit = await walletKit();
  await kit.disconnect();
}

export async function signStellarTransaction(xdr: string, address: string) {
  const kit = await walletKit();
  // WalletConnect's fetchAddress starts a new pairing; its existing session owns the selected account.
  const current = kit.selectedModule.productId === "wallet_connect" ? await kit.getAddress() : await kit.fetchAddress();
  if (current.address !== address) throw new Error("Your wallet account changed. Reconnect before signing.");
  return kit.signTransaction(xdr, { address, networkPassphrase: Networks.TESTNET });
}
