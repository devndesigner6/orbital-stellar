#![no_std]

//! Orbital V2: N-asset stablecoin pool with 31 fixed depeg bands, a shared
//! torus invariant and bounded tick crossing (see `engine`). All assets use
//! 7 decimals; the engine works in WAD. Radii (`r`) cross the ABI as i128 WAD.

pub mod engine;
pub mod full_math;
pub mod math;
pub mod oracle;
pub mod torus;

use engine::{Amounts, EngineError, Pool, Position, MAX_ASSETS, MIN_FEE, SCALE};
use full_math::U256;
use math::{MathError, NUM_BANDS};
use oracle::Oracle;
use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes, Env, Symbol, Vec};

const TTL_THRESHOLD: u32 = 100_000;
const TTL_TARGET: u32 = 500_000;
/// Largest encoded pool: (1 + 31 + 7 + 1 + 31 + 1 + 62 + 2 + 4*8 + 2*31*8) words of 32 bytes.
const POOL_BUF: usize = 32 * 664;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAssets = 1,
    InvalidFee = 2,
    Expired = 3,
    Slippage = 4,
    InvalidAmount = 5,
    NothingOwed = 6,
    InvalidBand = 10,
    ZeroRadius = 11,
    MintBlockedByBoundaryTicks = 12,
    TickOutsideItsBand = 13,
    RadiusCapExceeded = 14,
    NotEnoughLiquidity = 15,
    SwapAmountTooLarge = 16,
    SwapAmountTooSmall = 17,
    ZeroSwapOutput = 18,
    SwapExceedsLiquidity = 19,
    SwapBeyondZeroPrice = 20,
    TooManyCrossings = 21,
    CrossingPartialExceedsOutputReserve = 22,
    InvariantBroken = 23,
    InsufficientRealReserves = 24,
    InvalidBoundaryState = 25,
    FeeBucketShort = 26,
    MathError = 27,
    /// Reflector reports the input asset below $0.99; the pool will not buy it.
    Depegged = 28,
}

impl From<EngineError> for Error {
    fn from(e: EngineError) -> Self {
        use EngineError as E;
        match e {
            E::Math(MathError::InvalidSwapAssets) => Error::InvalidAssets,
            E::Math(MathError::ZeroAmountIn) => Error::InvalidAmount,
            E::Math(_) => Error::MathError,
            E::InvalidBand => Error::InvalidBand,
            E::ZeroRadius => Error::ZeroRadius,
            E::MintBlockedByBoundaryTicks => Error::MintBlockedByBoundaryTicks,
            E::TickOutsideItsBand => Error::TickOutsideItsBand,
            E::RadiusCapExceeded => Error::RadiusCapExceeded,
            E::NotEnoughLiquidity => Error::NotEnoughLiquidity,
            E::SwapAmountTooLarge => Error::SwapAmountTooLarge,
            E::SwapAmountTooSmall => Error::SwapAmountTooSmall,
            E::ZeroSwapOutput => Error::ZeroSwapOutput,
            E::SwapExceedsLiquidity => Error::SwapExceedsLiquidity,
            E::SwapBeyondZeroPrice => Error::SwapBeyondZeroPrice,
            E::TooManyCrossings => Error::TooManyCrossings,
            E::CrossingPartialExceedsOutputReserve => Error::CrossingPartialExceedsOutputReserve,
            E::InvariantBroken => Error::InvariantBroken,
            E::InsufficientRealReserves => Error::InsufficientRealReserves,
            E::InvalidBoundaryState => Error::InvalidBoundaryState,
            E::FeeBucketShort => Error::FeeBucketShort,
            E::NothingOwed => Error::NothingOwed,
        }
    }
}

