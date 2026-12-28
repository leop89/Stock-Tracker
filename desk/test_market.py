"""Checks market.py, then checks the checks: each sabotaged market must be caught.

usage: python test_market.py     (exit code 1 if anything is wrong)
"""
import sys

import numpy as np

import market

SEEDS = range(100)
EDGE = 0.15


def moves(close):
    return close[1:] / close[:-1] - 1


def carryover(maker, edge):
    """How much of one day's move shows up the next day, averaged over 100 markets."""
    return np.mean([np.corrcoef(m[:-1], m[1:])[0, 1] for m in (moves(maker(s, edge=edge)) for s in SEEDS)])


def refuses(maker, **bad):
    try:
        maker(1, **bad)
    except ValueError:
        return True
    return False


def examine(maker):
    """[(what should be true, measured, passed)]"""
    noise, planted = carryover(maker, 0.0), carryover(maker, EDGE)
    pooled = np.concatenate([moves(maker(s)) for s in SEEDS])
    drift, size = pooled.mean(), pooled.std()
    return [
        ("noise has no pattern", f"carryover {noise:+.4f}, want 0 +/- 0.01", abs(noise) < 0.01),
        ("a planted edge is really there", f"carryover {planted:+.4f}, want 0.15 +/- 0.01", abs(planted - EDGE) < 0.01),
        ("noise doesn't drift up or down", f"{drift:+.5%} a day, want 0 +/- 0.01%", abs(drift) < 1e-4),
        ("daily moves are the right size", f"{size:.3%}, want 1.2% +/- 0.05%", abs(size - 0.012) < 5e-4),
        ("same seed, same prices", "", np.array_equal(maker(7), maker(7))),
        ("different seed, different prices", "", not np.array_equal(maker(7), maker(8))),
        ("bad settings are refused", "edge 1, edge NaN, 1 day", refuses(maker, edge=1.0) and refuses(maker, edge=float("nan")) and refuses(maker, days=1)),
    ]


# Broken on purpose. Each names the check that has to catch it.
SABOTAGE = {
    "noise that secretly has an edge": ("noise has no pattern", lambda seed, days=2520, edge=0.0: market.prices(seed, days, edge or 0.05)),
    "edge setting that does nothing": ("a planted edge is really there", lambda seed, days=2520, edge=0.0: market.prices(seed, days, 0.0 * edge)),
    "prices that quietly rise 10% a year": ("noise doesn't drift up or down", lambda seed, days=2520, edge=0.0: market.prices(seed, days, edge) * 1.0004 ** np.arange(days)),
    "moves twice as big": ("daily moves are the right size", lambda seed, days=2520, edge=0.0: 100 * np.cumprod(1 + 2 * np.diff(market.prices(seed, days + 1, edge)) / market.prices(seed, days + 1, edge)[:-1])),
    "seed ignored, never repeatable": ("same seed, same prices", lambda seed, days=2520, edge=0.0: market.prices(None, days, edge)),
    "every seed the same market": ("different seed, different prices", lambda seed, days=2520, edge=0.0: market.prices(1, days, edge)),
    "accepts any setting": ("bad settings are refused", lambda seed, days=2520, edge=0.0: market.prices(seed, max(days, 2), edge if abs(edge) < 1 else 0.0)),
}


def main():
    ok = True
    print("market.py")
    for name, measured, passed in examine(market.prices):
        ok &= bool(passed)
        print(f"  {'PASS' if passed else 'FAIL'}  {name}" + (f"  ({measured})" if measured else ""))
    print("\nBroken on purpose (each must be caught)")
    for name, (expected, maker) in SABOTAGE.items():
        failed = [check for check, _, passed in examine(maker) if not passed]
        caught = expected in failed
        ok &= caught
        print(f"  {'CAUGHT' if caught else 'MISSED'}  {name}  -> failed: {', '.join(failed) or 'nothing'}")
    print("\nALL GOOD" if ok else "\nSOMETHING IS WRONG")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
