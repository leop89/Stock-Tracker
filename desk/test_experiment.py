"""usage: python test_experiment.py   (takes about a minute: 2,000 ideas on dozens of markets)"""
import sys
from types import SimpleNamespace

import numpy as np

import experiment as ex
from judge import confidence, luck_bar, sharpe
from market import prices
from prove import prove
from zoo import MENU, returns

WIDE = list(MENU)[::8]  # 250 ideas, so the broken versions finish quickly too
MARKETS = 60


def examine(run):
    noise = [run(s, 0.0, WIDE) for s in range(MARKETS)]
    edge = [run(s, 0.15, ex.SHORTLIST) for s in range(MARKETS)]
    money, sealed = np.median([r["money"] for r in noise]), np.mean([r["sealed"] for r in noise])
    fooled, found = np.mean([r["confidence"] > 0.95 for r in noise]), np.mean([r["confidence"] > 0.95 for r in edge])
    return [
        ("the winner on pure noise looks great", f"$10,000 becomes ${money:,.0f}", money > 14_000),
        ("and is worthless on years it never saw", f"Sharpe {sealed:+.2f}, want 0 +/- 0.25", abs(sealed) < 0.25),
        ("the judge isn't fooled by it", f"fooled {fooled:.0%}, want 5% or less", fooled <= 0.05),
        ("a planted edge is found", f"{found:.0%}, want 70% or more", found >= 0.70),
        ("every idea tried is counted", noise[0]["tries"], noise[0]["tries"] == len(WIDE)),
        ("same market, same answer", "", run(1, 0.0, WIDE) == noise[1]),
    ]


def cheat(choose_on=ex.BUILD, count=None, pick=max):
    """The same search with one thing wrong."""
    def run(seed, edge, names):
        close = prices(seed, edge=edge)
        cut, peek = int(len(close) * ex.BUILD), int(len(close) * choose_on)
        gains = {n: returns(close, n) for n in names}
        best = pick(gains, key=lambda n: sharpe(gains[n][:peek]))
        x, tries = gains[best], count or len(names)
        return {"tries": tries, "best": best, "build": sharpe(x[:cut]), "sealed": sharpe(x[cut:]) * 252**0.5,
                "confidence": confidence(x[:cut], luck_bar(tries, cut)), "money": 10_000 * float(np.prod(1 + x[:cut]))}
    return run


SABOTAGE = {
    "chooses using the sealed years too": ("and is worthless on years it never saw", cheat(choose_on=1.0)),
    "admits to only one try": ("every idea tried is counted", cheat(count=1)),
    "keeps the worst idea": ("the winner on pure noise looks great", cheat(pick=min)),
}

if __name__ == "__main__":
    code = prove("experiment.py", examine, ex.run, SABOTAGE)
    print("\nThe full search, 2,000 ideas on market 1:")
    ex.main(["1", "0"])
    sys.exit(code)
