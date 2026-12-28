"""The night shift: asks the AI for at most three ideas and writes the usable ones to ideas.txt.

usage: python night.py            run it (schedule this one)
       python night.py --show     print the question without asking it

The AI gets one question and gives back text. It has no tools: it can't open files, run code or use
the internet, it starts in an empty folder, and it never receives your Alpaca keys. This file checks
its answer and writes ideas.txt. Nothing here can place an order or call the referee.
"""
import datetime as dt
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from ledger import Broken, Ledger
from referee import SYMBOL
from zoo import MENU

MOST = 3
COMMAND = ["claude", "-p", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands"]
# Everything else in the environment, keys included, is left out.
KEEP = {"PATH", "HOME", "USER", "LOGNAME", "LANG", "TMPDIR", "SYSTEMROOT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "COMSPEC", "PATHEXT",
        "TEMP", "TMP", "SYSTEMDRIVE", "WINDIR", "HOMEDRIVE", "HOMEPATH", "PROGRAMFILES", "PROGRAMDATA", "CLAUDE_CODE_GIT_BASH_PATH", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "HTTPS_PROXY", "NODE_EXTRA_CA_CERTS"}


def question(symbols, tried):
    return f"""You suggest trading ideas. You do not judge them: separate code does that, and every idea you suggest makes the test harder for all later ones. So fewer is better, and "NOTHING" is a good answer.

Stocks you may use: {", ".join(symbols)}

Rules you may use (nothing else exists):
- momentum_N_1: hold if the price is above where it was N days ago, short if below. N is 1 to 200.
- cross_F_S_1: hold if the F-day average is above the S-day average, short if below. F is an even number from 2 to 40. S is a multiple of 5 from 45 to 240.
- Ending in _-1 instead of _1 does the opposite.

Already tried, so don't repeat these or anything close to them:
{chr(10).join(tried) or "nothing yet"}

For each idea you must be able to say who loses when it wins, why they keep doing it, and why others haven't already taken the profit. If you can't answer all three, drop the idea.

Answer with at most {MOST} lines and no other text. Each line is exactly:
SYMBOL | rule | who loses | why they keep doing it | why it's still there
If you have nothing good, answer only: NOTHING"""


def ask(text):
    """The AI's answer. Runs with no tools, a bare environment and an empty folder."""
    program = shutil.which(COMMAND[0])  # on Windows this may be claude.cmd
    if not program:
        raise RuntimeError("Claude Code isn't installed on this computer")
    with tempfile.TemporaryDirectory() as empty:
        done = subprocess.run([program, *COMMAND[1:]], input=text, capture_output=True, text=True, encoding="utf-8", timeout=900, cwd=empty,
                              env={k: v for k, v in os.environ.items() if k in KEEP})
    if done.returncode:
        raise RuntimeError(f"the AI stopped with code {done.returncode}. If you haven't signed in to Claude Code on this computer, run `claude` once and do that")
    return done.stdout


def usable(answer, symbols, tried):
    """The lines that follow the format exactly. Whatever else the AI said is dropped."""
    ideas = []
    for line in answer.splitlines():
        parts = [re.sub(r"[^\w .,;:'%$()/+-]", "", p).strip() for p in line.split("|")]
        if len(parts) != 5:
            continue
        symbol, rule, *reasons = parts
        fresh = f"{symbol} {rule}" not in tried and not any(i[:2] == [symbol, rule] for i in ideas)
        if symbol in symbols and rule in MENU and fresh and all(15 <= len(r) <= 400 for r in reasons):
            ideas.append(parts)
    return ideas[:MOST]


def shift(folder, ask=ask, today=None):
    folder = Path(folder)
    rows = Ledger(folder).rows()
    symbols = sorted(s for p in folder.glob("prices_*.csv") if SYMBOL.fullmatch(s := p.stem.removeprefix("prices_")))
    if not symbols:
        raise RuntimeError("no prices yet. Run fetch.py first")
    tried = [f"{r['symbol']} {r['rule']}" for r in rows if r["kind"] == "try"]
    ideas = usable(ask(question(symbols, tried)), symbols, tried)
    lines = [f"Ideas from {today or dt.date.today()}", ""]
    for symbol, rule, who, why, still in ideas:
        lines += [f"{symbol} {rule}", f"  Who loses: {who}", f"  Why they keep doing it: {why}", f"  Why it's still there: {still}", f"  To test it: python referee.py {symbol} {rule}", ""]
    (folder / "ideas.txt").write_text("\n".join(lines if ideas else [*lines, "Nothing today."]) + "\n", encoding="utf-8")
    return ideas


def main(args):
    folder = Path(__file__).parent
    try:
        if args == ["--show"]:
            print(question(["SPY"], [f"{r['symbol']} {r['rule']}" for r in Ledger(folder).rows() if r["kind"] == "try"]))
        elif args:
            return __doc__
        else:
            print(f"{len(shift(folder))} ideas in ideas.txt")
    except (RuntimeError, Broken, OSError, subprocess.TimeoutExpired) as e:
        return f"No ideas tonight: {e if not isinstance(e, subprocess.TimeoutExpired) else 'the AI took too long'}"
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
