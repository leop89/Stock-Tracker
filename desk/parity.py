"""Python's answers to a set of questions, for checking the website's version of the desk against.

usage: python parity.py           write ../tests/fixtures/desk.json
       python parity.py --check   fail if that file no longer matches this code
"""
import json
import sys
from pathlib import Path

import numpy as np

import gate
import judge
import zoo
from market import prices

FILE = Path(__file__).parent.parent / "tests" / "fixtures" / "desk.json"


def answers():
    close = np.round(prices(11, 900, 0.1), 6)
    rules = []
    for name in list(zoo.MENU)[::53] + ["momentum_200_-1", "cross_40_240_1"]:
        x = zoo.returns(close, name)
        rules.append(dict(name=name, held="".join("-0+"[int(h) + 1] for h in zoo.positions(close, name)), sharpe=judge.sharpe(x), confidence=judge.confidence(x, 0.02)))
    bars = [[n, d, judge.luck_bar(n, d)] for n in (1, 2, 3, 20, 500, 2000, 100_000) for d in (252, 1764)]
    orders = [(q, e, s, eq, o, p) for q in (1, 50, 51, 100, 101, 1.5, 0) for e, s in ((100.0, 90.0), (100.0, 99.9), (100.0, 100.0), (3.5, 3.1)) for eq in (100_000.0, 900.0, 0.0) for o in (0, 4, 5) for p in (0.0, -2000.0)]
    gates = [[*o, gate.check(*o, kill="no-such-file") or ""] for o in orders]
    return dict(close=close.tolist(), rules=rules, bars=bars, gates=gates, menu=len(zoo.MENU))


if __name__ == "__main__":
    now = answers()
    if sys.argv[1:] == ["--check"]:
        old = json.loads(FILE.read_text())
        same = old["close"] == now["close"] and old["gates"] == json.loads(json.dumps(now["gates"])) and old["menu"] == now["menu"] \
            and [(r["name"], r["held"]) for r in old["rules"]] == [(r["name"], r["held"]) for r in now["rules"]] \
            and np.allclose([[r["sharpe"], r["confidence"]] for r in old["rules"]], [[r["sharpe"], r["confidence"]] for r in now["rules"]], rtol=0, atol=1e-9) \
            and np.allclose(old["bars"], now["bars"], rtol=0, atol=1e-9)
        print("the website's answers are up to date" if same else "OUT OF DATE: run python parity.py")
        sys.exit(0 if same else 1)
    FILE.parent.mkdir(exist_ok=True)
    FILE.write_text(json.dumps(now, separators=(",", ":")) + "\n")
    print(f"wrote {FILE.name}")
