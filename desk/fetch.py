"""Daily closing prices into prices_SYMBOL.csv.   usage: python fetch.py SYMBOL

The free feed covers one exchange (IEX), so treat it as practice data.
"""
import csv
import datetime as dt
import math
import os
import sys
from pathlib import Path

import alpaca
from referee import MIN_DAYS, SYMBOL


def daily(symbol, today):
    """[(date, close)] up to yesterday, oldest first. Closes allow for splits and dividends."""
    query = dict(symbols=symbol, timeframe="1Day", start="2016-01-01", end=(today - dt.timedelta(days=1)).isoformat(), feed="iex", adjustment="all", limit=10_000)
    days, seen = {}, set()
    while True:
        answer = alpaca.call(alpaca.DATA, "/v2/stocks/bars", query)
        for bar in (answer.get("bars") or {}).get(symbol, []):
            day, close = dt.date.fromisoformat(bar["t"][:10]), float(bar["c"])
            if not (math.isfinite(close) and close > 0):
                raise alpaca.Trouble(f"a broken price on {day}")
            if day < today:  # today's price isn't final yet
                days[day] = close
        token = answer.get("next_page_token")
        if not token:
            return sorted(days.items())
        if token in seen:
            raise alpaca.Trouble("Alpaca keeps sending the same page")
        seen.add(token)
        query["page_token"] = token


def save(symbol, days, folder):
    path = Path(folder, f"prices_{symbol}.csv")
    part = path.with_suffix(".part")
    with open(part, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["date", "close"])
        w.writerows((d.isoformat(), c) for d, c in days)
    os.replace(part, path)  # all or nothing, so a crash can't leave half a file


def main(args, folder=Path(__file__).parent, today=None):
    if len(args) != 1 or not SYMBOL.fullmatch(args[0].upper()):
        return __doc__
    symbol = args[0].upper()
    try:
        days = daily(symbol, today or dt.date.today())
    except (alpaca.Trouble, KeyError, TypeError, ValueError) as e:
        return f"Nothing saved: {e if isinstance(e, alpaca.Trouble) else 'Alpaca sent something unexpected'}"
    if not days:
        return f"Nothing saved: no prices for {symbol}"
    save(symbol, days, folder)
    print(f"{symbol}: {len(days):,} days saved, {days[0][0]} to {days[-1][0]}")
    if len(days) < MIN_DAYS:
        print(f"The referee needs {MIN_DAYS}, so this stock is too new to test.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
