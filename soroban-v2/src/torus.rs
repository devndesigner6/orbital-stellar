//! Torus invariant and the bounded exact-input swap solver: a port of the
//! reference `TorusMath` (paper 4.11 to 4.13). Exact-output solving is out of
//! scope for V2, so `solveSwapInputBounded` is not ported.

use crate::full_math::{mul_div, mul_div_up, sqrt, U256, WAD};
use crate::math::{u, MathError};

#[derive(Copy, Clone, Debug, Default, Eq, PartialEq)]
pub struct TorusState {
    pub r_int: U256,
    pub k_bound: U256,
    pub s_bound: U256,
    pub sum_x: U256,
    pub sum_x_sq: U256,
    pub n: u32,
    pub sqrt_n: U256,
}

const MAX_SOLVER_ITERATIONS: u32 = 128;
const DUST_DIVISOR: U256 = U256::new(1_000_000_000);

/// s = sqrt(r^2 - (k - r*sqrt(n))^2).
pub fn compute_s(r: U256, k: U256, n: u32) -> Result<U256, MathError> {
    let r_sqrt_n = mul_div(r, crate::math::sqrt_n(n), WAD);
    let diff = if k >= r_sqrt_n { k - r_sqrt_n } else { r_sqrt_n - k };
    let (r_sq, diff_sq) = (mul_div(r, r, WAD), mul_div(diff, diff, WAD));
    if r_sq < diff_sq {
        return Err(MathError::BoundaryRadiusUndefined);
    }
    Ok(sqrt((r_sq - diff_sq) * WAD))
}

/// ||w||: norm of the reserves orthogonal to (1,..,1), saturating at 0.
pub fn w_norm(s: &TorusState) -> U256 {
    let mean_sq = mul_div(s.sum_x, s.sum_x, u(s.n) * WAD);
    sqrt(s.sum_x_sq.saturating_sub(mean_sq) * WAD)
}

/// (t1 negative, |alphaInt - rInt*sqrt(n)|, ||w||).
fn terms(s: &TorusState) -> Result<(bool, U256, U256), MathError> {
    let alpha_tot = mul_div(s.sum_x, WAD, s.sqrt_n);
    if alpha_tot < s.k_bound {
        return Err(MathError::AlphaBelowKBound);
    }
    let alpha_int = alpha_tot - s.k_bound;
    let r_int_sqrt_n = mul_div(s.r_int, s.sqrt_n, WAD);
    let neg = alpha_int < r_int_sqrt_n;
    let t1 = if neg { r_int_sqrt_n - alpha_int } else { alpha_int - r_int_sqrt_n };
    Ok((neg, t1, w_norm(s)))
}

fn lhs_from(s: &TorusState, t1: U256, wn: U256) -> U256 {
    let t2 = if wn >= s.s_bound { wn - s.s_bound } else { s.s_bound - wn };
    mul_div(t1, t1, WAD) + mul_div(t2, t2, WAD)
}

/// LHS within 1 ppm of rInt^2 (relative, WAD-scaled drift < 1e12).
pub fn check_invariant(s: &TorusState) -> Result<bool, MathError> {
    let (_, t1, wn) = terms(s)?;
    let lhs = lhs_from(s, t1, wn);
    let rhs = mul_div(s.r_int, s.r_int, WAD);
    if rhs == U256::ZERO {
        return Ok(lhs == U256::ZERO);
    }
    let drift = if lhs > rhs { lhs - rhs } else { rhs - lhs };
    Ok(mul_div(drift, WAD, rhs) < U256::new(1_000_000_000_000))
}

/// F_k as (ok, negative, magnitude).
fn gradient(s: &TorusState, t1_neg: bool, t1: U256, wn: U256, xk: U256) -> (bool, bool, U256) {
    let g1 = mul_div(t1, WAD, s.sqrt_n);
    let mean = s.sum_x / u(s.n);
    let w_neg = xk < mean;
    let w_abs = if w_neg { mean - xk } else { xk - mean };
    let (g2_neg, g2) = if s.s_bound == U256::ZERO {
        (w_neg, w_abs)
    } else {
        if wn == U256::ZERO {
            return (false, false, U256::ZERO);
        }
        let base_neg = wn < s.s_bound;
        let base = if base_neg { s.s_bound - wn } else { wn - s.s_bound };
        (base_neg != w_neg, mul_div(base, w_abs, wn))
    };
    if t1_neg == g2_neg {
        return (true, t1_neg, g1 + g2);
    }
    if g1 >= g2 { (true, t1_neg, g1 - g2) } else { (true, g2_neg, g2 - g1) }
}

/// Whether the pool still prices asset k above zero.
pub fn priced_positive(s: &TorusState, xk: U256) -> Result<bool, MathError> {
    let (t1_neg, t1, wn) = terms(s)?;
    let (ok, neg, mag) = gradient(s, t1_neg, t1, wn, xk);
    Ok(ok && neg && mag != U256::ZERO)
}

