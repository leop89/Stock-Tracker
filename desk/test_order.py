"""usage: python test_order.py   Uses a pretend paper account, so nothing is ever sent."""
import io
import json
import sys
import tempfile
import urllib.error
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import alpaca
import gate
import order
from ledger import Ledger
from prove import prove

KEYS = {"ALPACA_KEY": "PKTESTKEY", "ALPACA_SECRET": "very-secret-value"}
ACCOUNT = {"status": "ACTIVE", "equity": "100000", "last_equity": "100000"}


def go(main, args="SPY 10 500.00 490.00", say="yes", approve="SPY", positions=(), orders=(), kill=False, fail=None, tamper=False, **account):
    """Runs one order against the pretend account. Returns (what was sent, what was said, the question)."""
    sent, questions, addresses, out = [], [], [], io.StringIO()

    def send(request):
        addresses.append(request.full_url)
        if request.data is not None:
            sent.append(json.loads(request.data))
            if fail:
                raise fail
            return b'{"status":"accepted"}'
        path = request.full_url.split("/v2/")[1].split("?")[0]
        return json.dumps({"account": {**ACCOUNT, **account}, "positions": [{"symbol": s} for s in positions], "orders": [{"symbol": s} for s in orders]}[path]).encode()

    def ask(text):
        questions.append(text)
        if say == "KILL":
            Path(d, "KILL").write_text("")
            return "yes"
        if say is None:
            raise EOFError
        return say

    with tempfile.TemporaryDirectory() as d:
        book = Ledger(d)
        if approve:
            book.add("verdict", "2026-01-01", approve, "momentum_1_1", "x", "PAPER")
            book.add("verdict", "2026-01-01", "QQQ", "momentum_2_1", "y", "REJECT")
        if tamper:
            book.file.write_text(book.file.read_text().replace("REJECT", "PAPER"))
        if kill:
            Path(d, "KILL").write_text("")
        real = gate.check
        with mock.patch.object(alpaca, "send", send), mock.patch.dict("os.environ", KEYS, clear=True), redirect_stdout(out), \
                mock.patch.object(order, "check", lambda *a: real(*a, kill=Path(d, "KILL"))), mock.patch("builtins.input", ask), mock.patch.object(order.place, "__defaults__", (ask,)):
            result = main(args.split(), Path(d))
    return sent, out.getvalue() + (result if isinstance(result, str) else ""), questions, addresses


def examine(main):
    sent, said, asked, where = go(main)
    want = {"symbol": "SPY", "qty": "10", "side": "buy", "type": "limit", "limit_price": "500.00", "time_in_force": "gtc", "order_class": "oto", "stop_loss": {"stop_price": "490.00"}}
    lost = go(main, fail=TimeoutError())

    def blocked(*a, **k):
        return go(main, *a, **k)[0] == []
    return [
        ("a good order is sent once, with its stop", "", len(sent) == 1 and {k: v for k, v in sent[0].items() if k != "client_order_id"} == want),
        ("only the paper address is ever used", "", all(w.startswith("https://paper-api.alpaca.markets/v2/") for w in where)),
        ("it asks first, with the amount at risk", asked[0] if asked else "", bool(asked) and "$5,000.00" in asked[0] and "$100.00 at risk" in asked[0]),
        ("anything but yes sends nothing", "", all(blocked(say=x) for x in ("no", "", "y", "YES!", None))),
        ("a stock the referee hasn't approved is blocked", "", blocked("QQQ 1 400.00 390.00") and blocked(approve=None)),
        ("an edited record is blocked", "", blocked("QQQ 1 400.00 390.00", tamper=True)),
        ("too many shares are blocked", "", blocked("SPY 21 500.00 490.00")),
        ("a sixth position is blocked, counting waiting orders", "", blocked(positions=("A", "B", "C"), orders=("D", "E")) and not blocked(positions=("A", "B"), orders=("C", "D"))),
        ("a second order in the same stock is blocked", "", blocked(positions=("SPY",)) and blocked(orders=("SPY",))),
        ("a 2% losing day blocks it", "", blocked(equity="97000")),
        ("KILL blocks it, even while the question is open", "", blocked(kill=True) and blocked(say="KILL")),
        ("a suspended or garbled account blocks it", "", blocked(trading_blocked=True) and blocked(status="CLOSED") and blocked(equity="nan") and blocked(equity=None)),
        ("prices with part-cents and nonsense are refused", "", all(blocked(a) for a in ("SPY 10 500.123 490.00", "SPY 10 nan 490.00", "SPY 1.5 500.00 490.00", "SPY 10 500.00", "SPY -5 500.00 490.00"))),
        ("no answer after sending: says unknown, doesn't retry", lost[1].strip()[:60], len(lost[0]) == 1 and "UNKNOWN" in lost[1]),
        ("a plain refusal is reported", "", "BLOCKED" in go(main, fail=urllib.error.HTTPError("u", 403, "x", {}, io.BytesIO(b'{"message":"no"}')))[1]),
        ("keys are never printed", "", not any(v in said + lost[1] for v in KEYS.values())),
    ]


def careless(target, name, value):
    def main(*a):
        with mock.patch.object(target, name, value):
            return order.main(*a)
    return main


def no_question(symbol, qty, entry, stop, folder, ask=None):
    return real_place(symbol, qty, entry, stop, folder, lambda text: "yes")


def no_stop(host, path, query=None, body=None):
    if body:
        body = {k: v for k, v in body.items() if k != "stop_loss"}
    return real_call(host, path, query, body)


def retrying(host, path, query=None, body=None):
    try:
        return real_call(host, path, query, body)
    except alpaca.NoAnswer:
        return real_call(host, path, query, body)


def careless_gate(argv, folder):
    order.check = lambda *a: None
    return order.main(argv, folder)


real_place, real_call = order.place, alpaca.call
SABOTAGE = {
    "never asks": ("anything but yes sends nothing", careless(order, "place", no_question)),
    "skips the gate": ("too many shares are blocked", careless_gate),
    "skips the referee": ("a stock the referee hasn't approved is blocked", careless(order, "approved", lambda s, f: "momentum_1_1")),
    "forgets the stop": ("a good order is sent once, with its stop", careless(alpaca, "call", no_stop)),
    "tries again when unsure, buying twice": ("no answer after sending: says unknown, doesn't retry", careless(alpaca, "call", retrying)),
    "uses the real-money address": ("only the paper address is ever used", careless(alpaca, "PAPER", "https://api.alpaca.markets")),
}

if __name__ == "__main__":
    sys.exit(prove("order.py", examine, order.main, SABOTAGE))
