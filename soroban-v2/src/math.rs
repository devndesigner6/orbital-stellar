//! Sphere, tick, band and quadratic geometry: a port of the reference
//! `SphereMath`, `TickLib`, `BandLib` and `QuadraticSolver` (WAD, U256).
//! Reverts become `MathError`; every clamp the Solidity documents is kept.

use crate::full_math::{mul_div, sqrt, I256, U256, WAD};

#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum MathError {
    PriceOutOfRange,
    KAboveValidRange,
    NegativeDiscriminant,
    BoundaryRadiusUndefined,
    AlphaBelowKBound,
    DegenerateGradient,
    InvalidSwapAssets,
    ZeroAmountIn,
    EmptyOutputReserve,
    OutputExceedsReserve,
    BandsNotOrdered,
}

pub const NUM_BANDS: usize = 31;

/// Depeg thresholds in bps of the peg, tightest first; 0 is full range.
pub const DEPEG_BPS: [u16; NUM_BANDS] = [
    9999, 9998, 9995, 9990, 9985, 9980, 9975, 9970, 9960, 9950, 9940, 9925, 9900, 9875, 9850, 9800,
    9750, 9700, 9600, 9500, 9400, 9200, 9000, 8800, 8500, 8000, 7500, 7000, 6000, 5000, 0,
];

pub fn u(n: u32) -> U256 {
    U256::from(n)
}

/// sqrt(n) in WAD.
pub fn sqrt_n(n: u32) -> U256 {
    sqrt(u(n) * WAD * WAD)
}

/// q = r(1 - 1/sqrt(n)).
pub fn equal_price_point(r: U256, n: u32) -> U256 {
    r - mul_div(r, WAD, sqrt_n(n))
}

pub fn k_min(r: U256, n: u32) -> U256 {
    mul_div(r, sqrt_n(n) - WAD, WAD)
}

pub fn k_max(r: U256, n: u32) -> U256 {
    mul_div(r, u(n - 1) * WAD, sqrt_n(n))
}

/// k = r*sqrt(n) - r*(p + n - 1) / sqrt(n*(p^2 + n - 1)), clamped to [kMin, kMax].
pub fn k_from_depeg_price(r: U256, n: u32, p: U256) -> Result<U256, MathError> {
    if p >= WAD {
        return Ok(k_min(r, n));
    }
    if p == U256::ZERO {
        return Ok(k_max(r, n));
    }
    let sn = sqrt_n(n);
    let p_sq = mul_div(p, p, WAD);
    let sqrt_denom = sqrt(u(n) * (p_sq + u(n - 1) * WAD) * WAD);
    let lhs = sn * sqrt_denom;
    let rhs = (p + u(n - 1) * WAD) * WAD;
    if lhs < rhs {
        return Err(MathError::PriceOutOfRange);
    }
    let k = mul_div(r, lhs - rhs, WAD * sqrt_denom);
    Ok(k.max(k_min(r, n)).min(k_max(r, n)))
}

/// (xMin, xMax) of a coordinate at plane k (paper 4.7).
pub fn reserve_bounds(r: U256, n: u32, k: U256) -> Result<(U256, U256), MathError> {
    let k_sqrt_n = mul_div(k, sqrt_n(n), WAD);
    let n_minus_1_r = u(n - 1) * r;
    if n_minus_1_r < k_sqrt_n {
        return Err(MathError::KAboveValidRange);
    }
    let a = n_minus_1_r - k_sqrt_n;
    let k_sq_n = u(n) * mul_div(k, k, WAD);
    let mut n_a_sq = u(n) * mul_div(a, a, WAD);
    if k_sq_n < n_a_sq {
        if n_a_sq - k_sq_n > k_sq_n / U256::new(1_000_000_000_000) {
            return Err(MathError::NegativeDiscriminant);
        }
        n_a_sq = k_sq_n;
    }
    let sqrt_disc = sqrt((k_sq_n - n_a_sq) * WAD);
    let lo = if a == U256::ZERO { U256::ZERO } else { mul_div(a, a, k_sqrt_n + sqrt_disc + U256::ONE) };
    let hi = ((k_sqrt_n + sqrt_disc) / u(n)).min(r);
    Ok((lo, hi))
}

pub fn x_min(r: U256, n: u32, k: U256) -> Result<U256, MathError> {
    Ok(reserve_bounds(r, n, k)?.0)
}

/// Each band's kNorm = k/r at r = WAD, ascending with the band index.
pub fn band_k_norm(n: u32) -> Result<[U256; NUM_BANDS], MathError> {
    let mut out = [U256::ZERO; NUM_BANDS];
    for b in 0..NUM_BANDS {
        out[b] = k_from_depeg_price(WAD, n, U256::from(DEPEG_BPS[b]) * U256::new(100_000_000_000_000))?;
        if b > 0 && out[b] <= out[b - 1] {
            return Err(MathError::BandsNotOrdered);
        }
    }
    Ok(out)
}

/// Smallest root >= lo of 2p^2 + b*p + c*WAD = 0 (paper 4.13).
pub fn smallest_root_at_least(b: I256, c: I256, lo: U256) -> Option<U256> {
    let wad = I256::from(1_000_000_000_000_000_000i128);
    let disc = b * b - I256::new(8) * c * wad;
    let ok = |root: I256| (root >= 0 && root.as_u256() >= lo).then(|| root.as_u256());
    if disc < 0 {
        return ok(-b / 4);
    }
    let sq = sqrt(disc.as_u256()).as_i256();
    ok((-b - sq) / 4).or_else(|| ok((-b + sq) / 4))
}
