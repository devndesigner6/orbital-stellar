//! Reflector depeg breaker. The pool refuses to take in an asset whose fresh
//! Reflector USD price sits more than `DEPEG_BPS` below $1, so LPs are not
//! sold a broken stablecoin at par. Missing, stale or failing feeds leave
//! swaps open: the breaker only ever blocks on positive evidence of a depeg.

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, Vec};

/// Block inflow below $0.99.
pub const DEPEG_BPS: i128 = 100;
/// Ignore prices older than 30 minutes (Reflector Testnet updates every 5).
pub const MAX_AGE_SECONDS: u64 = 1_800;

/// Reflector's SEP-40 asset key.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
pub trait Reflector {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Oracle {
    pub contract: Address,
    /// Reflector ticker per pool asset; `None` means no feed covers it.
    pub feeds: Vec<Option<Symbol>>,
}

/// Fresh USD price of pool asset `asset` as (price, decimals), if any.
pub fn fresh_price(env: &Env, oracle: &Oracle, asset: u32) -> Option<(i128, u32)> {
    let ticker = oracle.feeds.get(asset).flatten()?;
    let client = ReflectorClient::new(env, &oracle.contract);
    let decimals = client.try_decimals().ok()?.ok()?;
    let data = client.try_lastprice(&Asset::Other(ticker)).ok()?.ok()??;
    let now = env.ledger().timestamp();
    if data.price <= 0 || decimals > 18 || data.timestamp > now || now - data.timestamp > MAX_AGE_SECONDS {
        return None;
    }
    Some((data.price, decimals))
}

pub fn depegged(env: &Env, oracle: &Oracle, asset: u32) -> bool {
    match fresh_price(env, oracle, asset) {
        Some((price, decimals)) => {
            let one = 10i128.pow(decimals);
            price * 10_000 < one * (10_000 - DEPEG_BPS)
        }
        None => false,
    }
}
