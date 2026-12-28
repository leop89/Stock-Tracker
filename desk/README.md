# The desk

An AI suggests trading ideas at night. Plain code tries to knock them down. You make the last call, and only pretend money is ever used.

The design comes from [an article by Ryven](https://x.com/imryven/status/2136170259040133551). The code here was written separately. You can play with a simulator on the [Desk tab](https://leop89.github.io/Stock-Tracker/#tab=desk).

**This can't promise profit.** Its main job is to say no. Trading costs here are a simple guess, borrowing costs for shorting are left out, and real markets change in ways made-up prices don't. It isn't investment advice.

## Set it up (about 15 minutes)

You need a free [Alpaca](https://alpaca.markets) account. Alpaca's own software kit isn't needed.

**First, make a paper key.** In the Alpaca dashboard, switch to **Paper**, find **API Keys** and press **Generate New Keys**. Paper keys usually start with `PK`. Never paste them into a chat, a file or GitHub.

### On a Windows PC

The quick way: download [`install.cmd`](install.cmd) and double-click it. It does everything below except the last step. To do it by hand:

1. Press Start, type `cmd`, and open **Command Prompt**. Paste this, and say yes if Windows asks:

   ```
   winget install -e --id Python.Python.3.13
   winget install -e --id Git.Git
   ```
2. Close that window and open a new Command Prompt. Paste:

   ```
   cd %USERPROFILE%
   git clone --depth 1 https://github.com/leop89/Stock-Tracker
   cd Stock-Tracker\desk
   setup
   ```
3. Paste your paper key and secret when it asks. They're encrypted for your Windows account. It should end with "Connected".
4. Get some prices: `desk fetch.py SPY`
5. For the night ideas, install [Claude Code](https://code.claude.com/docs), run `claude` once and sign in.

Next time, open Command Prompt and type `cd %USERPROFILE%\Stock-Tracker\desk` first. In PowerShell, type `.\desk` instead of `desk`.

### On a Mac

You also need [Python](https://www.python.org/downloads/) 3.12 or newer, and [Claude Code](https://code.claude.com/docs) for the night ideas.

**1. Get the desk.** In Terminal:

```
cd ~
git clone https://github.com/leop89/Stock-Tracker
cd Stock-Tracker/desk
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

**2. Save the key in your Mac's Keychain.** Each command asks for the value and hides it as you type:

```
security add-generic-password -a "$USER" -s alpaca-key -w
security add-generic-password -a "$USER" -s alpaca-secret -w
```

**3. Add a shortcut** that hands the keys to the desk and nothing else. Paste this whole block once, then open a new Terminal window:

```
cat >> ~/.zshrc <<'END'
desk() { ( cd ~/Stock-Tracker/desk && ALPACA_KEY="$(security find-generic-password -s alpaca-key -w)" ALPACA_SECRET="$(security find-generic-password -s alpaca-secret -w)" .venv/bin/python "$@" ) }
END
```

**4. Check it works:** `desk alpaca.py` should say "Connected". Then get some prices: `desk fetch.py SPY`

**5. For the night ideas,** run `claude` once and sign in.

## Each day

| When | What | Command |
| --- | --- | --- |
| Evening, once a week or so | Refresh prices | `desk fetch.py SPY` |
| Night | The AI writes up to three ideas to `ideas.txt` | `desk night.py` |
| Morning | Read the ideas. Test one only if its reasons convince you | `desk referee.py SPY momentum_5_1` |
| If it says PAPER TRADE IT | Place a paper order: shares, buy price, stop price | `desk order.py SPY 10 500.00 490.00` |
| Any time | Stop everything | make a file called `KILL` in this folder |

To run the night shift by itself on weekdays at 2am, on Mac or Linux use `crontab -e` and add `0 2 * * 1-5 cd ~/Stock-Tracker/desk && PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH" .venv/bin/python night.py >> night.log 2>&1`. On Windows, type this in the desk folder instead: `schtasks /create /tn "Desk night" /tr "\"%CD%\desk.cmd\" night.py" /sc weekly /d MON,TUE,WED,THU,FRI /st 02:00`. The computer has to be on and awake. If `night.log` says it can't sign in, run `desk night.py` yourself in the morning instead. It uses your own Claude plan.

`order.py` only buys. It doesn't sell for you, apart from the stop, and it can't short. You watch the position and decide when to close it in Alpaca.

## What each file does

| File | Job |
| --- | --- |
| `market.py` | Makes up prices, with or without a hidden pattern |
| `zoo.py` | The menu of 2,000 rules. The AI can only pick a name from it |
| `judge.py` | Is a result better than luck, given how many ideas were tried? |
| `experiment.py` | Runs a whole search on a made-up market |
| `ledger.py` | The record of every try. Notices if anything in it was changed |
| `referee.py` | Counts tries, keeps the last 30% of days sealed, gives each idea one look |
| `gate.py` | The money limits and the KILL switch |
| `alpaca.py`, `fetch.py`, `order.py` | Prices and paper orders |
| `night.py` | Asks the AI for ideas and checks its answer |
| `parity.py` | Keeps the website's simulator in step with this code |

## Tests that can fail

Every file has a `test_*.py`. It checks the file, then checks versions broken on purpose, and each broken version has to be caught. Run one with `python test_gate.py`, or all of them:

`for t in test_*.py; do python $t || break; done`

They also run on GitHub after every change. They need no account and never place an order.

## Where this is stricter than the article

- **The AI gets no tools at all.** The article limits which files it can write. Here it only returns text, never sees your keys, and `night.py` writes the file.
- **The seal is a date.** New prices can't quietly unseal old days, and a small price revision can't buy a second look.
- **The record notices tampering.** It can't stop someone who rewrites both of its files, so keep the AI out of this folder.
- **The gate refuses broken numbers.** "Not a number" slips past ordinary comparisons.
- **No approval, no order.** `order.py` only accepts stocks where the referee has approved an idea.
- **It never sends an order twice.** If Alpaca doesn't answer, it says so and leaves the checking to you.

## Before you think about real money

The article's own list: the referee said yes, the idea lasted at least 30 days on paper, paper results look like the test, and you can say in one sentence who loses when you win. This code can't trade real money, on purpose.
