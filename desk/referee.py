"""The referee: the rules around the judge.

usage: python referee.py SYMBOL RULE      (needs prices_SYMBOL.csv from fetch.py)

1. Every new idea goes on the record and raises the bar for all later ones, on any stock.
2. The first time a stock is used, its last 30% of days is sealed by date. Downloading more prices
   later never unseals a day.
3. An idea that beats luck gets one look at the sealed days, ever. The look is written down first.
"""
import csv
import datetime as dt
import hashlib
import math
import re
import sys
from pathlib import Path

import numpy as np

import zoo
from judge import PASS, YEAR, confidence, luck_bar, sharpe
from ledger import Broken, Ledger

BUILD = 0.7
MIN_DAYS = 750  # about three years
SYMBOL = re.compile(r"[A-Z]{1,5}(\.[A-Z])?")


class Refused(Exception):
    """Not allowed to run at all, as opposed to a fair REJECT."""


def read_prices(path):
    """(dates, closes), refusing anything that isn't clean daily data."""
    try:
        with open(path, newline="", encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        dates = [dt.date.fromisoformat(r["date"]) for r in rows]
        close = np.array([float(r["close"]) for r in rows])
    except (OSError, KeyError, TypeError, ValueError) as e:
        raise Refused(f"can't read {Path(path).name}: {type(e).__name__}") from None
    if len(close) < MIN_DAYS:
        raise Refused(f"only {len(close)} days of prices, need {MIN_DAYS}")
    if not (np.isfinite(close).all() and (close > 0).all()):
        raise Refused("some prices are missing, zero or negative")
    if any(b <= a for a, b in zip(dates, dates[1:])):
        raise Refused("dates are repeated or out of order")
    if dates[-1] >= dt.date.today():
        raise Refused("includes today, which isn't finished")
    return dates, close


def review(symbol, rule, folder=".", today=None):
    """Returns (verdict, lines to print). The verdict is REJECT or PAPER."""
    today = today or dt.date.today().isoformat()
    if not SYMBOL.fullmatch(symbol):
        raise Refused("that isn't a stock symbol")
    if rule not in zoo.MENU:
        raise Refused("that isn't a rule in zoo.py")
    ledger = Ledger(folder)
    rows = ledger.rows()
    dates, close = read_prices(Path(folder, f"prices_{symbol}.csv"))

    seal = next((r["note"] for r in rows if r["kind"] == "seal" and r["symbol"] == symbol), None)
    if seal is None:
        seal = dates[int(len(dates) * BUILD)].isoformat()
        ledger.add("seal", today, symbol, note=seal)
    cut = sum(d.isoformat() < seal for d in dates)
    if cut < MIN_DAYS * BUILD or len(dates) - cut < MIN_DAYS * (1 - BUILD) - 1:
        raise Refused(f"not enough days on both sides of the seal ({seal})")

    # What the rule DID is what counts, so editing a rule in zoo.py makes it a new try.
    held = zoo.positions(close, rule)[:cut]
    mark = hashlib.sha256(f"{symbol}|{zoo.COST}|".encode() + held.astype(np.int8).tobytes()).hexdigest()[:16]
    if not any(r["kind"] == "try" and r["fingerprint"] == mark for r in rows):
        ledger.add("try", today, symbol, rule, mark)
    tries = sum(r["kind"] == "try" for r in ledger.rows())

    gains = zoo.returns(close, rule)
    bar = luck_bar(tries, cut)
    sure, build = confidence(gains[:cut], bar), sharpe(gains[:cut]) * YEAR
    said = [f"idea {tries} on the record. Sharpe {build:.2f} before {seal}; luck alone would reach {bar * YEAR:.2f}. Confidence it beats luck: {sure:.0%}"]

    if any(r["kind"] == "look" and r["symbol"] == symbol and (r["rule"] == rule or r["fingerprint"] == mark) for r in rows):
        raise Refused("this idea has already had its one look at the sealed days")
    if not sure > PASS:
        return "REJECT", [*said, "REJECT. The sealed days stay sealed."]

    ledger.add("look", today, symbol, rule, mark)  # written before anyone sees the result
    final = sharpe(gains[cut:]) * YEAR
    verdict = "PAPER" if math.isfinite(final) and final > 0 and final >= build / 2 else "REJECT"
    ledger.add("verdict", today, symbol, rule, mark, verdict)
    return verdict, [*said, f"sealed days: Sharpe {final:.2f}, needs {build / 2:.2f}", "PAPER TRADE IT" if verdict == "PAPER" else "REJECT"]


def main(args):
    if len(args) != 2:
        return __doc__
    try:
        _, lines = review(args[0].upper(), args[1], Path(__file__).parent)
    except Refused as e:
        return f"REFUSED: {e}"
    except Broken as e:
        return f"STOPPED: {e}. Restore both files from a backup before going on."
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
