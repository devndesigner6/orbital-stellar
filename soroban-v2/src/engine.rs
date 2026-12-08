//! The pool engine: a port of the reference `OrbitalHook` state machine
//! (exact-input swap walk with tick crossing, mint, burn, per-band fee
//! growth). Pure and allocation-free; `lib.rs` owns storage and tokens.

use crate::full_math::{mul_div, mul_div_up, sqrt, I256, U256, WAD};
use crate::math::{self, band_k_norm, equal_price_point, u, MathError, NUM_BANDS};
use crate::torus::{self, TorusState};

pub const MAX_ASSETS: usize = 8;
pub const MAX_CROSSINGS: u32 = 20;
pub const MAX_RINT: U256 = U256::new(10_000_000_000_000_000_000_000_000_000_000_000);
pub const MIN_FEE: u32 = 10;
/// Raw 7-decimal token units to WAD.
pub const SCALE: U256 = U256::new(100_000_000_000);
const HAIRCUT: U256 = U256::new(1_000_000_000);
const FEE_DENOM: U256 = U256::new(1_000_000);

#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum EngineError {
    Math(MathError),
    InvalidBand,
    ZeroRadius,
    MintBlockedByBoundaryTicks,
    TickOutsideItsBand,
    RadiusCapExceeded,
    NotEnoughLiquidity,
    SwapAmountTooLarge,
    SwapAmountTooSmall,
    ZeroSwapOutput,
    SwapExceedsLiquidity,
    SwapBeyondZeroPrice,
    TooManyCrossings,
    CrossingPartialExceedsOutputReserve,
    InvariantBroken,
    InsufficientRealReserves,
    InvalidBoundaryState,
    FeeBucketShort,
    NothingOwed,
}

impl From<MathError> for EngineError {
    fn from(e: MathError) -> Self {
        EngineError::Math(e)
    }
}

type R<T> = Result<T, EngineError>;
pub type Amounts = [U256; MAX_ASSETS];
const ZERO: Amounts = [U256::ZERO; MAX_ASSETS];

#[derive(Copy, Clone, Debug, Default, Eq, PartialEq)]
pub struct Tick {
    pub k: U256,
    pub r: U256,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pool {
    pub fee: u32,
    pub k_norm: [U256; NUM_BANDS],
    pub torus: TorusState,
    pub reserves: Amounts,
    pub virtual_reserve: U256,
    pub tick_virtual: [U256; NUM_BANDS],
    pub radius_total: U256,
    pub fees_accrued: Amounts,
    pub fee_growth_global: Amounts,
    pub fee_growth_carry: Amounts,
    pub ticks: [Tick; NUM_BANDS],
    pub interior: u32,
    pub pinned: u32,
    pub growth_inside: [Amounts; NUM_BANDS],
    pub growth_snapshot: [Amounts; NUM_BANDS],
}

#[derive(Copy, Clone, Debug, Default, Eq, PartialEq)]
pub struct Position {
    pub r: U256,
    pub growth_last: Amounts,
    pub owed: Amounts,
}

/// Bands crossed by one swap, in order, with the side each landed on.
#[derive(Copy, Clone, Debug)]
pub struct Crossings {
    pub len: usize,
    pub items: [(u32, bool); 2 * NUM_BANDS],
}

struct Seg {
    torus: TorusState,
    remaining: U256,
    fee_remaining: U256,
    crossings: Crossings,
}

impl Pool {
    pub fn new(n: u32, fee: u32) -> R<Pool> {
        Ok(Pool { k_norm: band_k_norm(n)?, ..Self::new_unchecked(n, fee) })
    }

    /// An empty pool shell with zeroed band planes, for decoding storage.
    pub fn new_unchecked(n: u32, fee: u32) -> Pool {
        Pool {
            fee,
            k_norm: [U256::ZERO; NUM_BANDS],
            torus: TorusState { n, sqrt_n: math::sqrt_n(n), ..Default::default() },
            reserves: ZERO,
            virtual_reserve: U256::ZERO,
            tick_virtual: [U256::ZERO; NUM_BANDS],
            radius_total: U256::ZERO,
            fees_accrued: ZERO,
            fee_growth_global: ZERO,
            fee_growth_carry: ZERO,
            ticks: [Tick::default(); NUM_BANDS],
            interior: 0,
            pinned: 0,
            growth_inside: [ZERO; NUM_BANDS],
            growth_snapshot: [ZERO; NUM_BANDS],
        }
    }