#[contracttype]
enum Key {
    Tokens,
    Pool,
    Position(Address, u32),
    Owed(Address, u32),
    Oracle,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BandView {
    pub r: i128,
    pub k: i128,
    pub k_norm: i128,
    pub interior: bool,
    pub pinned: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PoolView {
    /// Real token holdings backing the curve, raw units, per asset.
    pub reserves: Vec<i128>,
    pub r_interior: i128,
    pub alpha_norm: i128,
    pub interior: u32,
    pub pinned: u32,
}

#[contractevent]
pub struct Swap {
    #[topic]
    pub owner: Address,
    pub from: u32,
    pub to: u32,
    pub input: i128,
    pub output: i128,
    pub fee: i128,
}

#[contractevent]
pub struct TickCrossed {
    #[topic]
    pub band: u32,
    pub now_interior: bool,
}

#[contractevent]
pub struct Mint {
    #[topic]
    pub owner: Address,
    #[topic]
    pub band: u32,
    pub r: i128,
    pub amounts: Vec<i128>,
}

#[contractevent]
pub struct Burn {
    #[topic]
    pub owner: Address,
    #[topic]
    pub band: u32,
    pub r: i128,
    pub amounts: Vec<i128>,
}

#[contractevent]
pub struct Collect {
    #[topic]
    pub owner: Address,
    #[topic]
    pub band: u32,
    pub amounts: Vec<i128>,
}

#[contractevent]
pub struct PayoutDeferred {
    #[topic]
    pub owner: Address,
    pub asset: u32,
    pub amount: i128,
}

#[contractevent]
pub struct OwedClaimed {
    #[topic]
    pub owner: Address,
    pub asset: u32,
    pub amount: i128,
}

#[contract]
pub struct OrbitalV2;

#[contractimpl]
impl OrbitalV2 {
    /// `oracle`: optional Reflector feed with one ticker slot per asset. Immutable, no admin.
    pub fn __constructor(env: Env, tokens: Vec<Address>, fee: u32, oracle: Option<Address>, feeds: Vec<Option<Symbol>>) -> Result<(), Error> {
        let n = tokens.len();
        if !(2..=MAX_ASSETS as u32).contains(&n) {
            return Err(Error::InvalidAssets);
        }
        match oracle {
            Some(contract) if feeds.len() == n => env.storage().instance().set(&Key::Oracle, &Oracle { contract, feeds }),
            None if feeds.is_empty() => {}
            _ => return Err(Error::InvalidAssets),
        }
        if !(MIN_FEE..100_000).contains(&fee) {
            return Err(Error::InvalidFee);
        }
        for i in 0..n {
            let asset = tokens.get_unchecked(i);
            if token::Client::new(&env, &asset).decimals() != 7 {
                return Err(Error::InvalidAssets);
            }
            for j in 0..i {
                if asset == tokens.get_unchecked(j) {
                    return Err(Error::InvalidAssets);
                }
            }
        }
        env.storage().instance().set(&Key::Tokens, &tokens);
        save_pool(&env, &Pool::new(n, fee)?);
        Ok(())
    }

    /// Keep the pool (and its code) live without a write; anyone may pay for it.
    pub fn bump(env: Env) {
        renew(&env);
    }

    pub fn assets(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Tokens).unwrap()
    }

    pub fn oracle(env: Env) -> Option<Oracle> {
        env.storage().instance().get(&Key::Oracle)
    }

    /// True when a fresh Reflector price puts `asset` below $0.99, so swaps into the pool with it are refused.
    pub fn depegged(env: Env, asset: u32) -> bool {
        Self::oracle(env.clone()).is_some_and(|o| oracle::depegged(&env, &o, asset))
    }

    pub fn fee(env: Env) -> u32 {
        load_pool(&env).fee
    }

    pub fn state(env: Env) -> PoolView {
        let p = load_pool(&env);
        let mut reserves = Vec::new(&env);
        for a in 0..p.n() {
            reserves.push_back(raw_down(p.reserves[a] - p.virtual_reserve));
        }
        PoolView {
            reserves,
            r_interior: p.torus.r_int.as_i128(),
            alpha_norm: if p.torus.r_int == U256::ZERO { -1 } else { p.alpha_norm_now().as_i128() },
            interior: p.interior,
            pinned: p.pinned,
        }
    }

    pub fn band(env: Env, id: u32) -> Result<BandView, Error> {
        let p = load_pool(&env);
        let b = band_index(id)?;
        Ok(BandView {
            r: p.ticks[b].r.as_i128(),
            k: p.ticks[b].k.as_i128(),
            k_norm: p.k_norm[b].as_i128(),
            interior: p.is_interior(b),
            pinned: p.pinned >> b & 1 == 1,
        })
    }

    /// Radius owned by `owner` in band `id`, WAD.
    pub fn position(env: Env, owner: Address, id: u32) -> Result<i128, Error> {
        band_index(id)?;
        Ok(load_position(&env, &owner, id).r.as_i128())
    }

    /// Fees `owner` could collect from band `id` now, raw units.
    pub fn fees_owed(env: Env, owner: Address, id: u32) -> Result<Vec<i128>, Error> {
        let p = load_pool(&env);
        let mut pos = load_position(&env, &owner, id);
        p.settle(&mut pos, band_index(id)?);
        Ok(raw_vec(&env, &p, &pos.owed, false))
    }

    pub fn owed(env: Env, owner: Address, asset: u32) -> i128 {
        env.storage().persistent().get(&Key::Owed(owner, asset)).unwrap_or(0)
    }

    /// (output, fee) in raw units for swapping `amount` raw of `from`.
    pub fn quote(env: Env, from: u32, to: u32, amount: i128) -> Result<(i128, i128), Error> {
        require_peg(&env, from)?;
        let mut p = load_pool(&env);
        let (out, fee, _) = p.swap_exact_in(from as usize, to as usize, wad(amount)?)?;
        Ok((raw_down(out), raw_down(fee)))
    }

    /// Raw deposit per asset for minting radius `r` (WAD) in band `id`.
    pub fn preview_deposit(env: Env, id: u32, r: i128) -> Result<Vec<i128>, Error> {
        let p = load_pool(&env);
        let (amounts, ..) = p.deposit_amounts(band_index(id)?, radius(r)?)?;
        Ok(raw_vec(&env, &p, &amounts, true))
    }

    /// Raw payout per asset for burning radius `r` of `owner`'s band `id`.
    pub fn preview_withdraw(env: Env, owner: Address, id: u32, r: i128) -> Result<Vec<i128>, Error> {
        let mut p = load_pool(&env);
        let mut pos = load_position(&env, &owner, id);
        let amounts = p.burn(&mut pos, band_index(id)?, radius(r)?)?;
        Ok(raw_vec(&env, &p, &amounts, false))
    }

    pub fn deposit(env: Env, owner: Address, id: u32, r: i128, max_amounts: Vec<i128>, deadline: u32) -> Result<Vec<i128>, Error> {
        require_deadline(&env, deadline)?;
        owner.require_auth();
        let mut p = load_pool(&env);
        let band = band_index(id)?;
        let mut pos = load_position(&env, &owner, id);
        let minted = p.mint(&mut pos, band, radius(r)?)?;
        let amounts = raw_vec(&env, &p, &minted, true);
        if amounts.iter().all(|a| a == 0) {
            return Err(Error::InvalidAmount);
        }
        check_len(&p, &max_amounts)?;
        for a in 0..amounts.len() {
            if amounts.get_unchecked(a) > max_amounts.get_unchecked(a) {
                return Err(Error::Slippage);
            }
        }
        save_pool(&env, &p);
        save_position(&env, &owner, id, &pos);
        let tokens = Self::assets(env.clone());
        let me = env.current_contract_address();
        for a in 0..amounts.len() {
            let amt = amounts.get_unchecked(a);
            if amt > 0 {
                // shortcut: trusts the token to move exactly `amt` (true for SACs); add a balance-delta check before listing fee-on-transfer tokens.
                token::Client::new(&env, &tokens.get_unchecked(a)).transfer(&owner, &me, &amt);
            }
        }
        Mint { owner, band: id, r, amounts: amounts.clone() }.publish(&env);
        Ok(amounts)
    }

    pub fn withdraw(env: Env, owner: Address, id: u32, r: i128, min_amounts: Vec<i128>, deadline: u32) -> Result<Vec<i128>, Error> {
        require_deadline(&env, deadline)?;
        owner.require_auth();
        let mut p = load_pool(&env);
        let mut pos = load_position(&env, &owner, id);
        let burned = p.burn(&mut pos, band_index(id)?, radius(r)?)?;
        let amounts = raw_vec(&env, &p, &burned, false);
        check_len(&p, &min_amounts)?;
        for a in 0..amounts.len() {
            let min = min_amounts.get_unchecked(a);
            if min < 0 || amounts.get_unchecked(a) < min {
                return Err(Error::Slippage);
            }
        }
        save_pool(&env, &p);
        save_position(&env, &owner, id, &pos);
        Burn { owner: owner.clone(), band: id, r, amounts: amounts.clone() }.publish(&env);
        for a in 0..amounts.len() {
            pay_or_defer(&env, &owner, a, amounts.get_unchecked(a));
        }
        Ok(amounts)
    }

    pub fn swap(env: Env, owner: Address, from: u32, to: u32, amount: i128, min_out: i128, deadline: u32) -> Result<i128, Error> {
        require_deadline(&env, deadline)?;
        owner.require_auth();
        require_peg(&env, from)?;
        let mut p = load_pool(&env);
        let (out, fee, crossed) = p.swap_exact_in(from as usize, to as usize, wad(amount)?)?;
        let output = raw_down(out);
        if output == 0 {
            return Err(Error::ZeroSwapOutput);
        }
        if min_out <= 0 || output < min_out {
            return Err(Error::Slippage);
        }
        save_pool(&env, &p);
        let tokens = Self::assets(env.clone());
        let me = env.current_contract_address();
        token::Client::new(&env, &tokens.get_unchecked(from)).transfer(&owner, &me, &amount);
        token::Client::new(&env, &tokens.get_unchecked(to)).transfer(&me, &owner, &output);
        for k in 0..crossed.len {
            let (band, now_interior) = crossed.items[k];
            TickCrossed { band, now_interior }.publish(&env);
        }
        Swap { owner, from, to, input: amount, output, fee: raw_down(fee) }.publish(&env);
        Ok(output)
    }

    pub fn collect(env: Env, owner: Address, id: u32) -> Result<Vec<i128>, Error> {
        owner.require_auth();
        let mut p = load_pool(&env);
        let mut pos = load_position(&env, &owner, id);
        let raw = p.collect(&mut pos, band_index(id)?)?;
        save_pool(&env, &p);
        save_position(&env, &owner, id, &pos);
        let mut amounts = Vec::new(&env);
        for a in 0..p.n() {
            amounts.push_back(raw[a].as_i128());
        }
        Collect { owner: owner.clone(), band: id, amounts: amounts.clone() }.publish(&env);
        for a in 0..amounts.len() {
            pay_or_defer(&env, &owner, a, amounts.get_unchecked(a));
        }
        Ok(amounts)
    }

    /// Pay `owner` what an earlier payout of `asset` could not deliver.
    pub fn claim_owed(env: Env, owner: Address, asset: u32) -> Result<i128, Error> {
        owner.require_auth();
        let key = Key::Owed(owner.clone(), asset);
        let amount: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if amount == 0 {
            return Err(Error::NothingOwed);
        }
        env.storage().persistent().remove(&key);
        let token = Self::assets(env.clone()).get_unchecked(asset);
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &owner, &amount);
        OwedClaimed { owner, asset, amount }.publish(&env);
        Ok(amount)
    }
}

