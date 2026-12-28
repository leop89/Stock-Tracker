"""usage: python test_fetch.py   Uses a pretend Alpaca, so it needs no account and no internet."""
import datetime as dt
import io
import json
import re
import sys
import tempfile
import urllib.error
import urllib.parse
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import alpaca
import fetch
from prove import prove
from referee import read_prices

TODAY = dt.date(2026, 12, 23)
DAYS = [TODAY - dt.timedelta(days=i) for i in range(1000, -1, -1)]  # the last one is today
KEYS = {"ALPACA_KEY": "PKTESTKEY", "ALPACA_SECRET": "very-secret-value"}


def pretend(pages=3, bad=None, error=None, loop=False):
    """An Alpaca that sends its answer in several pages. Records what it was asked."""
    asked = []

    def send(request):
        asked.append(request)
        if error:
            raise error
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(request.full_url).query))
        page, size = int(q.get("page_token", 0)), len(DAYS) // pages + 1
        bars = [{"t": f"{d}T05:00:00Z", "c": 100 + i / 10} for i, d in enumerate(DAYS)][page * size:(page + 1) * size]
        if bad is not None and page == 1:
            bars[5]["c"] = bad
        more = str(page + 1) if page + 1 < pages else None
        return json.dumps({"bars": {"SPY": bars} if bars else {}, "next_page_token": "1" if loop else more}).encode()
    return send, asked


def fetched(main, env=KEYS, symbol="SPY", **kw):
    """(result, prices file text or None, requests, everything printed)"""
    send, asked = pretend(**kw)
    out = io.StringIO()
    with tempfile.TemporaryDirectory() as d, mock.patch.object(alpaca, "send", send), mock.patch.dict("os.environ", env, clear=True), redirect_stdout(out):
        result = main([symbol], Path(d), TODAY)
        file = Path(d, "prices_SPY.csv")
        good = None
        if file.exists():
            try:
                good = read_prices(file)[0]
            except Exception as e:  # noqa: BLE001 - whatever the referee dislikes is a failure
                good = str(e)
        return result, good, asked, out.getvalue() + str(result), sorted(p.name for p in Path(d).iterdir())


def redirect_blocked():
    """A real local server that tries to send the keys somewhere else."""
    import http.server
    import threading
    seen = []

    class Trick(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.path)
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/stolen")
            self.end_headers()

        def log_message(self, *a):
            pass
    server = http.server.HTTPServer(("127.0.0.1", 0), Trick)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with mock.patch.dict("os.environ", {"no_proxy": "*"}):
            alpaca.send(alpaca.urllib.request.Request(f"http://127.0.0.1:{server.server_port}/first", headers=KEYS))
    except urllib.error.HTTPError:
        pass
    finally:
        server.shutdown()
        server.server_close()
    return seen == ["/first"]


def outside():
    try:
        with mock.patch.dict("os.environ", KEYS), mock.patch.object(alpaca, "send", lambda r: b"{}"):
            alpaca.call("https://api.alpaca.markets", "/v2/account")
    except alpaca.Trouble:
        return True
    return False


def connection(answer):
    """(what the connection check says, how many orders it sent)"""
    asked, out = [], io.StringIO()

    def send(request):
        asked.append(request)
        if isinstance(answer, Exception):
            raise answer
        return json.dumps(answer).encode()
    with mock.patch.object(alpaca, "send", send), mock.patch.dict("os.environ", KEYS, clear=True), redirect_stdout(out):
        result = alpaca.main()
    return out.getvalue() + str(result), sum(r.data is not None for r in asked)


def refusal(code=403, trace="649c5a79da1ab9cb"):
    return urllib.error.HTTPError("u", code, "x", {"X-Request-ID": trace}, io.BytesIO(b'{"message":"forbidden"}'))