    pub fn n(&self) -> usize {
        self.torus.n as usize
    }

    pub fn is_interior(&self, band: usize) -> bool {
        self.interior >> band & 1 == 1
    }

    fn alpha_norm(t: &TorusState) -> U256 {
        if t.r_int == U256::ZERO {
            return U256::MAX;
        }
        let alpha_tot = mul_div(t.sum_x, WAD, t.sqrt_n);
        mul_div(alpha_tot.saturating_sub(t.k_bound), WAD, t.r_int)
    }

    pub fn alpha_norm_now(&self) -> U256 {
        Self::alpha_norm(&self.torus)
    }

    // ── Swap ───────────────────────────────────────────────────────────

    /// Exact-input swap of `gross_in` (WAD) of asset i for asset j.
    /// Returns (out WAD, fee WAD, crossings). Commits state only on Ok.
    pub fn swap_exact_in(&mut self, i: usize, j: usize, gross_in: U256) -> R<(U256, U256, Crossings)> {
        let n = self.n();
        if i == j || i >= n || j >= n {
            return Err(MathError::InvalidSwapAssets.into());
        }
        if self.torus.r_int == U256::ZERO {
            return Err(EngineError::NotEnoughLiquidity);
        }
        if gross_in > MAX_RINT {
            return Err(EngineError::SwapAmountTooLarge);
        }
        let fee = mul_div(gross_in, U256::from(self.fee), FEE_DENOM);
        if fee == U256::ZERO {
            return Err(EngineError::SwapAmountTooSmall);
        }
        let net_in = gross_in - fee;
        let mut st = Seg {
            torus: self.torus,
            remaining: net_in,
            fee_remaining: fee,
            crossings: Crossings { len: 0, items: [(0, false); 2 * NUM_BANDS] },
        };
        let out = self.walk(&mut st, i, j)?;
        if out == U256::ZERO {
            return Err(EngineError::ZeroSwapOutput);
        }
        self.fees_accrued[i] += fee;
        self.torus.r_int = st.torus.r_int;
        self.torus.k_bound = st.torus.k_bound;
        self.torus.s_bound = st.torus.s_bound;
        self.update_reserves(i, j, net_in, out);
        if self.reserves[j] < self.virtual_reserve {
            return Err(EngineError::InsufficientRealReserves);
        }
        if !torus::check_invariant(&self.torus)? {
            return Err(EngineError::InvariantBroken);
        }
        if !torus::priced_positive(&self.torus, self.reserves[i])? {
            return Err(EngineError::SwapBeyondZeroPrice);
        }
        Ok((out, fee, st.crossings))
    }