/// Pay one asset; if its token refuses (paused, frozen trustline) hold it
/// for `claim_owed` instead, so one stuck asset never blocks the others.
fn pay_or_defer(env: &Env, owner: &Address, asset: u32, amount: i128) {
    if amount <= 0 {
        return;
    }
    let token = OrbitalV2::assets(env.clone()).get_unchecked(asset);
    let paid = token::Client::new(env, &token).try_transfer(&env.current_contract_address(), owner, &amount);
    if !matches!(paid, Ok(Ok(()))) {
        let key = Key::Owed(owner.clone(), asset);
        let held: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        env.storage().persistent().set(&key, &(held + amount));
        extend(env, &key);
        PayoutDeferred { owner: owner.clone(), asset, amount }.publish(env);
    }
}

fn require_peg(env: &Env, asset: u32) -> Result<(), Error> {
    if OrbitalV2::depegged(env.clone(), asset) { Err(Error::Depegged) } else { Ok(()) }
}

fn band_index(id: u32) -> Result<usize, Error> {
    if (id as usize) < NUM_BANDS { Ok(id as usize) } else { Err(Error::InvalidBand) }
}

fn radius(r: i128) -> Result<U256, Error> {
    if r <= 0 { Err(Error::ZeroRadius) } else { Ok(U256::from(r as u128)) }
}