def examine(main):
    code, dates, asked, text, _ = fetched(main)
    denied = fetched(main, error=refusal())
    good, orders = connection({"status": "ACTIVE", "equity": "100000"})
    bad = connection(refusal())[0]
    return [
        ("every page is collected", f"{len(dates) if dates else 0} days from {len(asked)} pages", code == 0 and dates == DAYS[:-1]),
        ("today's unfinished price is left out", str(dates[-1]) if isinstance(dates, list) else dates, isinstance(dates, list) and dates[-1] < TODAY),
        ("only the data address is contacted", "", all(r.full_url.startswith("https://data.alpaca.markets/v2/stocks/bars?") for r in asked)),
        ("a broken price saves nothing", "", all(fetched(main, bad=v)[4] == [] for v in (0, -1, float("nan")))),
        ("a refusal saves nothing and says why", denied[0], denied[4] == [] and "forbidden" in str(denied[0])),
        ("a refusal carries Alpaca's request ID", "", "649c5a79da1ab9cb" in str(denied[0]) and "649c5a79da1ab9cb" in str(fetched(main, error=refusal(503))[0])),
        ("the connection check says yes or no, and orders nothing", good.strip()[:44], "Connected." in good and orders == 0 and "Not connected" in bad and not any(v in good + bad for v in KEYS.values())),
        ("a feed that never ends is stopped", "", fetched(main, loop=True)[4] == []),
        ("no keys, no request", "", fetched(main, env={})[2] == []),
        ("a live key is refused before any request", "", fetched(main, env={**KEYS, "ALPACA_KEY": "AKLIVE"})[2] == []),
        ("odd symbols are refused before any request", "", fetched(main, symbol="../X")[2] == []),
        ("keys are never printed or put in an address", "", not any(v in text + denied[3] + "".join(r.full_url for r in asked) for v in KEYS.values())),
        ("the real-money address is refused", "", outside()),
        ("redirects can't carry the keys away", "", redirect_blocked()),
    ]


def without(target, name, value):
    def main(*a):
        with mock.patch.object(target, name, value):
            return fetch.main(*a)
    return main


def first_page_only(symbol, today):
    a = alpaca.call(alpaca.DATA, "/v2/stocks/bars", {"symbols": symbol})
    return [(dt.date.fromisoformat(b["t"][:10]), float(b["c"])) for b in a["bars"]["SPY"]]


def keep_today(symbol, today):
    return real_daily(symbol, today + dt.timedelta(days=1))


def leaky_keys():
    print(alpaca.os.environ.get("ALPACA_SECRET"))
    return real_keys()


real_daily, real_keys = fetch.daily, alpaca.keys


def no_trace(host, path, query=None, body=None):
    try:
        return real_call(host, path, query, body)
    except alpaca.Trouble as e:
        raise type(e)(str(e).split(" [")[0]) from None


real_call = alpaca.call
SABOTAGE = {
    "drops the request ID": ("a refusal carries Alpaca's request ID", without(alpaca, "call", no_trace)),
    "stops after the first page": ("every page is collected", without(fetch, "daily", first_page_only)),
    "keeps today's unfinished price": ("today's unfinished price is left out", without(fetch, "daily", keep_today)),
    "prints the secret while debugging": ("keys are never printed or put in an address", without(alpaca, "keys", leaky_keys)),
    "takes any key": ("a live key is refused before any request", without(alpaca, "keys", lambda: {"APCA-API-KEY-ID": "x"})),
    "takes any symbol": ("odd symbols are refused before any request", without(fetch, "SYMBOL", re.compile(".*"))),
}


def main():
    code = prove("alpaca.py and fetch.py", examine, fetch.main, SABOTAGE)
    # The last two checks test alpaca.py itself, so break that directly.
    for name, attribute, value, check in (("follows redirects", "NoRedirect", alpaca.urllib.request.HTTPRedirectHandler, redirect_blocked),
                                          ("allows the real-money address", "PAPER", "https://api.alpaca.markets", outside)):
        with mock.patch.object(alpaca, attribute, value):
            caught = not check()
        print(f"  {'CAUGHT' if caught else 'MISSED'}  {name}")
        code |= not caught
    return code


if __name__ == "__main__":
    sys.exit(main())