    fn walk(&mut self, st: &mut Seg, i: usize, j: usize) -> R<U256> {
        let (mut xi, mut xj) = (self.reserves[i], self.reserves[j]);
        let mut total = U256::ZERO;
        for iter in 0..MAX_CROSSINGS {
            if st.remaining == U256::ZERO {
                break;
            }
            let a_old = Self::alpha_norm(&st.torus);
            let cand_in = st.remaining;
            let found = torus::solve_swap_bounded(&st.torus, i as u32, j as u32, cand_in, xi, xj)?;
            let mut a_new = U256::MAX;
            if let Some(cand_out) = found {
                let end = torus::apply_trade(&st.torus, xi, xj, cand_in, cand_out)?;
                a_new = Self::alpha_norm(&end);
                if end.s_bound != U256::ZERO && torus::w_norm(&end) < end.s_bound {
                    a_new = U256::ZERO;
                }
            }
            let Some(band) = self.detect_crossing(a_old, a_new) else {
                let cand_out = found.ok_or(EngineError::SwapExceedsLiquidity)?;
                self.credit_segment_fee(st, i, cand_in);
                total += cand_out;
                st.remaining = U256::ZERO;
                break;
            };
            let rising = self.is_interior(band);
            if rising && self.ticks[band].r >= st.torus.r_int {
                return Err(EngineError::SwapExceedsLiquidity);
            }
            let k_norm = self.k_norm[band];
            if if rising { k_norm > a_old } else { k_norm < a_old } {
                match self.trade_to_xover(st, xi, xj, band)? {
                    None => {
                        let cand_out = found.ok_or(EngineError::SwapExceedsLiquidity)?;
                        self.credit_segment_fee(st, i, cand_in);
                        st.torus = apply_partial(&st.torus, xi, xj, cand_in, cand_out);
                        total += cand_out;
                        st.remaining = U256::ZERO;
                        self.cross_tick(band, st)?;
                        self.cross_ticks_on_plane(st, rising)?;
                        break;
                    }
                    Some((p_in, p_out)) => {
                        self.credit_segment_fee(st, i, p_in);
                        total += p_out;
                        st.remaining -= p_in;
                        st.torus = apply_partial(&st.torus, xi, xj, p_in, p_out);
                        xi += p_in;
                        xj -= p_out;
                    }
                }
            }
            self.cross_tick(band, st)?;
            self.cross_ticks_on_plane(st, rising)?;
            if iter == MAX_CROSSINGS - 1 && st.remaining > U256::ZERO {
                return Err(EngineError::TooManyCrossings);
            }
        }
        Ok(total)
    }

    fn credit_segment_fee(&mut self, st: &mut Seg, asset: usize, seg_in: U256) {
        let f = if seg_in >= st.remaining { st.fee_remaining } else { mul_div(st.fee_remaining, seg_in, st.remaining) };
        st.fee_remaining -= f;
        if f == U256::ZERO {
            return;
        }
        let r = st.torus.r_int;
        let num = f * WAD + self.fee_growth_carry[asset];
        let g = num / r;
        self.fee_growth_carry[asset] = num - g * r;
        self.fee_growth_global[asset] += g;
    }

    fn detect_crossing(&self, a_old: U256, a_new: U256) -> Option<usize> {
        if a_new == a_old {
            return None;
        }
        if a_new > a_old {
            if self.interior == 0 {
                return None;
            }
            let b = self.interior.trailing_zeros() as usize;
            return (self.k_norm[b] < a_new).then_some(b);
        }
        if self.pinned == 0 {
            return None;
        }
        let b = 31 - self.pinned.leading_zeros() as usize;
        (self.k_norm[b] > a_new).then_some(b)
    }

    fn cross_ticks_on_plane(&mut self, st: &mut Seg, rising: bool) -> R<()> {
        let a = Self::alpha_norm(&st.torus);
        if rising {
            let mut m = self.interior;
            while m != 0 {
                let b = m.trailing_zeros() as usize;
                if self.k_norm[b] > a {
                    break;
                }
                if self.ticks[b].r >= st.torus.r_int {
                    return Err(EngineError::SwapExceedsLiquidity);
                }
                self.cross_tick(b, st)?;
                m &= m - 1;
            }
        } else {
            let mut m = self.pinned;
            while m != 0 {
                let b = 31 - m.leading_zeros() as usize;
                if self.k_norm[b] < a {
                    break;
                }
                self.cross_tick(b, st)?;
                m ^= 1 << b;
            }
        }
        Ok(())
    }

