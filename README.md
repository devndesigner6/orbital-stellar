# Orbital on Stellar

Orbital is a stablecoin liquidity protocol built on Soroban. It lets users trade between USDC and PYUSD, supply liquidity in a concentration band, and verify activity in the Stellar explorer.

[Open Orbital](https://orbital-stellar.vercel.app) · [Source code](https://github.com/devndesigner6/orbital-stellar)

**Developer:** [Hemanth Peddada](https://hemanthme.in)

The frontend retains Orbital's visual system across swaps, pools, positions and transaction receipts. Active screens read Stellar RPC data and submit Soroban transactions.

## Product

- **Swap:** Request a quote from the contract, review the estimated and minimum output, sign with a supported Stellar wallet through Stellar Wallets Kit, and follow the transaction in Stellar Expert.
- **Liquidity:** Deposit or withdraw proportional amounts of the pool assets. Each band has separate reserves and LP share balances.
- **Positions:** Inspect the connected wallet's balances and shares. Create issuer trustlines before receiving a Stellar asset in a classic account.
- **Market prices:** A configured Reflector oracle publishes independent USD references with an observation time and stale-price indicator. The pool computes execution quotes using its own reserves.

## Run locally

The site lives in `frontend/` and the contract in `soroban/`.

```sh
cd frontend
npm ci --legacy-peer-deps
npm run dev
```

Use Node.js 22. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_ORBITAL_POOL` to the deployed Stellar Testnet contract. Set `NEXT_PUBLIC_REFLECTOR_ORACLE` to the verified USD-denominated Reflector Testnet feed. Set `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` to your public Reown project ID. Configure the same variables in the separate Stellar Vercel project and run `npm run build` before release.

## Build and deploy the contract

```sh
cd soroban
rustup target add wasm32v1-none
cargo test --lib
stellar contract build
```

Use a configured Testnet identity with test XLM. Deploy with the assets in the order shown below.

```sh
stellar contract deploy --network testnet --source orbital-testnet \
  --wasm target/wasm32v1-none/release/orbital_pool.wasm \
  -- --tokens '["CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA","CACZL3MGXXP3O6ROMB4Q36ROFULRWD6QARPE3AKWPSWMYZVF2474CBXP"]'
```

| Index | Asset | Testnet contract |
| --- | --- | --- |
| 0 | USDC | [CBIEL…DAMA](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| 1 | PYUSD | [CACZL…CBXP](https://stellar.expert/explorer/testnet/contract/CACZL3MGXXP3O6ROMB4Q36ROFULRWD6QARPE3AKWPSWMYZVF2474CBXP) |

Verify the constructor asset vector, then fund a band with a proportional deposit. Record the transaction hashes for a signed deposit, both swap directions, and a withdrawal. Check account balances and reserves after confirmation.

## Deployed contract

- **Network:** Stellar Testnet
- **Pool:** [CBCXO56APYMDAIGNIYFMRFHTJPIOLE3HL4G4RZINDGR3M7ZNLGNXHWCY](https://stellar.expert/explorer/testnet/contract/CBCXO56APYMDAIGNIYFMRFHTJPIOLE3HL4G4RZINDGR3M7ZNLGNXHWCY)
- **Deployment:** [85cb97e844b1cebf9d0befc907fba919c6eb3709578869f5213f92c5e1869dd8](https://stellar.expert/explorer/testnet/tx/85cb97e844b1cebf9d0befc907fba919c6eb3709578869f5213f92c5e1869dd8)
- **Validation:** `cargo test --lib` passes 9 contract tests, including authorization, rollback, rounding and band isolation.

## How the curve works

Each band prices a reserve basket on a shifted sphere. For a swap, the contract solves the two affected reserve coordinates and rounds the output down. It charges a 1 basis point fee on input and credits the fee to the band. The band selected at execution determines the reserve book. LP share calculations round deposits up and withdrawals down. Swaps enforce minimum output and a ledger deadline.

The implementation supports up to eight distinct, seven-decimal assets that share a reference denomination. This release uses independent band books. Aggregation across bands, automated depeg protection and passkey transaction signing are future work. Use the contracts on Stellar Testnet while the end-to-end flow and protocol invariants are verified.

[Stellar network docs](https://developers.stellar.org/docs/networks) · [Circle USDC](https://developers.stellar.org/docs/build/agentic-payments/x402#testnet-usdc) · [Paxos PYUSD](https://docs.paxos.com/guides/stablecoin/pyusd/testnet) · [Reflector](https://reflector.network/docs/interface)

## Stellar Testnet deployment

Pool contract `CBCXO56APYMDAIGNIYFMRFHTJPIOLE3HL4G4RZINDGR3M7ZNLGNXHWCY` was deployed on December 5, 2026. [Deployment receipt](https://stellar.expert/explorer/testnet/tx/85cb97e844b1cebf9d0befc907fba919c6eb3709578869f5213f92c5e1869dd8).

Issuer-token funding and signed liquidity lifecycle receipts are pending.
