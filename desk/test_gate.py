"""usage: python test_gate.py"""
import random
import sys
import tempfile
from pathlib import Path
from unittest import mock

import gate
from prove import prove

NAN, INF = float("nan"), float("inf")
GOOD = dict(qty=50, entry=100.0, stop=95.0, equity=100_000.0, open_count=0, pnl_today=0.0)


def examine(check):
    folder = tempfile.mkdtemp()
    kill = Path(folder, "KILL")

    def ask(**changes):
        return check(**{**GOOD, **changes}, kill=kill)

    # 20,000 random orders. Whatever is allowed must obey every limit, worked out separately here.
    rng, slipped, allowed = random.Random(1), 0, 0
    for _ in range(20_000):
        o = dict(qty=rng.randint(-5, 400), entry=rng.uniform(1, 500), equity=rng.uniform(1_000, 200_000), open_count=rng.randint(0, 7))
        o["stop"], o["pnl_today"] = o["entry"] * rng.uniform(0.7, 1.05), o["equity"] * rng.uniform(-0.04, 0.02)
        if check(**o, kill=kill) is None:
            allowed += 1
            slipped += not (o["qty"] > 0 and o["qty"] * (o["entry"] - o["stop"]) <= 0.005 * o["equity"] + 1e-6 and o["qty"] * o["entry"] <= 0.10 * o["equity"] + 1e-6
                            and o["open_count"] < 5 and o["pnl_today"] > -0.02 * o["equity"] and 0 < o["stop"] < o["entry"])
    broken = [ask(**{k: v}) for k in GOOD for v in (NAN, INF, -INF, None, "50")]
    kill.write_text("")
    killed = ask()
    kill.unlink()
    return [
        ("a sensible order is allowed", ask() or "yes", ask() is None),
        ("exactly the limit is allowed, one more isn't", f"{ask(qty=100) or 'yes'} / {ask(qty=101)}", ask(qty=100) is None and ask(qty=101) is not None),
        ("a wide stop means fewer shares", ask(qty=51, stop=90.0), ask(qty=50, stop=90.0) is None and ask(qty=51, stop=90.0) is not None),
        ("a tight stop can't buy more than 10% of the account", ask(qty=101, stop=99.9), ask(qty=101, stop=99.9) is not None),
        ("a sixth position is blocked", ask(open_count=5), ask(open_count=4) is None and ask(open_count=5) is not None),
        ("trading stops at 2% down for the day", ask(pnl_today=-2000.0), ask(pnl_today=-1999.0) is None and ask(pnl_today=-2000.0) is not None),
        ("a stop at or above the entry is blocked", ask(stop=100.0), ask(stop=100.0) is not None and ask(stop=105.0) is not None and ask(stop=0.0) is not None),
        ("zero, negative or part shares are blocked", "", all(ask(qty=q) for q in (0, -10, 1.5))),
        ("missing and broken numbers are blocked", f"{len(broken)} tried", all(broken)),
        ("the KILL file blocks everything", killed, killed is not None),
        ("20,000 random orders, none over a limit", f"{allowed} allowed, {slipped} slipped through", slipped == 0 and allowed > 500),
    ]


def with_limit(name, value):
    def check(*a, **k):
        with mock.patch.object(gate, name, value):
            return gate.check(*a, **k)
    return check


def article_style(qty, entry, stop, equity, open_count, pnl_today, kill):
    """The usual way to write this, without checking for broken numbers."""
    if kill.exists():
        return "kill"
    try:
        if pnl_today <= -0.02 * equity or open_count >= 5 or not 0 < stop < entry or not 0 < qty <= gate.biggest(entry, stop, equity) or qty != int(qty):
            return "no"
    except (TypeError, ValueError, OverflowError):
        return "no"
    return None


SABOTAGE = {
    "risk limit doubled": ("a wide stop means fewer shares", with_limit("RISK", 0.010)),
    "10% cap removed": ("a tight stop can't buy more than 10% of the account", with_limit("CAP", 9.0)),
    "one extra position allowed": ("a sixth position is blocked", with_limit("MAX_OPEN", 6)),
    "daily stop loosened": ("trading stops at 2% down for the day", with_limit("DAY_STOP", 0.03)),
    "KILL file ignored": ("the KILL file blocks everything", lambda *a, kill, **k: gate.check(*a, kill=Path("no-such-file"), **k)),
    "blocks everything": ("a sensible order is allowed", lambda *a, **k: "no"),
    "doesn't check for broken numbers": ("missing and broken numbers are blocked", article_style),
}

if __name__ == "__main__":
    sys.exit(prove("gate.py", examine, gate.check, SABOTAGE))
