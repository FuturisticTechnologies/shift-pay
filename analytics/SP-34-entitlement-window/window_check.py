"""SP-34 data-quality checks for the CO entitlement window.

The entitlement table is x_1995110_shift_0_shift_co_entitlement. Each row is one
grant (an OC shift that opens a window) and, once used, the CO that consumed it.
An analyst exports the table (list view CSV or the Table API) and runs this
script to answer:

  1. Does every stored window run for exactly seven WEEKDAYS after its OC date?
  2. Is every consumed window used on a weekday, inside its window, after its OC day?
  3. Are the link fields consistent, and are there duplicate grants?

The window length is recomputed here, in Python, from the calendar. It does not
trust the stored u_oc_window_end, and it does not reuse the widget's arithmetic,
so a disagreement between the two is a finding rather than something to hide.

Usage:

    python analytics/SP-34-entitlement-window/window_check.py export.csv
    python analytics/SP-34-entitlement-window/window_check.py export.csv --as-of 2026-12-03

Exit status is 0 when every row passes and 1 when any row has a finding.
Standard library only.

Columns (field names without the u_ prefix on the new fields, as the repo
convention requires): u_user, oc_date, u_oc_window_end, u_oc_entry, u_co_entry,
u_co_date. Extra columns such as sys_id are ignored.
"""
import argparse
import csv
import sys
from collections import Counter
from datetime import date, datetime, timedelta

WINDOW_WEEKDAYS = 7

MISSING_FIELD = "missing-field"
BAD_DATE = "bad-date"
WRONG_WINDOW_LENGTH = "wrong-window-length"
CALENDAR_DAY_WINDOW = "calendar-day-window"
CO_NOT_AFTER_OC = "co-not-after-oc"
CO_AFTER_WINDOW = "co-after-window"
CO_ON_WEEKEND = "co-on-weekend"
HALF_LINKED = "half-linked"
DUPLICATE_WINDOW = "duplicate-window"


def parse_date(value):
    """Return a date for a YYYY-MM-DD string, or None."""
    try:
        return datetime.strptime((value or "").strip(), "%Y-%m-%d").date()
    except ValueError:
        return None


def add_weekdays(start, count):
    """The date `count` weekdays after `start`, skipping Saturdays and Sundays.

    Written independently of ShiftPayEntitlements._nthWeekdayAfter on purpose:
    two implementations that agree are evidence; one that is simply reused is not.
    """
    current = start
    remaining = count
    while remaining > 0:
        current += timedelta(days=1)
        if current.weekday() < 5:
            remaining -= 1
    return current


def row_findings(row):
    """Findings for one entitlement row, judged on its own."""
    findings = []

    user = (row.get("u_user") or "").strip()
    if not user:
        findings.append((MISSING_FIELD, "u_user"))

    oc_text = (row.get("oc_date") or "").strip()
    oc = parse_date(oc_text)
    if oc is None:
        findings.append((BAD_DATE, "oc_date=%r" % oc_text))
        return findings

    end_text = (row.get("u_oc_window_end") or "").strip()
    end = parse_date(end_text)
    if end is None:
        findings.append((BAD_DATE, "u_oc_window_end=%r" % end_text))
    else:
        expected = add_weekdays(oc, WINDOW_WEEKDAYS)
        if end != expected:
            if end == oc + timedelta(days=WINDOW_WEEKDAYS):
                findings.append((CALENDAR_DAY_WINDOW,
                                 "ends %s, seven calendar days after %s; expected %s"
                                 % (end, oc, expected)))
            else:
                findings.append((WRONG_WINDOW_LENGTH,
                                 "ends %s; expected %s (7 weekdays after %s)" % (end, expected, oc)))

    entry = (row.get("u_oc_entry") or "").strip()
    co_entry = (row.get("u_co_entry") or "").strip()
    co_text = (row.get("u_co_date") or "").strip()

    # A consumption needs both its date and the CO entry it points at, or neither.
    if bool(co_entry) != bool(co_text):
        findings.append((HALF_LINKED, "u_co_entry=%r u_co_date=%r" % (co_entry, co_text)))

    if co_text:
        co = parse_date(co_text)
        if co is None:
            findings.append((BAD_DATE, "u_co_date=%r" % co_text))
        else:
            if co <= oc:
                findings.append((CO_NOT_AFTER_OC, "CO %s is not after OC %s" % (co, oc)))
            if end is not None and co > end:
                findings.append((CO_AFTER_WINDOW, "CO %s is after window end %s" % (co, end)))
            if co.weekday() >= 5:
                findings.append((CO_ON_WEEKEND, "CO %s is a %s" % (co, co.strftime("%A"))))

    return findings


