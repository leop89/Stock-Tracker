"""trials.csv: the record of every idea tried. Rows are only ever added.

Each row carries a fingerprint of the row before it, and trials.lock holds the last one. Editing,
removing or reordering anything breaks the chain, and the desk refuses to run. This catches mistakes
and meddling by anything that can't also rewrite both files, so keep the AI away from this folder.
"""
import csv
import hashlib
import os
from pathlib import Path

FIELDS = ["n", "kind", "when", "symbol", "rule", "fingerprint", "note", "chain"]
START = "start"


class Broken(Exception):
    """The record has been changed. Nothing may run until a person has looked."""


def link(before, row):
    return hashlib.sha256("|".join([before, *(str(row[f]) for f in FIELDS[:-1])]).encode()).hexdigest()


class Ledger:
    def __init__(self, folder="."):
        self.file, self.lock = Path(folder, "trials.csv"), Path(folder, "trials.lock")

    def rows(self):
        """Every row, or Broken if any was changed."""
        if not self.file.exists() and not self.lock.exists():
            return []
        if not self.file.exists() or not self.lock.exists():
            raise Broken("trials.csv or trials.lock is missing")
        with open(self.file, newline="", encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        before = START
        for i, row in enumerate(rows, 1):
            if set(row) != set(FIELDS) or None in row.values() or row["n"] != str(i) or row["chain"] != link(before, row):
                raise Broken(f"row {i} of trials.csv was changed")
            before = row["chain"]
        if self.lock.read_text(encoding="utf-8").strip() != f"{len(rows)} {before}":
            raise Broken("rows were added to or removed from the end of trials.csv")
        return rows

    def add(self, kind, when, symbol, rule="", fingerprint="", note=""):
        rows = self.rows()
        row = dict(n=len(rows) + 1, kind=kind, when=when, symbol=symbol, rule=rule, fingerprint=fingerprint, note=note)
        row["chain"] = link(rows[-1]["chain"] if rows else START, row)
        with open(self.file, "a", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, FIELDS)
            if not rows:
                writer.writeheader()
            writer.writerow(row)
            f.flush()
            os.fsync(f.fileno())
        self.lock.write_text(f"{row['n']} {row['chain']}\n", encoding="utf-8")
