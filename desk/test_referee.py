"""usage: python test_referee.py   Every attack here is something an eager AI, or a tired person, might try."""
import contextlib
import csv
import datetime as dt
import sys
import tempfile
from pathlib import Path
from unittest import mock

import numpy as np

import ledger
import referee
import zoo
from market import prices
from prove import prove

EDGE = "momentum_1_1"  # the idea that matches the planted edge


def write(folder, symbol, close, first="2016-01-01"):
    start = dt.date.fromisoformat(first)
    with open(Path(folder, f"prices_{symbol}.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "close"])
        w.writerows([str(start + dt.timedelta(days=i)), repr(float(c))] for i, c in enumerate(close))


@contextlib.contextmanager
def desk(edge=0.25, days=2520, seed=2, symbol="AAA"):
    with tempfile.TemporaryDirectory() as folder:
        write(folder, symbol, prices(seed, days, edge))
        yield folder


def attempt(review, *args):
    """The verdict, or REFUSED / STOPPED."""
    try:
        return review(*args)[0]
    except referee.Refused:
        return "REFUSED"
    except ledger.Broken:
        return "STOPPED"


def count(folder, kind):
    return sum(r["kind"] == kind for r in ledger.Ledger(folder).rows())


def examine(review):
    out = []

    def check(name, got, want):
        out.append((name, got, got == want))

    with desk() as d:
        check("a real edge gets through", attempt(review, "AAA", EDGE, d), "PAPER")
        check("no second look at the sealed days", attempt(review, "AAA", EDGE, d), "REFUSED")
        # Prices are often revised slightly. That must not buy another look.
        write(d, "AAA", prices(2, 2520, 0.25) * np.linspace(0.99, 1, 2520))
        check("not after a price revision either", attempt(review, "AAA", EDGE, d), "REFUSED")

    with desk(edge=0.0) as d:
        check("noise is rejected", attempt(review, "AAA", EDGE, d), "REJECT")
        attempt(review, "AAA", EDGE, d)
        check("asking twice counts as one try", count(d, "try"), 1)
        with mock.patch.dict(zoo.MENU, {EDGE: zoo.momentum(2, 1)}):
            attempt(review, "AAA", EDGE, d)
        check("quietly editing a rule counts as a new try", count(d, "try"), 2)
        check("the sealed days were never opened", count(d, "look"), 0)
        seal = next(r["note"] for r in ledger.Ledger(d).rows() if r["kind"] == "seal")
        write(d, "AAA", prices(2, 3300, 0.0))
        attempt(review, "AAA", "momentum_3_1", d)
        seals = [r["note"] for r in ledger.Ledger(d).rows() if r["kind"] == "seal"]
        check("more prices never move the seal", seals, [seal])

    # The bar must rise with every try, so a borderline idea stops passing after many bad ones.
    with desk(edge=0.12, seed=17) as d:
        fresh = attempt(review, "AAA", EDGE, d)
    with desk(edge=0.12, seed=17) as d:
        for n in range(20, 80):
            attempt(review, "AAA", f"momentum_{n}_1", d)
        check("60 bad ideas raise the bar for a borderline one", (fresh, attempt(review, "AAA", EDGE, d)), ("PAPER", "REJECT"))

    # Great for seven years, then the edge vanishes: only the sealed days can show it.
    with desk() as d:
        good, dead = prices(2, 1764, 0.25), prices(9, 756, -0.25)
        write(d, "AAA", np.concatenate([good, good[-1] * dead / 100]))
        check("an edge that died in the sealed days is rejected", attempt(review, "AAA", EDGE, d), "REJECT")

    with desk() as d:
        check("made-up rule names are refused", attempt(review, "AAA", "__import__('os')", d), "REFUSED")
        check("odd symbols are refused", attempt(review, "../AAA", EDGE, d), "REFUSED")
        bad = prices(2, 2520, 0.25)
        bad[100] = float("nan")
        write(d, "AAA", bad)
        check("a missing price is refused", attempt(review, "AAA", EDGE, d), "REFUSED")
        write(d, "AAA", prices(2, 500, 0.25))
        check("too little history is refused", attempt(review, "AAA", EDGE, d), "REFUSED")
        write(d, "AAA", prices(2, 2520, 0.25), first=str(dt.date.today() - dt.timedelta(days=2519)))
        check("today's unfinished price is refused", attempt(review, "AAA", EDGE, d), "REFUSED")

    for name, tamper in TAMPER.items():
        with desk(edge=0.0) as d:
            for n in (1, 2, 3):
                attempt(review, "AAA", f"momentum_{n}_1", d)
            tamper(Path(d, "trials.csv"))
            check(f"stops if someone {name}", attempt(review, "AAA", "momentum_9_1", d), "STOPPED")
    return out


def edit(change):
    def tamper(path):
        lines = path.read_text().splitlines(keepends=True)
        path.write_text("".join(change(lines)))
    return tamper


TAMPER = {
    "deletes the last idea": edit(lambda t: t[:-1]),
    "deletes one from the middle": edit(lambda t: t[:2] + t[3:]),
    "renames an idea": edit(lambda t: [x.replace("momentum_2_1", "momentum_7_1") for x in t]),
    "deletes the whole record": lambda path: path.unlink(),
}


def patched(target, name, value):
    """The real referee with one of its parts replaced."""
    def review(*args):
        with mock.patch.object(target, name, value):
            return referee.review(*args)
    return review


real_rows, real_add = ledger.Ledger.rows, ledger.Ledger.add


def no_check(self):
    if not self.file.exists():
        return []
    with open(self.file, newline="") as f:
        return list(csv.DictReader(f))


def skip(kind):
    def add(self, k, *a, **kw):
        if k != kind:
            real_add(self, k, *a, **kw)
    return add


def reseal(symbol, rule, folder, *rest):
    """Works out the 70% point again every time instead of keeping the first one."""
    path = Path(folder)
    record = ledger.Ledger(folder)
    rows = record.rows()
    record.file.unlink(missing_ok=True)
    record.lock.unlink(missing_ok=True)
    for r in rows:
        if r["kind"] != "seal":
            record.add(r["kind"], r["when"], r["symbol"], r["rule"], r["fingerprint"], r["note"])
    return referee.review(symbol, rule, path, *rest)


SABOTAGE = {
    "never writes down a look": ("no second look at the sealed days", patched(ledger.Ledger, "add", skip("look"))),
    "forgets to count tries": ("60 bad ideas raise the bar for a borderline one", patched(referee, "luck_bar", lambda tries, days: referee.sharpe(np.zeros(2)))),
    "seal moves when prices are added": ("more prices never move the seal", reseal),
    "judge waves everything through": ("noise is rejected", patched(referee, "confidence", lambda x, bar: 1.0)),
    "judge blocks everything": ("a real edge gets through", patched(referee, "confidence", lambda x, bar: 0.0)),
    "record isn't checked for edits": ("stops if someone renames an idea", patched(ledger.Ledger, "rows", no_check)),
    "bad prices are let in": ("a missing price is refused", patched(referee, "read_prices", lambda p: ([dt.date(2016, 1, 1) + dt.timedelta(days=i) for i in range(2520)], prices(2, 2520, 0.25)))),
}

if __name__ == "__main__":
    sys.exit(prove("referee.py", examine, referee.review, SABOTAGE))
