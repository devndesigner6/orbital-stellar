//! 256-bit fixed-point helpers, ported from the reference `FullMath` and
//! `SphereMath.sqrt`. Every engine value is WAD (1e18) scaled.

pub use ethnum::{I256, U256};

pub const WAD: U256 = U256::new(1_000_000_000_000_000_000);

/// floor(a * b / d) with a 512-bit intermediate. Panics where FullMath
/// reverts: d == 0 or a result past 256 bits.
pub fn mul_div(a: U256, b: U256, d: U256) -> U256 {
    assert!(d != U256::ZERO, "mul_div: zero denominator");
    let (hi, lo) = widening_mul(a, b);
    if hi == U256::ZERO {
        return lo / d;
    }
    assert!(hi < d, "mul_div: overflow");
    // shortcut: bitwise long division, only reached when a*b exceeds 2^256,
    // which MAX_RINT keeps off the swap path; switch to Knuth D if it shows up in profiles.
    let (mut rem, mut q) = (hi, U256::ZERO);
    for i in (0..256).rev() {
        let carry = rem >> 255u32;
        rem = (rem << 1u32) | ((lo >> i as u32) & U256::ONE);
        q <<= 1u32;
        if carry != U256::ZERO || rem >= d {
            rem = rem.wrapping_sub(d);
            q |= U256::ONE;
        }
    }
    q
}

/// ceil(a * b / d), as FullMath.mulDivRoundingUp.
pub fn mul_div_up(a: U256, b: U256, d: U256) -> U256 {
    let q = mul_div(a, b, d);
    let (hi, lo) = widening_mul(a, b);
    let (qhi, qlo) = widening_mul(q, d);
    if (qhi, qlo) != (hi, lo) {
        q.checked_add(U256::ONE).expect("mul_div_up: overflow")
    } else {
        q
    }
}

/// floor(sqrt(x)): power-of-two seed, seven Newton steps, floor correction,
/// exactly as `SphereMath.sqrt`.
pub fn sqrt(x: U256) -> U256 {
    if x == U256::ZERO {
        return U256::ZERO;
    }
    let bits = 256 - x.leading_zeros();
    let mut z = U256::ONE << ((bits + 1) / 2);
    for _ in 0..7 {
        z = (z + x / z) >> 1u32;
    }
    let down = x / z;
    if down < z { down } else { z }
}

fn widening_mul(a: U256, b: U256) -> (U256, U256) {
    let mask = U256::from(u128::MAX);
    let (a1, a0) = (a >> 128u32, a & mask);
    let (b1, b0) = (b >> 128u32, b & mask);
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let mid = (p00 >> 128u32) + (p01 & mask) + (p10 & mask);
    let lo = (p00 & mask) | (mid << 128u32);
    let hi = p11 + (p01 >> 128u32) + (p10 >> 128u32) + (mid >> 128u32);
    (hi, lo)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_small_and_phantom_overflow() {
        let two128 = U256::ONE << 128u32;
        assert_eq!(mul_div(two128, two128, two128), two128);
        assert_eq!(mul_div(U256::MAX, U256::MAX, U256::MAX), U256::MAX);
        assert_eq!(mul_div(U256::new(7), U256::new(3), U256::new(2)), U256::new(10));
        assert_eq!(mul_div_up(U256::new(7), U256::new(3), U256::new(2)), U256::new(11));
        assert_eq!(sqrt(U256::new(15)), U256::new(3));
        assert_eq!(sqrt(U256::new(16)), U256::new(4));
        assert_eq!(sqrt(U256::MAX), U256::from(u128::MAX));
    }
}
