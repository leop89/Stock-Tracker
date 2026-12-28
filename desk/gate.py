"""The money rules. The AI proposes, a person decides, and this file can still say no.

To stop everything, create a file called KILL in this folder.
"""
import math
from pathlib import Path

RISK = 0.005      # lose at most 0.5% of the account if the stop is hit
CAP = 0.10        # at most 10% of the account in one stock
MAX_OPEN = 5      # positions and waiting orders together
DAY_STOP = 0.02   # stop for the day after losing 2%
KILL = Path(__file__).with_name("KILL")


def biggest(entry, stop, equity):
    """The most shares allowed."""
    return math.floor(min(equity * RISK / (entry - stop), equity * CAP / entry))


def check(qty, entry, stop, equity, open_count, pnl_today, kill=KILL):
    """None if the order is allowed, otherwise the reason it isn't."""
    if Path(kill).exists():
        return "the KILL file exists"
    numbers = (qty, entry, stop, equity, open_count, pnl_today)
    if not all(type(x) in (int, float) and math.isfinite(x) for x in numbers):
        return "a number is missing or broken"  # NaN slips past every < and >, so it is caught here
    if equity <= 0:
        return "the account is empty"
    if pnl_today <= -DAY_STOP * equity:
        return "the daily loss limit was hit"
    if open_count < 0 or open_count >= MAX_OPEN:
        return "too many open positions"
    if not 0 < stop < entry:
        return "the stop must be below the entry price"
    most = biggest(entry, stop, equity)
    if qty != int(qty) or not 0 < qty <= most:
        return f"size not allowed: the most is {most}" + (" shares" if most != 1 else " share")
    return None