fn wad(raw: i128) -> Result<U256, Error> {
    if raw <= 0 { Err(Error::InvalidAmount) } else { Ok(U256::from(raw as u128) * SCALE) }
}

fn raw_down(x: U256) -> i128 {
    (x / SCALE).as_i128()
}

fn raw_vec(env: &Env, p: &Pool, a: &Amounts, up: bool) -> Vec<i128> {
    let mut v = Vec::new(env);
    for i in 0..p.n() {
        let q = if up { (a[i] + SCALE - U256::ONE) / SCALE } else { a[i] / SCALE };
        v.push_back(q.as_i128());
    }
    v
}

fn check_len(p: &Pool, v: &Vec<i128>) -> Result<(), Error> {
    if v.len() as usize == p.n() { Ok(()) } else { Err(Error::InvalidAmount) }
}

fn require_deadline(env: &Env, deadline: u32) -> Result<(), Error> {
    if env.ledger().sequence() > deadline { Err(Error::Expired) } else { Ok(()) }
}

fn extend(env: &Env, key: &Key) {
    let limit = env.storage().max_ttl().min(TTL_TARGET);
    env.storage().persistent().extend_ttl(key, limit.min(TTL_THRESHOLD), limit);
}

fn renew(env: &Env) {
    let limit = env.storage().max_ttl().min(TTL_TARGET);
    env.storage().instance().extend_ttl(limit.min(TTL_THRESHOLD), limit);
}

