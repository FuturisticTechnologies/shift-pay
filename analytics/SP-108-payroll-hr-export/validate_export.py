#!/usr/bin/env python3
"""SP-108 data-analyst check: validate a payroll CSV export against the approved summary.

The export job for SP-108 is not in the repo yet (see epic_check.py). This validator is ready for the
file it will produce. Give it that file, the summary snapshot and the timesheet statuses, and it checks
the rules the BRD sets for the file (section 9):

  * the BRD 9.4 minimum columns are present (labels can be remapped, FR-X9)           -> missing-column
  * the file is UTF-8                                                                  -> encoding-not-utf8
  * one row per employee x shift type (FR-X5, AC-7)                                    -> duplicate-line
  * days x rate = shift subtotal                                                       -> subtotal-arithmetic
  * every line matches the summary month snapshot: days, rate, subtotal, currency      -> line-mismatch
  * only approved timesheets are exported (FR-X2, BR-X4, AC-5)                         -> unapproved-included
  * every approved timesheet with summary lines is exported (completeness)            -> approved-missing
  * total monthly pay = sum of subtotals, per employee                                 -> total-mismatch
  * an employee with more than one currency is not summed into one total (BR-X6a)     -> mixed-currency-total
  * the period is the target month, and every line has an approval date (9.4)          -> period-wrong, approval-date-missing
  * a re-run for the same month gives the same lines (FR-X5)                           -> rerun-differs

Week rows in the summary are ignored by design (SP-125): they are the clipped halves of month rows.
Counting them as well is the double-count this validator exists to catch.

    python validate_export.py --export F --summary S --timesheets T --month 2026-08 [--rerun R] [--json]

Exit: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from collections import defaultdict
from pathlib import Path

TOL = 0.005

# BRD 9.4 minimum columns, keyed by role. The header label is a configuration choice (FR-X9).
BRD_COLUMNS = {
    "employee_name": "Employee name",
    "employee_id": "Employee ID",
    "manager": "Manager",
    "period": "Period",
    "shift_type": "Shift type",
    "days": "Days worked",
    "rate": "Rate",
    "currency": "Currency",
    "subtotal": "Shift subtotal",
    "total": "Total monthly pay",
    "approval_date": "Approval date",
}


def flag(findings, category, where, detail):
    findings.append({"category": category, "where": where, "detail": detail})


def read_text(path, findings, label):
    raw = Path(path).read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        flag(findings, "bom-present", label, "file starts with a UTF-8 byte-order mark; confirm with payroll")
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        flag(findings, "encoding-not-utf8", label, str(exc))
        return None


def read_rows(path, findings, label):
    text = read_text(path, findings, label)
    if text is None:
        return None, None
    reader = csv.DictReader(io.StringIO(text))
    return reader.fieldnames or [], list(reader)


def num(value):
    return float(str(value).strip())


def validate(export, summary, timesheets, month, columns=None, rerun=None):
    columns = columns or BRD_COLUMNS
    findings = []

    fields, rows = read_rows(export, findings, "export")
    if rows is None:
        return findings
    missing = [label for label in columns.values() if label not in fields]
    for label in missing:
        flag(findings, "missing-column", "export header", "required column %r is absent" % label)
    if missing:
        return findings

    c = columns
    _, summary_rows = read_rows(summary, findings, "summary")
    _, ts_rows = read_rows(timesheets, findings, "timesheets")
    if summary_rows is None or ts_rows is None:
        return findings

    approved = {r["employee_id"].strip() for r in ts_rows if r["status"].strip() == "approved"}

    # Oracle: the summary's month rows for the target month, one line per employee x shift type.
    oracle = {}
    for r in summary_rows:
        if r["period_type"].strip() != "month" or not r["period_start"].startswith(month):
            continue
        key = (r["user_id"].strip(), r["shift_type"].strip())
        if key in oracle:
            flag(findings, "summary-duplicate", "summary %s" % (key,), "two month rows for one line")
        oracle[key] = {
            "days": num(r["count"]), "rate": num(r["rate_snapshot"]),
            "subtotal": num(r["amount"]), "currency": r["currency"].strip(),
        }

    lines = defaultdict(list)
    seen = set()
    for i, r in enumerate(rows, start=2):
        where = "line %d" % i
        emp = r[c["employee_id"]].strip()
        shift = r[c["shift_type"]].strip()
        key = (emp, shift)
        if key in seen:
            flag(findings, "duplicate-line", where, "%s / %s appears more than once" % key)
        seen.add(key)

        if r[c["period"]].strip() != month:
            flag(findings, "period-wrong", where, "period %r, expected %r" % (r[c["period"]], month))
        if not r[c["approval_date"]].strip():
            flag(findings, "approval-date-missing", where, "no approval date")
        if emp not in approved:
            flag(findings, "unapproved-included", where, "employee %s is not approved for %s" % (emp, month))

        try:
            days, rate = num(r[c["days"]]), num(r[c["rate"]])
            subtotal, total = num(r[c["subtotal"]]), num(r[c["total"]])
        except ValueError as exc:
            flag(findings, "bad-number", where, str(exc))
            continue

        if abs(days * rate - subtotal) > TOL:
            flag(findings, "subtotal-arithmetic", where,
                 "%g x %g = %g, file says %g" % (days, rate, days * rate, subtotal))

        want = oracle.get(key)
        if want is None:
            flag(findings, "line-extra", where, "no summary month line for %s / %s" % key)
        else:
            if abs(days - want["days"]) > TOL or abs(rate - want["rate"]) > TOL \
                    or abs(subtotal - want["subtotal"]) > TOL or r[c["currency"]].strip() != want["currency"]:
                flag(findings, "line-mismatch", where,
                     "file %g x %g = %g %s; summary %g x %g = %g %s" % (
                         days, rate, subtotal, r[c["currency"]].strip(),
                         want["days"], want["rate"], want["subtotal"], want["currency"]))
        lines[emp].append((subtotal, total, r[c["currency"]].strip()))

    for key in oracle:
        if key[0] in approved and key not in seen:
            flag(findings, "line-missing", "export", "approved line %s / %s is not in the file" % key)
    for emp in approved:
        if any(k[0] == emp for k in oracle) and emp not in lines:
            flag(findings, "approved-missing", "export", "approved employee %s is not in the file" % emp)

    for emp, items in lines.items():
        totals = {t for _, t, _ in items}
        currencies = {cur for _, _, cur in items}
        if len(totals) > 1:
            flag(findings, "total-mismatch", emp, "total monthly pay differs between this employee's lines: %s"
                 % sorted(totals))
            continue
        if len(currencies) > 1:
            flag(findings, "mixed-currency-total", emp,
                 "lines in %s; a single total would add them together (BR-X6a)" % sorted(currencies))
            continue
        total = totals.pop()
        summed = sum(s for s, _, _ in items)
        if abs(total - summed) > TOL:
            flag(findings, "total-mismatch", emp, "total monthly pay %g, sum of subtotals %g" % (total, summed))

    if rerun is not None:
        _, again = read_rows(rerun, findings, "rerun")
        if again is not None:
            def key_of(rr):
                return tuple(sorted(rr.items()))
            if sorted(map(key_of, rows)) != sorted(map(key_of, again)):
                flag(findings, "rerun-differs", "rerun",
                     "re-running %s gives different lines (%d vs %d)" % (month, len(rows), len(again)))
    return findings


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-108 payroll export validator")
    p.add_argument("--export", required=True)
    p.add_argument("--summary", required=True)
    p.add_argument("--timesheets", required=True)
    p.add_argument("--month", required=True, help="target month, YYYY-MM")
    p.add_argument("--rerun", help="a second export for the same month, to check idempotence")
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings = validate(args.export, args.summary, args.timesheets, args.month, rerun=args.rerun)
    except (OSError, ValueError, KeyError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(findings, indent=2))
    else:
        for f in findings:
            print("%-24s %-16s %s" % (f["category"], f["where"], f["detail"]))
        print("findings: %d" % len(findings))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
