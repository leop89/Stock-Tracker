"""Try a list of ideas on a made-up market, keep the best, and see whether the judge falls for it.

usage: python experiment.py 1 0        market 1, nothing to find
       python experiment.py 1 0.15     market 1, a real edge planted
       python experiment.py table      100 markets each: 20 ideas against 2,000
"""
import sys

import numpy as np

from judge import PASS, YEAR, confidence, luck_bar, sharpe
from market import prices
from zoo import MENU, returns

BUILD = 0.7  # ideas are chosen on the first 70%; the last 30% is never used to choose
SHORTLIST = [f"momentum_{n}_{side}" for n in range(1, 11) for side in (1, -1)]


def run(seed, edge, names=None):
    names = list(names or MENU)
    close = prices(seed, edge=edge)
    cut = int(len(close) * BUILD)
    best, score, gains = "", -np.inf, None
    for name in names:
        x = returns(close, name)
        if (s := sharpe(x[:cut])) > score:
            best, score, gains = name, s, x
    bar = luck_bar(len(names), cut)
    return {"tries": len(names), "best": best, "build": score * YEAR, "sealed": sharpe(gains[cut:]) * YEAR,
            "bar": bar * YEAR, "confidence": confidence(gains[:cut], bar), "money": 10_000 * float(np.prod(1 + gains[:cut]))}


def table(markets=100):
    print(f"{markets} markets per row\n{'edge':>5} {'ideas':>6} {'judge says real':>16} {'best looks like':>16} {'sealed Sharpe':>14}")
    for edge in (0.0, 0.10, 0.15):
        for names in (SHORTLIST, MENU):
            r = [run(seed, edge, names) for seed in range(markets)]
            print(f"{edge:>5} {len(names):>6,} {np.mean([x['confidence'] > PASS for x in r]):>16.0%} "
                  f"{'$10k -> $' + format(np.median([x['money'] for x in r]) / 1000, '.0f') + 'k':>16} {np.median([x['sealed'] for x in r]):>14.2f}")


def main(args):
    if args == ["table"]:
        return table()
    if len(args) != 2:
        sys.exit(__doc__)
    r = run(int(args[0]), float(args[1]))
    print(f"tried {r['tries']:,} ideas. Best: {r['best']}")
    print(f"  years used to choose it: Sharpe {r['build']:.2f}, $10,000 became ${r['money']:,.0f}")
    print(f"  what luck alone would reach: Sharpe {r['bar']:.2f}. Confidence it beats luck: {r['confidence']:.0%} -> {'PASS' if r['confidence'] > PASS else 'REJECT'}")
    print(f"  years it had never seen: Sharpe {r['sealed']:.2f}")


if __name__ == "__main__":
    main(sys.argv[1:])