    /// Partial (in, out) landing exactly on `band`'s plane, or None when the
    /// remaining input cannot reach it.
    fn trade_to_xover(&self, st: &Seg, xi: U256, xj: U256, band: usize) -> R<Option<(U256, U256)>> {
        let t = &st.torus;
        let target_alpha = mul_div(self.k_norm[band], t.r_int, WAD);
        let target_sum_x = mul_div(target_alpha + t.k_bound, t.sqrt_n, WAD);
        let d_pos = target_sum_x >= t.sum_x;
        let d = if d_pos { target_sum_x - t.sum_x } else { t.sum_x - target_sum_x };
        let r_int_sqrt_n = mul_div(t.r_int, t.sqrt_n, WAD);
        let t1 = if target_alpha >= r_int_sqrt_n { target_alpha - r_int_sqrt_n } else { r_int_sqrt_n - target_alpha };
        let cc = mul_div(t.r_int, t.r_int, WAD).saturating_sub(mul_div(t1, t1, WAD));
        let w_target = t.s_bound + sqrt(cc * WAD);
        let target_sq = mul_div(w_target, w_target, WAD) + mul_div(target_sum_x, target_sum_x, u(t.n) * WAD);
        let two_xi_d = mul_div(U256::new(2) * xi, d, WAD).as_i256();
        let signed_d = if d_pos { d.as_i256() } else { -d.as_i256() };
        let b = I256::new(2) * (xi.as_i256() + signed_d - xj.as_i256());
        let c = t.sum_x_sq.as_i256() + (if d_pos { two_xi_d } else { -two_xi_d }) + mul_div(d, d, WAD).as_i256()
            - target_sq.as_i256();
        let Some(p_out) = math::smallest_root_at_least(b, c, if d_pos { U256::ZERO } else { d }) else {
            return Ok(None);
        };
        let p_in = if d_pos { p_out + d } else { p_out - d };
        if p_in >= st.remaining {
            return Ok(None);
        }
        if p_out >= xj {
            return Err(EngineError::CrossingPartialExceedsOutputReserve);
        }
        Ok(Some((p_in, p_out)))
    }

    fn cross_tick(&mut self, band: usize, st: &mut Seg) -> R<()> {
        let n = self.n();
        let t = self.ticks[band];
        let s = torus::compute_s(t.r, t.k, st.torus.n)?;
        let was_interior = self.is_interior(band);
        if was_interior {
            st.torus.r_int -= t.r;
            st.torus.k_bound += t.k;
            st.torus.s_bound += s;
            for a in 0..n {
                self.growth_inside[band][a] += self.fee_growth_global[a] - self.growth_snapshot[band][a];
            }
        } else {
            st.torus.r_int += t.r;
            st.torus.k_bound -= t.k;
            st.torus.s_bound -= s;
            self.growth_snapshot[band][..n].copy_from_slice(&self.fee_growth_global[..n]);
        }
        self.interior ^= 1 << band;
        self.pinned ^= 1 << band;
        if !torus::check_invariant(&st.torus)? {
            return Err(EngineError::InvariantBroken);
        }
        let c = &mut st.crossings;
        if c.len < c.items.len() {
            c.items[c.len] = (band as u32, !was_interior);
            c.len += 1;
        }
        Ok(())
    }

    fn update_reserves(&mut self, i: usize, j: usize, amt_in: U256, amt_out: U256) {
        let (xi, xj) = (self.reserves[i], self.reserves[j]);
        self.torus = apply_partial(&self.torus, xi, xj, amt_in, amt_out);
        self.reserves[i] = xi + amt_in;
        self.reserves[j] = xj - amt_out;
    }

    // ── Liquidity ──────────────────────────────────────────────────────

    /// (deposit, share, k, virtual) for a mint of radius `r` in `band`.
    pub fn deposit_amounts(&self, band: usize, r: U256) -> R<(Amounts, Amounts, U256, U256)> {
        if band >= NUM_BANDS {
            return Err(EngineError::InvalidBand);
        }
        if r == U256::ZERO {
            return Err(EngineError::ZeroRadius);
        }
        let n = self.n();
        let k = mul_div(self.k_norm[band], r, WAD);
        let mut share = ZERO;
        if self.torus.r_int == U256::ZERO {
            if self.torus.k_bound != U256::ZERO {
                return Err(EngineError::MintBlockedByBoundaryTicks);
            }
            share[..n].fill(equal_price_point(r, self.torus.n));
        } else {
            if self.alpha_norm_now() > self.k_norm[band] || self.pinned >> band & 1 == 1 {
                return Err(EngineError::TickOutsideItsBand);
            }
            let bound = self.pinned_part(self.torus.k_bound, self.torus.s_bound, true)?;
            for a in 0..n {
                share[a] = mul_div(self.reserves[a].saturating_sub(bound[a]), r, self.torus.r_int);
            }
        }
        let x_min = math::x_min(r, self.torus.n, k)?;
        let virt = x_min - x_min / HAIRCUT;
        let mut amounts = ZERO;
        for a in 0..n {
            if share[a] < virt {
                return Err(EngineError::TickOutsideItsBand);
            }
            amounts[a] = share[a] - virt;
        }
        Ok((amounts, share, k, virt))
    }

