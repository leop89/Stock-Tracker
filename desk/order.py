"""Places a PAPER buy order with a stop, after the referee, the gate and you have all said yes.

usage: python order.py SYMBOL SHARES ENTRY STOP      e.g. python order.py SPY 10 500.00 490.00
"""
import sys
import uuid
from decimal import Decimal, InvalidOperation
from pathlib import Path

import alpaca
from gate import check
from ledger import Broken, Ledger
from referee import SYMBOL


def price(text):
    """A price in whole cents (or hundredths of a cent under $1), as exchanges require."""
    p = Decimal(text)
    if not p.is_finite() or p <= 0 or p != p.quantize(Decimal("0.01" if p >= 1 else "0.0001")):
        raise ValueError
    return p


def approved(symbol, folder):
    """The referee's latest PAPER verdict for this stock, or None."""
    return next((r["rule"] for r in reversed(Ledger(folder).rows()) if r["kind"] == "verdict" and r["symbol"] == symbol and r["note"] == "PAPER"), None)


def place(symbol, qty, entry, stop, folder, ask=input):
    """Returns what happened, in a sentence."""
    rule = approved(symbol, folder)
    if not rule:
        return f"BLOCKED: the referee hasn't approved any idea for {symbol}"
    account = alpaca.call(alpaca.PAPER, "/v2/account")
    positions = alpaca.call(alpaca.PAPER, "/v2/positions")
    orders = alpaca.call(alpaca.PAPER, "/v2/orders", dict(status="open", limit=500))
    if not isinstance(account, dict) or not isinstance(positions, list) or not isinstance(orders, list):
        return "BLOCKED: Alpaca's answer made no sense"
    if account.get("status") != "ACTIVE" or account.get("trading_blocked") or account.get("account_blocked"):
        return "BLOCKED: the paper account isn't active"
    busy = {x["symbol"] for x in positions + orders}
    equity = float(account["equity"])
    why = check(qty, float(entry), float(stop), equity, len(busy), equity - float(account["last_equity"]))
    if not why and symbol in busy:
        why = f"there's already a position or order in {symbol}"
    if why:
        return f"BLOCKED: {why}"
    lose = qty * (entry - stop)
    if ask(f"PAPER buy {qty} {symbol} at {entry} (${qty * entry:,.2f}), stop {stop}. About ${lose:,.2f} at risk. Idea: {rule}. Type yes: ").strip() != "yes":
        return "Not sent."
    again = check(qty, float(entry), float(stop), equity, len(busy), equity - float(account["last_equity"]))
    if again:  # someone may have pulled the KILL switch while the question was open
        return f"BLOCKED: {again}"
    name = f"desk-{uuid.uuid4()}"
    try:
        sent = alpaca.call(alpaca.PAPER, "/v2/orders", body={
            "symbol": symbol, "qty": str(qty), "side": "buy", "type": "limit", "limit_price": str(entry),
            "time_in_force": "gtc", "order_class": "oto", "stop_loss": {"stop_price": str(stop)}, "client_order_id": name})
    except alpaca.NoAnswer as e:
        return f"UNKNOWN: {e}. It may have gone through. Look at your paper account before trying again (order {name})"
    return f"Sent to the paper account ({sent.get('status', 'no status')}). It stays open until it fills or you cancel it."


def main(args, folder=Path(__file__).parent):
    try:
        symbol, qty, entry, stop = args[0].upper(), int(args[1]), price(args[2]), price(args[3])
        if len(args) != 4 or not SYMBOL.fullmatch(symbol):
            raise ValueError
    except (IndexError, ValueError, InvalidOperation):
        return __doc__
    try:
        print(place(symbol, qty, entry, stop, folder))
    except EOFError:
        return "Not sent: nobody was there to type yes."
    except Broken as e:
        return f"BLOCKED: {e}"
    except alpaca.Trouble as e:
        return f"BLOCKED: {e}"
    except (KeyError, TypeError, ValueError):
        return "BLOCKED: Alpaca's answer made no sense"
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
