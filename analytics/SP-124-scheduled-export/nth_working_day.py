#!/usr/bin/env python3
"""SP-124 data-analyst check: the date the scheduled export runs (FR-X1, BR-X7, BR-X8).

A working day is Monday to Friday that is not a holiday. The export for period P (YYYY-MM) runs on the
Nth working day of the month after P. N defaults to 3 (BR-X8, "default the 3rd"). The export covers the
prior month's approved timesheets (BR-X7); this module only computes the run date, not the export.

    python nth_working_day.py --period 2026-11 [--n 3] [--holidays sample/holidays-sample.csv]

Exit: 0 date printed, 2 bad input.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import re
import sys
from pathlib import Path

DEFAULT_N = 3


PERIOD_RX = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")


def parse_period(text):
    """'2026-11' -> (2026, 11). Rejects anything else, including '26-11' and '2026-1-1'."""
    m = PERIOD_RX.match(text or "")
    if not m:
        raise ValueError("period must be YYYY-MM, got %r" % (text,))
    return int(m.group(1)), int(m.group(2))


def next_month(year, month):
    return (year + 1, 1) if month == 12 else (year, month + 1)


def is_working_day(day, holidays):
    return day.weekday() < 5 and day not in holidays


def nth_working_day(year, month, n, holidays=frozenset()):
    """The Nth working day of year-month. Raises ValueError if the month has fewer than N."""
    if n < 1:
        raise ValueError("N must be at least 1, got %d" % n)
    count = 0
    day = dt.date(year, month, 1)
    while day.month == month:
        if is_working_day(day, holidays):
            count += 1
            if count == n:
                return day
        day += dt.timedelta(days=1)
    raise ValueError("%04d-%02d has only %d working days, cannot reach day %d" % (year, month, count, n))


def run_date_for_period(period, n=DEFAULT_N, holidays=frozenset()):
    """The date the export for `period` runs: the Nth working day of the following month."""
    y, m = parse_period(period)
    ny, nm = next_month(y, m)
    return nth_working_day(ny, nm, n, holidays)


def load_holidays(path):
    """A set of dates from a CSV with a 'date' column (YYYY-MM-DD). Bad rows raise ValueError."""
    found = set()
    with open(path, newline="", encoding="utf-8") as fh:
        for i, row in enumerate(csv.DictReader(fh), start=2):
            text = (row.get("date") or "").strip()
            try:
                found.add(dt.date.fromisoformat(text))
            except ValueError:
                raise ValueError("line %d: holiday date %r is not YYYY-MM-DD" % (i, text))
    return found


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-124 scheduled export run date")
    p.add_argument("--period", required=True, help="the month being exported, YYYY-MM")
    p.add_argument("--n", type=int, default=DEFAULT_N, help="which working day (default 3)")
    p.add_argument("--holidays", help="CSV with a 'date' column; omit for no holidays")
    args = p.parse_args(argv)
    try:
        holidays = load_holidays(args.holidays) if args.holidays else frozenset()
        run = run_date_for_period(args.period, args.n, holidays)
    except (OSError, ValueError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    print(run.isoformat())
    return 0


if __name__ == "__main__":
    sys.exit(main())