    /// Reserves held by pinned liquidity of plane `k_part`, radius `s_part`.
    fn pinned_part(&self, k_part: U256, s_part: U256, round_up: bool) -> R<Amounts> {
        let mut x = ZERO;
        if k_part == U256::ZERO && s_part == U256::ZERO {
            return Ok(x);
        }
        let t = &self.torus;
        let base = if round_up { mul_div_up(k_part, WAD, t.sqrt_n) } else { mul_div(k_part, WAD, t.sqrt_n) };
        let wn = torus::w_norm(t);
        if s_part != U256::ZERO && wn == U256::ZERO {
            return Err(EngineError::InvalidBoundaryState);
        }
        let mean = t.sum_x / u(t.n);
        for a in 0..self.n() {
            if s_part == U256::ZERO {
                x[a] = base;
                continue;
            }
            let below = self.reserves[a] < mean;
            let dev = if below { mean - self.reserves[a] } else { self.reserves[a] - mean };
            let term = if round_up != below { mul_div_up(s_part, dev, wn) } else { mul_div(s_part, dev, wn) };
            x[a] = if below { base.saturating_sub(term) } else { base + term };
        }
        Ok(x)
    }

    /// Fee growth `band` has earned for `asset` while interior.
    pub fn tick_inside_growth(&self, band: usize, asset: usize) -> U256 {
        let mut g = self.growth_inside[band][asset];
        if self.is_interior(band) {
            g += self.fee_growth_global[asset] - self.growth_snapshot[band][asset];
        }
        g
    }

    /// Bank `pos`'s fees at its current size.
    pub fn settle(&self, pos: &mut Position, band: usize) {
        for a in 0..self.n() {
            let inside = self.tick_inside_growth(band, a);
            if inside != pos.growth_last[a] {
                if pos.r > U256::ZERO {
                    pos.owed[a] += mul_div(pos.r, inside - pos.growth_last[a], WAD);
                }
                pos.growth_last[a] = inside;
            }
        }
    }

    /// Mint radius `r` into `band` for `pos`; returns WAD deposit amounts.
    pub fn mint(&mut self, pos: &mut Position, band: usize, r: U256) -> R<Amounts> {
        let (amounts, share, _, virt) = self.deposit_amounts(band, r)?;
        let n = self.n();
        if self.ticks[band].r == U256::ZERO {
            self.interior |= 1 << band;
            self.growth_snapshot[band][..n].copy_from_slice(&self.fee_growth_global[..n]);
            self.growth_inside[band] = ZERO;
        }
        let t = &mut self.ticks[band];
        t.r += r;
        t.k = mul_div(self.k_norm[band], t.r, WAD);
        self.tick_virtual[band] += virt;
        self.virtual_reserve += virt;
        for a in 0..n {
            let x = self.reserves[a];
            self.torus.sum_x += share[a];
            self.torus.sum_x_sq += mul_div(U256::new(2) * x, share[a], WAD) + mul_div(share[a], share[a], WAD);
            self.reserves[a] = x + share[a];
        }
        self.torus.r_int += r;
        self.radius_total += r;
        if self.radius_total > MAX_RINT {
            return Err(EngineError::RadiusCapExceeded);
        }
        if pos.r != U256::ZERO {
            self.settle(pos, band);
        } else {
            for a in 0..n {
                pos.growth_last[a] = self.tick_inside_growth(band, a);
            }
        }
        pos.r += r;
        if !torus::check_invariant(&self.torus)? {
            return Err(EngineError::InvariantBroken);
        }
        Ok(amounts)
    }

