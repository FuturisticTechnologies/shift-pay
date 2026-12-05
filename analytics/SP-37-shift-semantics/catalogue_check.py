"""SP-37 analyst check: shift semantics live in catalogue columns, keyed by sys_id.

The shift-type catalogue is x_1995110_shift_0_shift_type. The rules read only the
semantic columns (oc_role, allow_weekday, allow_weekend_holiday, day_category), so
the name is cosmetic. This script checks that from the data:

  1. Every active shift type has valid semantics, and exactly one consumes_co row
     when CO is enabled (the configError rules, recomputed here).
  2. A rename changed no semantics. Given an earlier export with --before, every
     sys_id must carry the same semantic columns. Names are ignored.
  3. Optional, one time: --backfill-check confirms the migration wrote the intended
     semantics for the names the backfill script knew. Names are used here on
     purpose, because that migration matched by name; nothing else may.

Usage:

    python analytics/SP-37-shift-semantics/catalogue_check.py catalogue.csv
    python analytics/SP-37-shift-semantics/catalogue_check.py after.csv --before before.csv
    python analytics/SP-37-shift-semantics/catalogue_check.py catalogue.csv --backfill-check

Export columns: sys_id, name, active, oc_role, allow_weekday, allow_weekend_holiday,
day_category, rate, currency. Extra columns are ignored.

Exit status is 0 when there are no findings and 1 otherwise. Standard library only.
"""
import argparse
import csv
import sys
from collections import Counter

SEMANTIC_FIELDS = ("oc_role", "allow_weekday", "allow_weekend_holiday", "day_category")
OC_ROLES = ("none", "grants_co", "consumes_co")
DAY_CATEGORIES = ("regular", "off", "holiday")

# The backfill script's intended semantics, by name. Used only by --backfill-check.
BACKFILL_INTENT = {
    "UK": ("none", True, False, "regular"),
    "US": ("none", True, False, "regular"),
    "L": ("none", True, True, "off"),
    "Not Eligible": ("none", True, True, "off"),
    "OC": ("none", False, True, "holiday"),
    "CO": ("consumes_co", True, False, "holiday"),
    "OC + CO": ("grants_co", False, True, "holiday"),
    "OC + UK + CO": ("grants_co", False, True, "holiday"),
}

BAD_DAY_CATEGORY = "bad-day-category"
BAD_OC_ROLE = "bad-oc-role"
BAD_BOOLEAN = "bad-boolean"
CO_ROLE_COUNT = "co-role-count"
NO_CURRENCY = "no-currency"
SEMANTICS_CHANGED = "semantics-changed"
ROW_ADDED = "row-added"
ROW_REMOVED = "row-removed"
BACKFILL_MISMATCH = "backfill-mismatch"


def is_active(row):
    return (row.get("active") or "").strip().lower() in ("true", "1", "yes")


def as_bool(value):
    """True/False for a boolean column, or None when it is not clearly one."""
    text = (value or "").strip().lower()
    if text in ("true", "1", "yes"):
        return True
    if text in ("false", "0", "no"):
        return False
    return None


def semantics(row):
    """The semantic columns as a comparable tuple. Names and descriptions are not in it."""
    return (
        (row.get("oc_role") or "").strip() or "none",
        as_bool(row.get("allow_weekday")),
        as_bool(row.get("allow_weekend_holiday")),
        (row.get("day_category") or "").strip(),
    )


def row_findings(row, co_enabled=True):
    """Findings for one active row, judged on its own."""
    findings = []
    oc_role, weekday, weekend, category = semantics(row)

    if category not in DAY_CATEGORIES:
        findings.append((BAD_DAY_CATEGORY, "day_category=%r" % category))
    if oc_role not in OC_ROLES:
        findings.append((BAD_OC_ROLE, "oc_role=%r" % oc_role))
    if weekday is None or weekend is None:
        findings.append((BAD_BOOLEAN, "allow_weekday=%r allow_weekend_holiday=%r"
                         % (row.get("allow_weekday"), row.get("allow_weekend_holiday"))))

    try:
        rate = float((row.get("rate") or "0").strip() or 0)
    except ValueError:
        rate = 0.0
    if rate > 0 and not (row.get("currency") or "").strip():
        findings.append((NO_CURRENCY, "paid shift type has no currency; no currency is assumed"))
    return findings


