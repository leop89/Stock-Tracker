"""The menu: 2,000 simple trading rules. The AI can only pick a name from here.

momentum_N_1       hold if the price is above where it was N days ago, short if below
cross_F_S_1        hold if the F-day average is above the S-day average, short if below
the same with _-1  do the opposite

A rule sees prices up to a day's close and is traded the NEXT day, so it can't peek ahead.
"""
import numpy as np

COST = 0.0002  # 0.02% of the amount traded, each way. An assumption: real costs differ.


def average(close, days):
    """Mean of the last `days` closes; NaN until there are enough."""
    out = np.full(len(close), np.nan)
    if len(close) >= days:
        total = np.cumsum(np.concatenate([[0.0], close]))
        out[days - 1:] = (total[days:] - total[:-days]) / days
    return out


def stance(gap, close, side):
    """1 hold, -1 short, 0 out: also 0 during warm-up and when the gap is only rounding error."""
    clear = np.abs(np.nan_to_num(gap)) > 1e-9 * close
    return np.where(clear, side * np.sign(np.nan_to_num(gap)), 0.0)


def momentum(days, side):
    def rule(close):
        gap = np.full(len(close), np.nan)
        gap[days:] = close[days:] - close[:-days]
        return stance(gap, close, side)
    return rule


def cross(fast, slow, side):
    return lambda close: stance(average(close, fast) - average(close, slow), close, side)


MENU = {f"momentum_{n}_{side}": momentum(n, side) for n in range(1, 201) for side in (1, -1)}
MENU |= {f"cross_{f}_{s}_{side}": cross(f, s, side) for f in range(2, 42, 2) for s in range(45, 245, 5) for side in (1, -1)}


def positions(close, name):
    """What you'd be holding each day: yesterday's decision."""
    held = np.zeros(len(close))
    held[1:] = MENU[name](close)[:-1]
    return held


def returns(close, name):
    """Daily gain or loss after costs."""
    close = np.asarray(close, float)
    held = positions(close, name)
    change = np.zeros(len(close))
    change[1:] = close[1:] / close[:-1] - 1
    traded = np.abs(np.diff(held, prepend=0.0))
    return held * change - traded * COST