// ── Encoding: U256 words, big-endian, n-sized per-asset arrays ─────────

struct W<'a> {
    buf: &'a mut [u8],
    at: usize,
}

impl W<'_> {
    fn put(&mut self, x: U256) {
        self.buf[self.at..self.at + 32].copy_from_slice(&x.to_be_bytes());
        self.at += 32;
    }
    fn get(&mut self) -> U256 {
        let mut b = [0u8; 32];
        b.copy_from_slice(&self.buf[self.at..self.at + 32]);
        self.at += 32;
        U256::from_be_bytes(b)
    }
}

fn save_pool(env: &Env, p: &Pool) {
    let mut buf = [0u8; POOL_BUF];
    let mut w = W { buf: &mut buf, at: 0 };
    let n = p.n();
    w.put(U256::from(p.torus.n));
    w.put(U256::from(p.fee));
    for x in p.k_norm {
        w.put(x);
    }
    let t = &p.torus;
    for x in [t.r_int, t.k_bound, t.s_bound, t.sum_x, t.sum_x_sq, t.sqrt_n, p.virtual_reserve, p.radius_total] {
        w.put(x);
    }
    w.put(U256::from(p.interior));
    w.put(U256::from(p.pinned));
    for arr in [&p.reserves, &p.fees_accrued, &p.fee_growth_global, &p.fee_growth_carry] {
        for x in &arr[..n] {
            w.put(*x);
        }
    }
    for b in 0..NUM_BANDS {
        w.put(p.tick_virtual[b]);
        w.put(p.ticks[b].k);
        w.put(p.ticks[b].r);
        for x in &p.growth_inside[b][..n] {
            w.put(*x);
        }
        for x in &p.growth_snapshot[b][..n] {
            w.put(*x);
        }
    }
    let len = w.at;
    env.storage().instance().set(&Key::Pool, &Bytes::from_slice(env, &buf[..len]));
    renew(env);
}