def check_catalogue(rows, co_enabled=True):
    """Check the active rows of one export. Returns (findings, summary)."""
    findings = []
    consumers = []
    by_role = Counter()
    by_category = Counter()
    active_rows = []

    for index, row in enumerate(rows, start=1):
        if not is_active(row):
            continue
        active_rows.append(row)
        for code, detail in row_findings(row, co_enabled):
            findings.append({"line": index, "code": code, "detail": detail})
        oc_role, _, _, category = semantics(row)
        by_role[oc_role] += 1
        by_category[category] += 1
        if oc_role == "consumes_co":
            consumers.append(row.get("name") or row.get("sys_id") or "?")

    if co_enabled and len(consumers) != 1:
        findings.append({"line": 0, "code": CO_ROLE_COUNT,
                         "detail": "CO is enabled but %d shift types have consumes_co: %s"
                                   % (len(consumers), ", ".join(consumers) or "none")})

    summary = {
        "active": len(active_rows),
        "by_oc_role": dict(by_role),
        "by_day_category": dict(by_category),
    }
    return findings, summary


def compare_before(before_rows, after_rows):
    """Did a rename change any semantics? Keyed by sys_id, names ignored."""
    findings = []
    before = {r["sys_id"]: r for r in before_rows if (r.get("sys_id") or "").strip()}
    after = {r["sys_id"]: r for r in after_rows if (r.get("sys_id") or "").strip()}

    for sys_id in sorted(set(before) | set(after)):
        if sys_id not in after:
            findings.append({"line": 0, "code": ROW_REMOVED, "detail": sys_id})
            continue
        if sys_id not in before:
            findings.append({"line": 0, "code": ROW_ADDED, "detail": sys_id})
            continue
        old, new = semantics(before[sys_id]), semantics(after[sys_id])
        if old != new:
            findings.append({"line": 0, "code": SEMANTICS_CHANGED,
                             "detail": "%s (%s): %s -> %s"
                                       % (sys_id, after[sys_id].get("name", ""), old, new)})
    return findings


def check_backfill(rows):
    """Did the one-time backfill write the intended semantics? Matched by name, on purpose."""
    findings = []
    unknown = []
    for index, row in enumerate(rows, start=1):
        if not is_active(row):
            continue
        name = (row.get("name") or "").strip()
        if name not in BACKFILL_INTENT:
            unknown.append(name)
            continue
        expected = BACKFILL_INTENT[name]
        actual = semantics(row)
        if actual != expected:
            findings.append({"line": index, "code": BACKFILL_MISMATCH,
                             "detail": "%s: expected %s, found %s" % (name, expected, actual)})
    return findings, unknown


def load(path):
    with open(path, newline="", encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def format_report(findings, summary, unknown_names):
    lines = ["Active shift types: %d" % summary["active"]]
    lines.append("By oc_role: " + ", ".join("%s=%d" % kv for kv in sorted(summary["by_oc_role"].items())))
    lines.append("By day_category: " + ", ".join("%s=%d" % kv for kv in sorted(summary["by_day_category"].items())))
    lines.append("Rows with findings: %d" % len({f["line"] for f in findings if f["line"]}))
    if unknown_names:
        lines.append("Names not in the backfill map (not a finding): " + ", ".join(sorted(unknown_names)))
    if findings:
        lines.append("")
        lines.append("Findings:")
        for f in findings:
            where = "line %d" % f["line"] if f["line"] else "-"
            lines.append("  %-8s %-20s %s" % (where, f["code"], f["detail"]))
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check SP-37 shift-semantics catalogue exports.")
    parser.add_argument("catalogue", help="CSV export of x_1995110_shift_0_shift_type")
    parser.add_argument("--before", help="an earlier export, to prove a rename changed no semantics")
    parser.add_argument("--backfill-check", action="store_true", help="check the one-time backfill's intended values")
    parser.add_argument("--co-disabled", action="store_true", help="CO entitlement is off; skip the consumes_co count")
    args = parser.parse_args(argv)

    rows = load(args.catalogue)
    findings, summary = check_catalogue(rows, co_enabled=not args.co_disabled)

    unknown = []
    if args.before:
        findings += compare_before(load(args.before), rows)
    if args.backfill_check:
        backfill_findings, unknown = check_backfill(rows)
        findings += backfill_findings

    print(format_report(findings, summary, unknown))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