pub fn apply_input(s: &TorusState, xi_old: U256, amount: U256) -> TorusState {
    TorusState {
        sum_x: s.sum_x + amount,
        sum_x_sq: s.sum_x_sq + mul_div(U256::new(2) * xi_old, amount, WAD) + mul_div(amount, amount, WAD),
        ..*s
    }
}

pub fn apply_output(s: &TorusState, xj_old: U256, amount: U256) -> Result<TorusState, MathError> {
    if xj_old < amount {
        return Err(MathError::OutputExceedsReserve);
    }
    let plus = s.sum_x_sq + mul_div(amount, amount, WAD);
    let minus = mul_div(U256::new(2) * xj_old, amount, WAD);
    Ok(TorusState { sum_x: s.sum_x - amount, sum_x_sq: plus.saturating_sub(minus), ..*s })
}

pub fn apply_trade(s: &TorusState, xi: U256, xj: U256, amt_in: U256, amt_out: U256) -> Result<TorusState, MathError> {
    Ok(apply_input(&apply_output(s, xj, amt_out)?, xi, amt_in))
}

/// Residual F and its gradient with `amt` paid out of asset j.
fn residual_out(base: &TorusState, xj_old: U256, amt: U256, rhs: U256) -> Result<(bool, U256, bool, bool, U256), MathError> {
    let t = apply_output(base, xj_old, amt)?;
    let (t1_neg, t1, wn) = terms(&t)?;
    let lhs = lhs_from(&t, t1, wn);
    let (f_neg, f) = if lhs >= rhs { (false, lhs - rhs) } else { (true, rhs - lhs) };
    let (g_ok, g_neg, g) = gradient(&t, t1_neg, t1, wn, xj_old - amt);
    Ok((f_neg, f, g_ok, g_neg, g))
}

/// Output restoring the invariant for `amount_in` of asset i within the
/// current tick configuration; `None` when no output in the domain does.
pub fn solve_swap_bounded(s: &TorusState, i: u32, j: u32, amount_in: U256, xi: U256, xj: U256) -> Result<Option<U256>, MathError> {
    if i == j || i >= s.n || j >= s.n {
        return Err(MathError::InvalidSwapAssets);
    }
    if amount_in == U256::ZERO {
        return Err(MathError::ZeroAmountIn);
    }
    if xj == U256::ZERO {
        return Err(MathError::EmptyOutputReserve);
    }
    let st = apply_input(s, xi, amount_in);
    let rhs = mul_div(st.r_int, st.r_int, WAD);
    let mut hi = xj - U256::ONE;
    let min_sum_x = mul_div_up(st.k_bound, st.sqrt_n, WAD);
    if st.sum_x <= min_sum_x {
        return Ok(None);
    }
    hi = hi.min(st.sum_x - min_sum_x);

    let (lo_neg, ..) = residual_out(&st, xj, U256::ZERO, rhs)?;
    if !lo_neg {
        // The input alone reaches the surface: dust is absorbed, anything else must cross a tick.
        return Ok((amount_in <= st.r_int / DUST_DIVISOR).then_some(U256::ZERO));
    }
    let (hi_neg, hi_f, ..) = residual_out(&st, xj, hi, rhs)?;
    if hi_f == U256::ZERO {
        return Ok(Some(hi));
    }
    if hi_neg {
        return Ok(None);
    }
    let mut guess = mul_div(amount_in, U256::new(999), U256::new(1000));
    if guess == U256::ZERO || guess >= hi {
        guess = hi / U256::new(2);
    }
    root_of(&st, xj, U256::ZERO, hi, guess, rhs).map(Some)
}

/// Safeguarded Newton (rtsafe) on the output leg; returns the bracket end
/// where F <= 0, so the pool never pays more than the invariant allows.
fn root_of(base: &TorusState, xj: U256, mut lo: U256, mut hi: U256, mut x: U256, rhs: U256) -> Result<U256, MathError> {
    let mut dx = hi - lo;
    let mut dx_old = dx;
    for _ in 0..MAX_SOLVER_ITERATIONS {
        let (f_neg, f, g_ok, g_neg, g) = residual_out(base, xj, x, rhs)?;
        if f == U256::ZERO {
            return Ok(x);
        }
        let lo_side = f_neg;
        if lo_side { lo = x } else { hi = x }
        if hi - lo <= U256::ONE {
            break;
        }
        let mut next = U256::ZERO;
        let mut step = U256::ZERO;
        let mut use_newton = g_ok && g != U256::ZERO;
        if use_newton {
            step = mul_div(f, WAD, U256::new(2) * g);
            if step == U256::ZERO {
                next = if lo_side { x + U256::ONE } else { x - U256::ONE };
                step = U256::ONE;
            } else if lo_side == g_neg {
                next = if step < hi - x { x + step } else { hi };
            } else {
                next = if step < x - lo { x - step } else { lo };
            }
            use_newton = next > lo && next < hi && step <= dx_old / U256::new(2);
        }
        dx_old = dx;
        if use_newton {
            x = next;
            dx = step;
        } else {
            dx = (hi - lo) / U256::new(2);
            x = lo + dx;
        }
    }
    Ok(lo)
}
