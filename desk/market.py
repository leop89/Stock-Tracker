"""Made-up daily prices for testing the desk.

edge=0 gives pure noise: there is nothing to find, so any "winner" is luck.
edge=0.15 plants a real pattern: 15% of each day's move carries over to the next day.
"""
import numpy as np

DAILY_MOVE = 0.012  # a typical day moves about 1.2%
START = 100.0


def prices(seed, days=2520, edge=0.0):
    """Closing prices for `days` trading days (2,520 is ten years). Same seed, same prices."""
    if days < 2:
        raise ValueError("days must be at least 2")
    if not -1 < edge < 1:  # also refuses NaN; at 1 or more, prices would run away
        raise ValueError("edge must be between -1 and 1")
    moves = np.random.default_rng(seed).normal(0, DAILY_MOVE, days)
    for day in range(1, days):
        moves[day] += edge * moves[day - 1]
    return START * np.cumprod(1 + moves)
