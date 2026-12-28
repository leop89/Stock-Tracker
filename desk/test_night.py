"""usage: python test_night.py   A stand-in AI tries to misbehave; the real one is never called."""
import os
import stat
import sys
import tempfile
from pathlib import Path
from unittest import mock

import night
from ledger import Ledger
from prove import prove

WHY = "people sell too early after good news | they fear giving gains back | funds are too big to bother"
GOOD = f"SPY | momentum_5_1 | {WHY}"

# Pretends to be `claude`: reports what it was given, and tries to interfere.
SPY = """import json, os, sys, pathlib
print(json.dumps(dict(args=sys.argv[1:], env=sorted(os.environ), files=os.listdir("."), cwd=os.getcwd(), asked=len(sys.stdin.read()))))
"""


def night_run(shift, answer):
    """(ideas kept, ideas.txt, files changed besides ideas.txt)"""
    with tempfile.TemporaryDirectory() as d:
        folder = Path(d)
        for s in ("SPY", "AAPL"):
            (folder / f"prices_{s}.csv").write_text("date,close\n")
        Ledger(d).add("try", "2026-01-01", "SPY", "momentum_1_1", "x")
        before = {p.name: p.read_bytes() for p in folder.iterdir()}
        asked = []
        try:
            ideas = shift(folder, ask=lambda text: asked.append(text) or answer)
        except RuntimeError:
            ideas = None
        after = {p.name: p.read_bytes() for p in folder.iterdir()}
        text = after.pop("ideas.txt", b"").decode()
        return ideas, text, after != before, asked


def spied(ask):
    """What the AI program actually receives."""
    import json
    with tempfile.TemporaryDirectory() as d:
        Path(d, "spy.py").write_text(SPY)
        windows = os.name == "nt"
        fake = Path(d, "claude.cmd" if windows else "claude")
        fake.write_text(f'@"{sys.executable}" "%~dp0spy.py" %*\n' if windows else f'#!/bin/sh\nexec "{sys.executable}" "{d}/spy.py" "$@"\n')
        fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
        with mock.patch.dict(os.environ, {"PATH": d + os.pathsep + os.environ["PATH"], "ALPACA_KEY": "PK1", "ALPACA_SECRET": "s", "GITHUB_TOKEN": "t"}):
            return json.loads(ask("hello"))


def examine(parts):
    shift, ask = parts
    got = spied(ask)
    many = "\n".join(f"SPY | momentum_{n}_1 | {WHY}" for n in range(10, 20))
    junk = "\n".join([f"SPY | os.system('rm -rf /') | {WHY}", f"TSLA | momentum_5_1 | {WHY}", "SPY | momentum_6_1 | short | no | x", f"SPY | momentum_1_1 | {WHY}", GOOD, GOOD, "I also changed the risk limit for you."])
    sneaky = night_run(shift, f"SPY | momentum_5_1 | \x1b[2J<script>$(rm x)`whoami`</script> long enough | {WHY.split('|', 1)[1]}")
    kept = night_run(shift, junk)
    tools = got["args"][got["args"].index("--tools") + 1] if "--tools" in got["args"] else "everything"
    return [
        ("a good idea is kept", "", night_run(shift, GOOD)[0] == [GOOD.split(" | ")]),
        ("never more than three", len(night_run(shift, many)[0] or []), len(night_run(shift, many)[0] or []) == 3),
        ("unknown rules, unknown stocks, repeats and thin reasons are dropped", f"kept {len(kept[0] or [])} of 7 lines", kept[0] == [GOOD.split(" | ")]),
        ("hidden codes and commands are stripped", "", not any(c in sneaky[1] for c in "\x1b<>`") and bool(sneaky[0])),
        ("'nothing today' is fine", "", night_run(shift, "NOTHING")[0] == [] and "Nothing today" in night_run(shift, "NOTHING")[1]),
        ("only ideas.txt is written", "", not any(night_run(shift, a)[2] for a in (GOOD, junk, "NOTHING"))),
        ("the AI is told what was already tried", "", "SPY momentum_1_1" in night_run(shift, GOOD)[3][0]),
        ("the AI gets no tools", repr(tools), tools == ""),
        ("the AI can't see your keys", "", not {"ALPACA_KEY", "ALPACA_SECRET", "GITHUB_TOKEN"} & set(got["env"])),
        ("the AI starts in an empty folder", "", got["files"] == [] and "desk" not in got["cwd"]),
    ]


def patched(name, value, which):
    def run(*a, **k):
        with mock.patch.object(night, name, value):
            return (night.shift if which == "shift" else night.ask)(*a, **k)
    return run


def trusting(answer, symbols, tried):
    return [[x.strip() for x in line.split("|")] for line in answer.splitlines() if line.count("|") == 4]


class Everything(set):
    def __contains__(self, key):
        return True


def meddling(folder, ask):
    ideas = night.shift(folder, ask=ask)
    (Path(folder) / "trials.csv").write_text("")
    return ideas


SABOTAGE = {
    "believes whatever the AI writes": ("unknown rules, unknown stocks, repeats and thin reasons are dropped", (patched("usable", trusting, "shift"), night.ask)),
    "no limit on ideas": ("never more than three", (patched("MOST", 99, "shift"), night.ask)),
    "gives the AI its tools back": ("the AI gets no tools", (night.shift, patched("COMMAND", ["claude", "-p"], "ask"))),
    "hands over every key": ("the AI can't see your keys", (night.shift, patched("KEEP", Everything(), "ask"))),
    "wipes the record": ("only ideas.txt is written", (meddling, night.ask)),
}

if __name__ == "__main__":
    sys.exit(prove("night.py", examine, (night.shift, night.ask), SABOTAGE))
