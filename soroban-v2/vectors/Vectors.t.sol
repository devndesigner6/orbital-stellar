// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {FullMath} from "ref/FullMath.sol";
import {SphereMath} from "ref/SphereMath.sol";
import {TickLib} from "ref/TickLib.sol";
import {TorusMath} from "ref/TorusMath.sol";
import {QuadraticSolver} from "ref/QuadraticSolver.sol";
import {BandLib} from "ref/BandLib.sol";

/// Runs the reference Orbital libraries and writes `math.txt`: one line per
/// call, `name args... = result` (or `= ERR` where the library reverts).
contract Vectors is Test {
    uint256 constant WAD = 1e18;
    string constant PATH = "math.txt";

    function _line(string memory name, uint256[] memory a, bool ok, uint256 r) internal {
        string memory s = name;
        for (uint256 i; i < a.length; ++i) s = string.concat(s, " ", vm.toString(a[i]));
        vm.writeLine(PATH, string.concat(s, ok ? string.concat(" = ", vm.toString(r)) : " = ERR"));
    }

    function _a(uint256 x) internal pure returns (uint256[] memory a) { a = new uint256[](1); a[0] = x; }
    function _a(uint256 x, uint256 y) internal pure returns (uint256[] memory a) { a = new uint256[](2); a[0] = x; a[1] = y; }
    function _a(uint256 x, uint256 y, uint256 z) internal pure returns (uint256[] memory a) { a = new uint256[](3); a[0] = x; a[1] = y; a[2] = z; }

    // External wrappers so reverts can be caught.
    function mulDiv(uint256 a, uint256 b, uint256 d) external pure returns (uint256) { return FullMath.mulDiv(a, b, d); }
    function mulDivUp(uint256 a, uint256 b, uint256 d) external pure returns (uint256) { return FullMath.mulDivRoundingUp(a, b, d); }
    function kDepeg(uint256 r, uint256 n, uint256 p) external pure returns (uint256) { return TickLib.kFromDepegPrice(r, n, p); }
    function xMin(uint256 r, uint256 n, uint256 k) external pure returns (uint256) { return TickLib.xMin(r, n, k); }
    function xMax(uint256 r, uint256 n, uint256 k) external pure returns (uint256) { return TickLib.xMax(r, n, k); }
    function computeS(uint256 r, uint256 k, uint256 n) external pure returns (uint256) { return TorusMath.computeS(r, k, n); }
    function root(int256 b, int256 c, uint256 lo) external pure returns (uint256 p, bool found) { return QuadraticSolver.smallestRootAtLeast(b, c, lo); }
    function solve(TorusMath.TorusState memory s, uint256 i, uint256 j, uint256 amt, uint256[] memory res)
        external pure returns (uint256 o, bool found) { return TorusMath.solveSwapBounded(s, i, j, amt, res); }

    function _md(string memory name, uint256 a, uint256 b, uint256 d) internal {
        bool up = bytes(name).length > 7;
        try (up ? this.mulDivUp : this.mulDiv)(a, b, d) returns (uint256 r) { _line(name, _a(a, b, d), true, r); }
        catch { _line(name, _a(a, b, d), false, 0); }
    }

    function test_vectors() public {
        vm.writeFile(PATH, "");
        uint256[8] memory e = [uint256(0), 1, WAD, 1 << 128, (1 << 128) + 12345, 1e34, type(uint256).max / 3, type(uint256).max];
        for (uint256 i; i < 8; ++i) for (uint256 j; j < 8; ++j) for (uint256 k = 1; k < 8; ++k) {
            _md("mul_div", e[i], e[j], e[k]);
            _md("mul_div_up", e[i], e[j], e[k]);
        }
        for (uint256 i; i < 8; ++i) _line("sqrt", _a(e[i]), true, SphereMath.sqrt(e[i]));
        for (uint256 x = 0; x < 300; ++x) _line("sqrt", _a(x * x * 7919 + x), true, SphereMath.sqrt(x * x * 7919 + x));

        uint256[4] memory ns = [uint256(2), 3, 4, 8];
        uint256[3] memory rs = [WAD, 123456789e18, 1e30];
        for (uint256 a; a < 4; ++a) for (uint256 b; b < 3; ++b) {
            uint256 n = ns[a]; uint256 r = rs[b];
            _line("equal_price_point", _a(r, n), true, SphereMath.equalPricePoint(r, n));
            _line("k_min", _a(r, n), true, TickLib.kMin(r, n));
            _line("k_max", _a(r, n), true, TickLib.kMax(r, n));
            for (uint256 band; band < 31; ++band) {
                uint256 p = BandLib.depegPriceWad(band);
                uint256 k;
                try this.kDepeg(r, n, p) returns (uint256 v) { k = v; _line("k_depeg", _a(r, n, p), true, v); }
                catch { _line("k_depeg", _a(r, n, p), false, 0); continue; }
                try this.xMin(r, n, k) returns (uint256 v) { _line("x_min", _a(r, n, k), true, v); } catch { _line("x_min", _a(r, n, k), false, 0); }
                try this.xMax(r, n, k) returns (uint256 v) { _line("x_max", _a(r, n, k), true, v); } catch { _line("x_max", _a(r, n, k), false, 0); }
                try this.computeS(r, k, n) returns (uint256 v) { _line("compute_s", _a(r, k, n), true, v); } catch { _line("compute_s", _a(r, k, n), false, 0); }
            }
        }

        // Quadratic: roots built from known pairs, plus negative-discriminant grazes.
        for (uint256 x = 1; x < 15; ++x) {
            int256 b = -int256(x * 3e17) + int256(x % 3) * 1e17;
            int256 c = int256(x * x) * 1e16 - 5e17;
            for (uint256 lo; lo < 3; ++lo) {
                (uint256 p, bool f) = this.root(b, c, lo * 1e17);
                string memory s = string.concat("root ", vm.toString(b), " ", vm.toString(c), " ", vm.toString(lo * 1e17));
                vm.writeLine(PATH, string.concat(s, f ? string.concat(" = ", vm.toString(p)) : " = NONE"));
            }
        }

        // Torus solver on boundary-free spheres, balanced and after a trade.
        for (uint256 a; a < 3; ++a) {
            uint256 n = [uint256(2), 3, 5][a];
            uint256 r = 1000e18 * (a + 1);
            uint256 q = SphereMath.equalPricePoint(r, n);
            uint256[] memory res = new uint256[](n);
            TorusMath.TorusState memory s;
            s.rInt = r; s.n = n; s.sqrtN = SphereMath.sqrt(n * WAD * WAD);
            for (uint256 i; i < n; ++i) { res[i] = q; s.sumX += q; s.sumXSq += FullMath.mulDiv(q, q, WAD); }
            for (uint256 t; t < 10; ++t) {
                uint256 amt = (t + 1) ** 3 * 1e17;
                TorusMath.TorusState memory c = s;
                (uint256 o, bool f) = this.solve(c, 0, 1, amt, res);
                string memory line = string.concat("solve ", vm.toString(s.rInt), " ", vm.toString(s.kBound), " ", vm.toString(s.sBound), " ",
                    vm.toString(s.sumX), " ", vm.toString(s.sumXSq), " ", vm.toString(n));
                line = string.concat(line, " ", vm.toString(res[0]), " ", vm.toString(res[1]), " ", vm.toString(amt));
                vm.writeLine(PATH, string.concat(line, f ? string.concat(" = ", vm.toString(o)) : " = NONE"));
                if (f && t % 3 == 2) {
                    // Walk the state along the curve so later rows start off-balance.
                    s.sumXSq = s.sumXSq + FullMath.mulDiv(2 * res[0], amt, WAD) + FullMath.mulDiv(amt, amt, WAD)
                        + FullMath.mulDiv(o, o, WAD) - FullMath.mulDiv(2 * res[1], o, WAD);
                    s.sumX = s.sumX + amt - o;
                    res[0] += amt; res[1] -= o;
                }
            }
        }
    }
}