fn load_pool(env: &Env) -> Pool {
    let bytes: Bytes = env.storage().instance().get(&Key::Pool).unwrap();
    let mut buf = [0u8; POOL_BUF];
    let len = bytes.len() as usize;
    bytes.copy_into_slice(&mut buf[..len]);
    let mut w = W { buf: &mut buf, at: 0 };
    let n = w.get().as_u32();
    let fee = w.get().as_u32();
    let mut p = Pool::new_unchecked(n, fee);
    for b in 0..NUM_BANDS {
        p.k_norm[b] = w.get();
    }
    p.torus.r_int = w.get();
    p.torus.k_bound = w.get();
    p.torus.s_bound = w.get();
    p.torus.sum_x = w.get();
    p.torus.sum_x_sq = w.get();
    p.torus.sqrt_n = w.get();
    p.virtual_reserve = w.get();
    p.radius_total = w.get();
    p.interior = w.get().as_u32();
    p.pinned = w.get().as_u32();
    for arr in [&mut p.reserves, &mut p.fees_accrued, &mut p.fee_growth_global, &mut p.fee_growth_carry] {
        for x in arr[..n as usize].iter_mut() {
            *x = w.get();
        }
    }
    for b in 0..NUM_BANDS {
        p.tick_virtual[b] = w.get();
        p.ticks[b].k = w.get();
        p.ticks[b].r = w.get();
        for x in p.growth_inside[b][..n as usize].iter_mut() {
            *x = w.get();
        }
        for x in p.growth_snapshot[b][..n as usize].iter_mut() {
            *x = w.get();
        }
    }
    p
}

fn load_position(env: &Env, owner: &Address, id: u32) -> Position {
    let mut pos = Position::default();
    let Some(bytes) = env.storage().persistent().get::<_, Bytes>(&Key::Position(owner.clone(), id)) else {
        return pos;
    };
    let mut buf = [0u8; 32 * (1 + 2 * MAX_ASSETS)];
    let len = bytes.len() as usize;
    bytes.copy_into_slice(&mut buf[..len]);
    let n = (len / 32 - 1) / 2;
    let mut w = W { buf: &mut buf, at: 0 };
    pos.r = w.get();
    for a in 0..n {
        pos.growth_last[a] = w.get();
        pos.owed[a] = w.get();
    }
    pos
}

fn save_position(env: &Env, owner: &Address, id: u32, pos: &Position) {
    let key = Key::Position(owner.clone(), id);
    if pos.r == U256::ZERO && pos.owed.iter().all(|x| *x == U256::ZERO) {
        env.storage().persistent().remove(&key);
        return;
    }
    let n = load_pool_n(env);
    let mut buf = [0u8; 32 * (1 + 2 * MAX_ASSETS)];
    let mut w = W { buf: &mut buf, at: 0 };
    w.put(pos.r);
    for a in 0..n {
        w.put(pos.growth_last[a]);
        w.put(pos.owed[a]);
    }
    let len = w.at;
    env.storage().persistent().set(&key, &Bytes::from_slice(env, &buf[..len]));
    extend(env, &key);
}

fn load_pool_n(env: &Env) -> usize {
    OrbitalV2::assets(env.clone()).len() as usize
}

#[cfg(test)]
mod engine_tests;
#[cfg(test)]
mod test;
#[cfg(test)]
mod vectors;
#[cfg(test)]
mod props;