def check_rows(rows, as_of=None):
    """Check every row. Returns (findings, summary).

    findings: dicts with line (1-based data row), code and detail.
    summary: counts an analyst reads first, including open windows that have
    already expired unused when as_of is given.
    """
    findings = []
    seen = Counter()
    open_by_user = Counter()
    consumed = 0
    expired_unused = 0

    for index, row in enumerate(rows, start=1):
        for code, detail in row_findings(row):
            findings.append({"line": index, "code": code, "detail": detail})

        user = (row.get("u_user") or "").strip()
        oc_text = (row.get("oc_date") or "").strip()
        if user and oc_text:
            seen[(user, oc_text)] += 1
            if seen[(user, oc_text)] == 2:
                findings.append({"line": index, "code": DUPLICATE_WINDOW,
                                 "detail": "%s granted on %s more than once" % (user, oc_text)})

        co_text = (row.get("u_co_date") or "").strip()
        end = parse_date(row.get("u_oc_window_end"))
        if co_text:
            consumed += 1
        else:
            open_by_user[user or "(unknown)"] += 1
            if as_of is not None and end is not None and end < as_of:
                expired_unused += 1

    summary = {
        "rows": len(rows),
        "rows_with_findings": len({f["line"] for f in findings}),
        "findings_by_code": dict(Counter(f["code"] for f in findings)),
        "consumed": consumed,
        "open": sum(open_by_user.values()),
        "open_by_user": dict(open_by_user.most_common()),
        "expired_unused": expired_unused if as_of is not None else None,
    }
    return findings, summary


def load_rows(path):
    with open(path, newline="", encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def format_report(findings, summary):
    lines = ["Entitlement rows checked: %d" % summary["rows"],
             "Rows with findings: %d" % summary["rows_with_findings"],
             "Consumed by a CO: %d" % summary["consumed"],
             "Open (unconsumed): %d" % summary["open"]]
    if summary["expired_unused"] is not None:
        lines.append("Open but already expired: %d" % summary["expired_unused"])

    if summary["findings_by_code"]:
        lines.append("")
        lines.append("Findings by code:")
        for code, count in sorted(summary["findings_by_code"].items()):
            lines.append("  %-20s %d" % (code, count))
        lines.append("")
        lines.append("Findings:")
        for finding in findings:
            lines.append("  line %d  %-20s %s" % (finding["line"], finding["code"], finding["detail"]))

    if summary["open_by_user"]:
        lines.append("")
        lines.append("Open windows by employee:")
        for user, count in summary["open_by_user"].items():
            lines.append("  %-30s %d" % (user, count))
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check a SP-34 entitlement-table export.")
    parser.add_argument("export", help="CSV export of x_1995110_shift_0_shift_co_entitlement")
    parser.add_argument("--as-of", help="YYYY-MM-DD; counts open windows that expired before this date")
    args = parser.parse_args(argv)

    as_of = None
    if args.as_of:
        as_of = parse_date(args.as_of)
        if as_of is None:
            parser.error("--as-of must be YYYY-MM-DD")

    findings, summary = check_rows(load_rows(args.export), as_of=as_of)
    print(format_report(findings, summary))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
