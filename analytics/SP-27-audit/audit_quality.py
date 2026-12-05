"""SP-27 / SP-29 data-quality checks for the manager day-correction audit.

The audit table is x_1995110_shift_0_shift_day_change. Every manager correction
writes one row to it. An analyst exports that table (Table API or the list
view's CSV download) and runs this script over the export to answer two
questions:

  1. Is every row complete and internally consistent? (the SP-29 audit row)
  2. Who is correcting whose days, how often, and with what reasons?

Usage:

    python analytics/SP-27-audit/audit_quality.py export.csv
    python analytics/SP-27-audit/audit_quality.py export.csv --since 2026-10-01

Exit status is 0 when every row passes and 1 when any row has an issue, so the
script can sit in a scheduled check. It reads only the Python standard library.

Column names follow the table's field names without the u_ prefix, as in the
repo convention for new columns: user, date, previous_shift, new_shift, reason,
changed_by, changed_on. Extra columns (sys_id, sys_created_on, ...) are ignored.
"""
import argparse
import csv
import re
import sys
from collections import Counter
from datetime import datetime

REQUIRED_FIELDS = ("user", "date", "changed_by", "changed_on", "reason")
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIMESTAMP_FORMATS = ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M")

# Issue codes, so a summary can count them and a test can name them.
MISSING_FIELD = "missing-field"
BAD_DATE = "bad-date"
BAD_TIMESTAMP = "bad-timestamp"
NO_CHANGE = "no-change"
DUPLICATE = "duplicate"


def is_calendar_date(value):
    """True only for a real YYYY-MM-DD date, so 2026-13-01 and 2026-02-30 are refused."""
    if not DATE_PATTERN.match(value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        return False
    return True


def parse_timestamp(value):
    """Return a datetime for a ServiceNow date-time string, or None."""
    for fmt in TIMESTAMP_FORMATS:
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def row_issues(row):
    """Issue codes for one row, judged on its own (duplicates are checked across rows)."""
    issues = []

    for field in REQUIRED_FIELDS:
        if not (row.get(field) or "").strip():
            issues.append((MISSING_FIELD, field))

    date = (row.get("date") or "").strip()
    if date and not is_calendar_date(date):
        issues.append((BAD_DATE, date))

    changed_on = (row.get("changed_on") or "").strip()
    if changed_on and parse_timestamp(changed_on) is None:
        issues.append((BAD_TIMESTAMP, changed_on))

    # A correction that leaves the day as it was is not a correction. An empty
    # new_shift is a clear, which is legitimate, so only compare when both
    # sides are present or both are genuinely the same value.
    previous = (row.get("previous_shift") or "").strip()
    new = (row.get("new_shift") or "").strip()
    if previous == new:
        issues.append((NO_CHANGE, previous or "(empty)"))

    return issues


def check_rows(rows):
    """Check every row. Returns (findings, summary).

    findings is a list of dicts: line (1-based data row), code, detail.
    summary is a dict of counts an analyst can read at a glance.
    """
    findings = []
    seen = Counter()
    by_manager = Counter()
    by_transition = Counter()
    reasons = Counter()

    for index, row in enumerate(rows, start=1):
        for code, detail in row_issues(row):
            findings.append({"line": index, "code": code, "detail": detail})

        key = (
            (row.get("user") or "").strip(),
            (row.get("date") or "").strip(),
            (row.get("changed_on") or "").strip(),
        )
        if all(key):
            seen[key] += 1
            if seen[key] == 2:
                findings.append({"line": index, "code": DUPLICATE, "detail": "/".join(key)})

        manager = (row.get("changed_by") or "").strip() or "(unknown)"
        by_manager[manager] += 1

        previous = (row.get("previous_shift") or "").strip() or "(empty)"
        new = (row.get("new_shift") or "").strip() or "(cleared)"
        by_transition[(previous, new)] += 1

        reason = (row.get("reason") or "").strip()
        if reason:
            reasons[reason.lower()] += 1

    summary = {
        "rows": sum(by_manager.values()),
        "rows_with_findings": len({f["line"] for f in findings}),
        "findings_by_code": dict(Counter(f["code"] for f in findings)),
        "corrections_by_manager": dict(by_manager.most_common()),
        "transitions": by_transition.most_common(),
        "top_reasons": reasons.most_common(5),
    }
    return findings, summary


def load_rows(path, since=None):
    """Read the export. `since` (YYYY-MM-DD) keeps rows whose changed_on is on or after it."""
    with open(path, newline="", encoding="utf-8-sig") as handle:
        rows = list(csv.DictReader(handle))

    if since is None:
        return rows

    kept = []
    for row in rows:
        stamp = parse_timestamp((row.get("changed_on") or "").strip())
        if stamp is not None and stamp.date().isoformat() >= since:
            kept.append(row)
    return kept


def format_report(findings, summary):
    lines = []
    lines.append("Audit rows checked: %d" % summary["rows"])
    lines.append("Rows with findings: %d" % summary["rows_with_findings"])

    if summary["findings_by_code"]:
        lines.append("")
        lines.append("Findings by code:")
        for code, count in sorted(summary["findings_by_code"].items()):
            lines.append("  %-16s %d" % (code, count))
        lines.append("")
        lines.append("Findings:")
        for finding in findings:
            lines.append("  line %d  %-16s %s" % (finding["line"], finding["code"], finding["detail"]))

    lines.append("")
    lines.append("Corrections by manager:")
    for manager, count in summary["corrections_by_manager"].items():
        lines.append("  %-30s %d" % (manager, count))

    lines.append("")
    lines.append("Transitions (previous -> new):")
    for (previous, new), count in summary["transitions"]:
        lines.append("  %-12s -> %-12s %d" % (previous, new, count))

    if summary["top_reasons"]:
        lines.append("")
        lines.append("Most common reasons:")
        for reason, count in summary["top_reasons"]:
            lines.append("  %3d  %s" % (count, reason))

    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check a SP-27 audit-table export.")
    parser.add_argument("export", help="CSV export of x_1995110_shift_0_shift_day_change")
    parser.add_argument("--since", help="only rows changed on or after this YYYY-MM-DD")
    args = parser.parse_args(argv)

    rows = load_rows(args.export, since=args.since)
    findings, summary = check_rows(rows)
    print(format_report(findings, summary))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
