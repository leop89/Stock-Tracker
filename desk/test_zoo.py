"""usage: python test_zoo.py"""
import sys

import numpy as np

import zoo
from market import prices
from prove import prove

CLOSE = prices(3)
SAMPLE = list(zoo.MENU)[::37]


def swap(**changes):
    """A copy of zoo's `positions` and `returns` with one thing broken."""
    def positions(close, name):
        if "positions" in changes:
            return changes["positions"](close, name)
        return zoo.positions(close, name)

    def returns(close, name):
        held = positions(close, name)
        change = np.concatenate([[0.0], close[1:] / close[:-1] - 1])
        return held * change - np.abs(np.diff(held, prepend=0.0)) * changes.get("cost", zoo.COST)
    return positions, returns, changes.get("menu", zoo.MENU)


def examine(parts):
    positions, returns, menu = parts
    # Rewrite the future: nothing decided before the rewrite may change.
    cut, future = 1500, CLOSE.copy()
    future[cut:] = future[cut:][::-1] * 1.7
    same_past = all(np.array_equal(positions(CLOSE, n)[:cut + 1], positions(future, n)[:cut + 1]) for n in SAMPLE)

    # Worked by hand: up, up, down, up. Yesterday up means hold today.
    tiny = np.array([100.0, 110.0, 121.0, 108.9, 119.79])
    held = positions(tiny, "momentum_1_1")
    gain = returns(tiny, "momentum_1_1")
    by_hand = np.array([0, 0, 0.10 - 0.0002, -0.10, -0.10 - 0.0004])

    c = CLOSE
    slow = [np.sign(c[t - 1 - 9:t].mean() - c[t - 1 - 99:t].mean()) if t >= 100 else 0 for t in range(len(c))]
    opposite = all(np.array_equal(positions(c, n), -positions(c, n.rsplit("_", 1)[0] + "_-1")) for n in SAMPLE if n.endswith("_1"))
    return [
        ("2,000 different rules", len(menu), len(menu) == 2000),
        ("changing the future never changes the past", f"{len(SAMPLE)} rules checked", same_past),
        ("positions match a worked example", held.tolist(), held.tolist() == [0, 0, 1, 1, -1]),
        ("gains after costs match a worked example", "", np.allclose(gain, by_hand, atol=1e-12)),
        ("average cross matches a slow, plain calculation", "", np.array_equal(positions(c, "cross_10_100_1"), slow)),
        ("the _-1 version does the exact opposite", "", opposite),
    ]


def peek(close, name):
    return zoo.MENU[name](close)  # today's decision on today's move


def double_lag(close, name):
    return np.concatenate([[0.0], zoo.positions(close, name)[:-1]])


def centred(close, name):
    held = zoo.positions(close, name)
    return np.concatenate([held[2:], [0.0, 0.0]]) if name.startswith("cross") else held


def no_reverse(close, name):
    return np.abs(zoo.positions(close, name)) if name.endswith("_-1") else zoo.positions(close, name)


SABOTAGE = {
    "trades on the same day's price (peeking)": ("changing the future never changes the past", swap(positions=peek)),
    "only the average rules see two days ahead": ("changing the future never changes the past", swap(positions=centred)),
    "trades a day late": ("positions match a worked example", swap(positions=double_lag)),
    "forgets trading costs": ("gains after costs match a worked example", swap(cost=0.0)),
    "reverse rules don't reverse": ("the _-1 version does the exact opposite", swap(positions=no_reverse)),
    "half the menu missing": ("2,000 different rules", swap(menu={k: v for k, v in zoo.MENU.items() if k.endswith("_1")})),
}

if __name__ == "__main__":
    sys.exit(prove("zoo.py", examine, (zoo.positions, zoo.returns, zoo.MENU), SABOTAGE))
