"""Talks to Alpaca: market data, and the PAPER trading account only.

usage: python alpaca.py      check that your keys work. It only looks, and never orders anything.

Set ALPACA_KEY and ALPACA_SECRET as environment variables. They are never printed or saved.
The two addresses below are the only places a request can go, and redirects are refused, so the keys
can't be sent anywhere else and no setting can point this at a real-money account.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

PAPER = "https://paper-api.alpaca.markets"
DATA = "https://data.alpaca.markets"


class Trouble(Exception):
    """Something went wrong, described without any secrets."""


class NoAnswer(Trouble):
    """The request may or may not have arrived."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def send(request):
    """One request, one answer. Tests replace this."""
    with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as answer:
        return answer.read()


def keys():
    key, secret = os.environ.get("ALPACA_KEY", ""), os.environ.get("ALPACA_SECRET", "")
    if not key or not secret:
        raise Trouble("set ALPACA_KEY and ALPACA_SECRET first (see README.md)")
    if key.startswith("AK"):
        raise Trouble("that looks like a live key. This desk only takes paper keys")
    return {"APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret}


def call(host, path, query=None, body=None):
    if host not in (PAPER, DATA) or not path.startswith("/v2/"):
        raise Trouble("that address isn't allowed")
    url = host + path + ("?" + urllib.parse.urlencode(query) if query else "")
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data, {**keys(), "Content-Type": "application/json"})
    try:
        return json.loads(send(request))
    except urllib.error.HTTPError as e:
        try:
            why = str(json.loads(e.read(2000)).get("message", ""))[:200]
        except (ValueError, AttributeError, OSError):
            why = ""
        # Alpaca's support asks for this ID to trace a problem.
        trace = re.sub(r"[^\w-]", "", str((e.headers or {}).get("X-Request-ID") or ""))[:64]
        trace = f" [Request ID {trace}]" if trace else ""
        if e.code >= 500:
            raise NoAnswer(f"Alpaca had a problem ({e.code}){trace}") from None
        raise Trouble(f"Alpaca said no ({e.code}) {why}".strip() + trace) from None
    except (OSError, ValueError) as e:
        raise NoAnswer(f"no clear answer from Alpaca ({type(e).__name__})") from None


def main():
    try:
        account = call(PAPER, "/v2/account")
        call(DATA, "/v2/stocks/bars", dict(symbols="SPY", timeframe="1Day", start="2024-01-02", end="2024-01-03", feed="iex", limit=1))
        print(f"Connected. Paper account {account['status']}, ${float(account['equity']):,.2f} of pretend money. Prices work too.")
    except Trouble as e:
        return f"Not connected: {e}"
    except (KeyError, TypeError, ValueError):
        return "Not connected: Alpaca's answer made no sense"
    return 0


if __name__ == "__main__":
    sys.exit(main())