    /// Burn radius `r` of `pos` in `band`; returns WAD payout amounts.
    pub fn burn(&mut self, pos: &mut Position, band: usize, r: U256) -> R<Amounts> {
        if band >= NUM_BANDS {
            return Err(EngineError::InvalidBand);
        }
        if r == U256::ZERO {
            return Err(EngineError::ZeroRadius);
        }
        if pos.r < r {
            return Err(EngineError::NotEnoughLiquidity);
        }
        self.settle(pos, band);
        let n = self.n();
        let tick = self.ticks[band];
        let k_new = mul_div(self.k_norm[band], tick.r - r, WAD);
        let share = if self.is_interior(band) {
            let bound = self.pinned_part(self.torus.k_bound, self.torus.s_bound, true)?;
            let mut share = ZERO;
            for a in 0..n {
                share[a] = mul_div(self.reserves[a].saturating_sub(bound[a]), r, self.torus.r_int);
            }
            self.torus.r_int -= r;
            share
        } else {
            let s_old = torus::compute_s(tick.r, tick.k, self.torus.n)?;
            let s_new = torus::compute_s(tick.r - r, k_new, self.torus.n)?;
            let k_part = tick.k - k_new;
            let s_part = s_old.saturating_sub(s_new);
            let share = self.pinned_part(k_part, s_part, false)?;
            self.torus.k_bound -= k_part;
            self.torus.s_bound -= s_part;
            share
        };
        let tv = self.tick_virtual[band];
        let virt_out = tv - mul_div(tv, tick.r - r, tick.r);
        let mut amounts = ZERO;
        for a in 0..n {
            if share[a] < virt_out {
                return Err(EngineError::InsufficientRealReserves);
            }
            amounts[a] = share[a] - virt_out;
        }
        let (mut removed, mut sq_removed) = (U256::ZERO, U256::ZERO);
        for a in 0..n {
            let x = self.reserves[a];
            removed += share[a];
            sq_removed += mul_div(U256::new(2) * x, share[a], WAD) - mul_div(share[a], share[a], WAD);
            self.reserves[a] = x - share[a];
        }
        self.torus.sum_x -= removed;
        self.torus.sum_x_sq = self.torus.sum_x_sq.saturating_sub(sq_removed);
        self.ticks[band] = Tick { r: tick.r - r, k: k_new };
        if tick.r == r {
            self.interior &= !(1 << band);
            self.pinned &= !(1 << band);
        }
        self.tick_virtual[band] -= virt_out;
        self.virtual_reserve -= virt_out;
        self.radius_total -= r;
        pos.r -= r;
        if (0..n).any(|a| self.reserves[a] < self.virtual_reserve) {
            return Err(EngineError::InsufficientRealReserves);
        }
        if self.torus.r_int > U256::ZERO && !torus::check_invariant(&self.torus)? {
            return Err(EngineError::InvariantBroken);
        }
        Ok(amounts)
    }

    /// Pay out `pos`'s banked fees in whole raw units; returns raw amounts.
    pub fn collect(&mut self, pos: &mut Position, band: usize) -> R<Amounts> {
        if band >= NUM_BANDS {
            return Err(EngineError::InvalidBand);
        }
        self.settle(pos, band);
        let mut raw = ZERO;
        for a in 0..self.n() {
            let due = pos.owed[a];
            if due == U256::ZERO {
                continue;
            }
            // Pay what the bucket holds; carry rounding can leave it a few wei short, and one short asset must not block the rest.
            raw[a] = due.min(self.fees_accrued[a]) / SCALE;
            let paid = raw[a] * SCALE;
            pos.owed[a] -= paid;
            self.fees_accrued[a] -= paid;
        }
        if raw.iter().all(|v| *v == U256::ZERO) {
            return Err(EngineError::NothingOwed);
        }
        Ok(raw)
    }
}

/// Torus sums after paying `amt_in` into reserve xi and `amt_out` out of xj.
fn apply_partial(t: &TorusState, xi: U256, xj: U256, amt_in: U256, amt_out: U256) -> TorusState {
    let two = U256::new(2);
    TorusState {
        sum_x: t.sum_x + amt_in - amt_out,
        sum_x_sq: t.sum_x_sq + mul_div(two * xi, amt_in, WAD) + mul_div(amt_in, amt_in, WAD) + mul_div(amt_out, amt_out, WAD)
            - mul_div(two * xj, amt_out, WAD),
        ..*t
    }
}
