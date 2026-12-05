pub const MAX_UNITS: i128 = 10_000_000_000_000_000;
const FEE_DENOMINATOR: i128 = 10_000;

pub fn factor(band: u32) -> Option<i128> {
    match band {
        0 => Some(5),
        1 => Some(20),
        2 => Some(100),
        _ => None,
    }
}

/// Shifted sphere: sum((center - reserve)^2) is invariant before LP fees.
/// The two affected coordinates determine output. Flooring the square root
/// gives an output no larger than the curve allows.
pub fn output(center: i128, input: i128, reserve_in: i128, reserve_out: i128) -> Option<(i128, i128)> {
    if input <= 0 || input > MAX_UNITS || reserve_in + input > MAX_UNITS {
        return None;
    }
    let fee = (input + FEE_DENOMINATOR - 1) / FEE_DENOMINATOR;
    let x = center - reserve_in;
    let y = center - reserve_out;
    let next_x = x - (input - fee);
    if x <= input || y <= 0 || reserve_out <= 0 {
        return None;
    }
    let radicand = (y * y + x * x - next_x * next_x) as u128;
    let amount = radicand.isqrt() as i128 - y;
    if amount <= 0 || amount >= reserve_out {
        return None;
    }
    Some((amount, fee))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concentrated_band_has_more_depth_at_peg() {
        let reserve = 1_000_000_000;
        let input = 100_000_000;
        let wide = output(5 * reserve, input, reserve, reserve).unwrap();
        let tight = output(100 * reserve, input, reserve, reserve).unwrap();
        assert_eq!(wide.1, 10_000);
        assert!(tight.0 > wide.0);
        assert!(tight.0 < input - tight.1);
    }

    #[test]
    fn rounds_down_and_rejects_drain_or_zero() {
        assert_eq!(output(10_000, 0, 100, 100), None);
        assert_eq!(output(10_000, 1, 100, 100), None);
        assert_eq!(output(10_000, 500, 100, 100), None);
        let (out, fee) = output(10_000_000, 100_000, 1_000_000, 1_000_000).unwrap();
        let x = 9_000_000i128;
        let before = 2 * x * x;
        let after = (x - (100_000 - fee)).pow(2) + (x + out).pow(2);
        assert!(after <= before);
        assert!((x - (100_000 - fee)).pow(2) + (x + out + 1).pow(2) > before);
    }
}
