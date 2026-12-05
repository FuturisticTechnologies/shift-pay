#!/usr/bin/env python3
"""SP-45 data-analyst check: monthly cost by shift type and by manager, with a day-level drill-through.

Two parts, both stdlib only.

1. The template (Power BI/ShiftPay-Reports.pbit): are the two report pages and the drill-through
   page there, is the drill-through really a drill-through, and can a manager be reached from a
   person's cost without an inactive relationship?
2. Exports (optional): month cost rows, the user directory, and the day detail. These check that
   the cost by shift type and the cost by manager each partition the month total, that no row is
   dropped, and that the day detail the drill-through shows agrees with the month count.

    python cost_check.py                                    # template only
    python cost_check.py --cost cost.csv --directory dir.csv --days days.csv

Exit code: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import csv
import datetime
import json
import sys
import zipfile
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TEMPLATE = ROOT / "Power BI" / "ShiftPay-Reports.pbit"

PAGE_BY_SHIFT = "Monthly cost by shift type"
PAGE_BY_MANAGER = "Monthly cost by manager"
PAGE_DRILL = "Employee month detail"
REQUIRED_PAGES = {PAGE_BY_SHIFT: "page", PAGE_BY_MANAGER: "page", PAGE_DRILL: "drillthrough"}
UNASSIGNED = "Unassigned"
UNKNOWN_USER = "Unknown user"
COST_COLUMNS = ("u_user", "u_period_type", "u_year", "u_month", "u_shift_type", "u_count",
                "u_rate_snapshot", "u_amount", "u_currency")
DIRECTORY_COLUMNS = ("sys_id", "name", "manager")
DAY_COLUMNS = ("u_user", "u_date", "u_shift_type")


def flag(findings, category, where, detail):
    findings.append({"category": category, "where": where, "detail": detail})


def read_csv(path, required, label):
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        missing = [c for c in required if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError("%s (%s) lacks columns %s" % (path, label, missing))
        return list(reader)


def number(value, where):
    try:
        return Decimal((value or "0").strip() or "0")
    except InvalidOperation:
        raise ValueError("%s: not a number: %r" % (where, value))


# ---- part 1: the template ---------------------------------------------------------------

def check_template(template, findings):
    with zipfile.ZipFile(template) as zf:
        model = json.loads(zf.read("DataModelSchema").decode("utf-16"))["model"]
        layout = json.loads(zf.read("Report/Layout").decode("utf-16"))
    sections = {s.get("displayName"): s for s in layout.get("sections", [])}
    for page, kind in REQUIRED_PAGES.items():
        section = sections.get(page)
        if section is None:
            flag(findings, "page-missing", page, "the template has no page with this name")
            continue
        if kind == "drillthrough" and "drillthrough" not in json.dumps(section).lower():
            flag(findings, "not-a-drillthrough", page,
                 "the page exists but is not set up as a drill-through target")

    relationships = model.get("relationships", [])
    manager_linked = any(r.get("fromColumn") == "manager" or r.get("toColumn") == "manager"
                         for r in relationships)
    manager_table = any("manager" in t["name"].lower() for t in model["tables"])
    if not (manager_linked or manager_table):
        flag(findings, "manager-not-modelled", "DimUser[manager]",
             "DimUser[manager] is fetched but no relationship or manager table uses it, so cost cannot be grouped by manager")


# ---- part 2: the exports ------------------------------------------------------------------

def check_directory(directory_rows, findings):
    directory = {}
    for r in directory_rows:
        sid = (r.get("sys_id") or "").strip()
        if not sid:
            flag(findings, "directory-blank-id", "(blank)", "a directory row has no sys_id")
            continue
        if sid in directory:
            flag(findings, "directory-duplicate", sid, "sys_id appears more than once")
        directory[sid] = r
    for sid, r in directory.items():
        mgr = (r.get("manager") or "").strip()
        if mgr and mgr == sid:
            flag(findings, "self-managed", sid, "%s is their own manager" % (r.get("name") or sid))
        elif mgr and mgr not in directory:
            flag(findings, "manager-not-in-directory", sid,
                 "%s's manager %s is not in the directory, so their cost cannot roll up" % (sid, mgr))
    return directory


def reconcile_cost(cost_rows, directory, findings):
    """Partition the month total by shift type and by manager, and check nothing is dropped."""
    by_shift = defaultdict(lambda: defaultdict(Decimal))
    by_manager = defaultdict(lambda: defaultdict(Decimal))
    totals = defaultdict(Decimal)
    counts = defaultdict(int)
    notes = []
    for i, r in enumerate(cost_rows, start=2):
        where = "cost line %d" % i
        if (r.get("u_period_type") or "").strip() != "month":
            flag(findings, "non-month-row", where,
                 "u_period_type %r; the cost pages must sum month rows only (SP-44)" % r.get("u_period_type"))
            continue
        period = "%s-%02d" % (r.get("u_year"), int(r.get("u_month") or 0))
        cur = (r.get("u_currency") or "").strip() or "(blank)"
        amount = number(r.get("u_amount"), where)
        key = (period, cur)
        totals[key] += amount
        counts[key] += 1

        shift = (r.get("u_shift_type") or "").strip()
        if not shift:
            flag(findings, "blank-shift-type", where, "a cost row has no shift type; it would fall into (Blank)")
            shift_label = "(Blank)"
        else:
            shift_label = shift
        by_shift[key][shift_label] += amount

        user = (r.get("u_user") or "").strip()
        if user not in directory:
            flag(findings, "user-not-in-directory", where,
                 "%s is not in the directory; their cost is shown under %s" % (user or "(blank)", UNKNOWN_USER))
            bucket = UNKNOWN_USER
        else:
            mgr = (directory[user].get("manager") or "").strip()
            if not mgr:
                bucket = UNASSIGNED
                notes.append("%s %s: %s has no manager, so %s is shown under %s"
                             % (period, cur, directory[user].get("name") or user, amount, UNASSIGNED))
            elif mgr not in directory:
                bucket = "Unknown manager (%s)" % mgr
            else:
                bucket = directory[mgr].get("name") or mgr
        by_manager[key][bucket] += amount

    for key, total in sorted(totals.items()):
        if sum(by_shift[key].values()) != total:
            flag(findings, "shift-total-mismatch", "%s %s" % key,
                 "shift types sum to %s; month total is %s" % (sum(by_shift[key].values()), total))
        if sum(by_manager[key].values()) != total:
            flag(findings, "manager-total-mismatch", "%s %s" % key,
                 "managers sum to %s; month total is %s" % (sum(by_manager[key].values()), total))
    return totals, by_shift, by_manager, counts, notes


def reconcile_days(day_rows, cost_rows, findings):
    """The day detail the drill-through shows must agree with the month count per user, month and shift."""
    days = defaultdict(int)
    for i, r in enumerate(day_rows, start=2):
        where = "day line %d" % i
        raw = (r.get("u_date") or "").strip()
        try:
            day = datetime.date.fromisoformat(raw)
        except ValueError:
            flag(findings, "bad-date", where, "%r is not a YYYY-MM-DD date" % raw)
            continue
        shift = (r.get("u_shift_type") or "").strip()
        days[((r.get("u_user") or "").strip(), "%04d-%02d" % (day.year, day.month), shift)] += 1

    summary = defaultdict(int)
    for r in cost_rows:
        if (r.get("u_period_type") or "").strip() != "month":
            continue
        period = "%s-%02d" % (r.get("u_year"), int(r.get("u_month") or 0))
        key = ((r.get("u_user") or "").strip(), period, (r.get("u_shift_type") or "").strip())
        summary[key] += int(number(r.get("u_count"), "count"))

    for key in sorted(set(days) | set(summary)):
        where = "%s %s %s" % key
        shown, expected = days.get(key, 0), summary.get(key, 0)
        if key not in summary and shown:
            flag(findings, "days-without-summary", where,
                 "%d day rows, but no month row to explain them" % shown)
        elif key in summary and not shown:
            flag(findings, "summary-without-days", where,
                 "month count is %d, but the drill-through has no day rows for it" % expected)
        elif shown != expected:
            flag(findings, "day-count-mismatch", where,
                 "drill-through shows %d days; the month cost counts %d shifts" % (shown, expected))


def run(template, cost=None, directory=None, days=None):
    findings = []
    check_template(template, findings)
    result = None
    if cost is not None:
        if directory is None:
            raise ValueError("--cost needs --directory")
        cost_rows = read_csv(cost, COST_COLUMNS, "cost")
        dir_rows = read_csv(directory, DIRECTORY_COLUMNS, "directory")
        dir_map = check_directory(dir_rows, findings)
        result = reconcile_cost(cost_rows, dir_map, findings)
        if days is not None:
            day_rows = read_csv(days, DAY_COLUMNS, "days")
            reconcile_days(day_rows, cost_rows, findings)
    elif days is not None:
        raise ValueError("--days needs --cost and --directory")
    return findings, result


def print_tables(result):
    totals, by_shift, by_manager, counts, notes = result
    for key in sorted(totals):
        period, cur = key
        print("%s %s: total %s over %d rows" % (period, cur, totals[key], counts[key]))
        print("  by shift type:")
        for name, amount in sorted(by_shift[key].items(), key=lambda kv: -kv[1]):
            print("    %-20s %12s" % (name, amount))
        print("  by manager:")
        for name, amount in sorted(by_manager[key].items(), key=lambda kv: -kv[1]):
            print("    %-20s %12s" % (name, amount))
    for note in notes:
        print("note: " + note)


def main(argv=None):
    p = argparse.ArgumentParser(description="SP-45 monthly cost check")
    p.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    p.add_argument("--cost", help="month cost export (see sample/)")
    p.add_argument("--directory", help="user directory export: sys_id, name, manager")
    p.add_argument("--days", help="day detail export: u_user, u_date, u_shift_type")
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, result = run(args.template, args.cost, args.directory, args.days)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps({"findings": findings}, indent=2))
    else:
        if result is not None:
            print_tables(result)
        for f in findings:
            print("%-24s %-28s %s" % (f["category"], f["where"], f["detail"]))
        print("findings: %d" % len(findings))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
