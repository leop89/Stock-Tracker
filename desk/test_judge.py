"""usage: python test_judge.py

A judge that always says yes is broken, and so is one that always says no. So it is tested both ways:
on noise, and on markets with a real edge planted in them.
"""
import sys
from types import SimpleNamespace as Judge

import numpy as np

import judge
from market import prices
from prove import prove
from zoo import returns

SHORTLIST = [f"momentum_{n}_{side}" for n in range(1, 11) for side in (1, -1)]
CUT = 1764  # the first 70% of ten years
MARKETS = 200
GAINS = {edge: [[returns(prices(s, edge=edge), n)[:CUT] for n in SHORTLIST] for s in range(MARKETS)] for edge in (0.0, 0.15)}


def passes(j, edge):
    """How often the best of 20 ideas is called real."""
    bar = j.luck_bar(len(SHORTLIST), CUT)
    return np.mean([j.confidence(max(m, key=j.sharpe), bar) > judge.PASS for m in GAINS[edge]])


def examine(j):
    rng = np.random.default_rng(0)
    # What luck really does: the best of 200 worthless ideas, 4,000 times over.
    lucky = rng.normal(size=(4000, 200)).max(axis=1).mean() / np.sqrt(CUT)
    formula = j.luck_bar(200, CUT)
    at_bar = rng.normal(0, 0.01, CUT)
    at_bar += 0.05 * at_bar.std() - at_bar.mean()  # daily Sharpe of exactly 0.05
    noise, real = passes(j, 0.0), passes(j, 0.15)
    flat = [np.zeros(CUT), np.full(CUT, 0.01), np.full(CUT, np.nan)]
    return [
        ("the luck bar matches simulated luck", f"{formula:.4f} vs {lucky:.4f}", abs(formula / lucky - 1) < 0.03),
        ("more tries, higher bar", "", j.luck_bar(10, CUT) < j.luck_bar(100, CUT) < j.luck_bar(2000, CUT)),
        ("sitting exactly on the bar is a coin flip", f"{j.confidence(at_bar, 0.05):.0%}", abs(j.confidence(at_bar, 0.05) - 0.5) < 0.01),
        ("noise is almost never called real", f"{noise:.1%} of {MARKETS} markets, want 5% or less", noise <= 0.05),
        ("a planted edge is usually found", f"{real:.1%} of {MARKETS} markets, want 70% or more", real >= 0.70),
        ("no trades, or broken numbers, never pass", "", all(j.confidence(x, 0.0) == 0 for x in flat)),
    ]


def broken(**parts):
    return Judge(**{"sharpe": judge.sharpe, "luck_bar": judge.luck_bar, "confidence": judge.confidence, **parts})


SABOTAGE = {
    "always says yes": ("noise is almost never called real", broken(confidence=lambda x, bar: 1.0)),
    "always says no": ("a planted edge is usually found", broken(confidence=lambda x, bar: 0.0)),
    "forgets how many ideas were tried": ("noise is almost never called real", broken(luck_bar=lambda tries, days: 0.0)),
    "bar twice too high": ("a planted edge is usually found", broken(luck_bar=lambda tries, days: 2 * judge.luck_bar(tries, days))),
    "bar 10% too low": ("the luck bar matches simulated luck", broken(luck_bar=lambda tries, days: 0.9 * judge.luck_bar(tries, days))),
    "passes an idea that never trades": ("no trades, or broken numbers, never pass", broken(confidence=lambda x, bar: judge.confidence(x, bar) if np.nanstd(x) > 1e-12 else 1.0)),
}

if __name__ == "__main__":
    sys.exit(prove("judge.py", examine, judge, SABOTAGE))
