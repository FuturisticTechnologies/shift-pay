#!/usr/bin/env python3
"""SP-126 data-analyst check: the export run log table (FR-X6, FR-X8, BRD section 12).

The export run log is the audit of each payroll export. It must record the target month, the number of
timesheets, the total value (one total per currency, BR-X6a), the record the CSV was attached to, the
success or failure status, and the timesheets left out (FR-X8). The table is not created yet, but the
notifier (ShiftPayExportNotifier) and its installer already name its fields. This checker compares three
things: what the BRD requires, what the proposed table defines, and what the code writes and probes.

    python analytics/SP-126-export-run-log-table/run_log_schema.py [--json]
    python analytics/SP-126-export-run-log-table/run_log_schema.py --records sample/run-records.json

Exit: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

PACK = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[2]
REQUIREMENTS = PACK / "sample" / "brd-run-log-requirements.json"
TABLE = PACK / "sample" / "run-log-table.json"
RECORDS = PACK / "sample" / "run-records.json"
NOTIFIER = ROOT / "Script Includes" / "ShiftPayExportNotifier.js"
INSTALLER = ROOT / "One Time Scripts" / "install-export-notifications.js"

# The outcomes the notifier decides. A run record's status must be one of these.
STATUSES = ("completed", "completed_with_exclusions", "no_approved_timesheets", "no_target_record", "failed")
SUCCESS = ("completed", "completed_with_exclusions")
UNKNOWN_EXCLUDED = "Could not be determined"
MONTH_RX = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def quoted_names(block):
    return re.findall(r"'([a-z_]+)'", block)


def code_fields(path):
    """(RUN_FIELDS, REQUIRED_FIELDS) as the code declares them. Missing file -> empty lists."""
    if not path.exists():
        return [], []
    text = path.read_text(encoding="utf-8")
    run = re.search(r"RUN_FIELDS\s*=\s*\[(.*?)\]", text, re.DOTALL)
    req = re.search(r"REQUIRED_FIELDS\s*=\s*\[(.*?)\]\s*;", text, re.DOTALL)
    return (quoted_names(run.group(1)) if run else []), (quoted_names(req.group(1)) if req else [])


def check_table(table, requirements, findings):
    columns = {c["name"]: c for c in table["columns"]}
    for c in table["columns"]:
        if c["name"].startswith("u_"):
            flag(findings, "u-prefix", c["name"], "new columns on this app's tables are created without the u_ prefix")
    for r in requirements:
        if r["field"] not in columns:
            flag(findings, "table-missing-field", r["id"],
                 "%s requires %s (%s), which the proposed table does not define" % (r["id"], r["field"], r["requirement"]))
    total = columns.get("total_value")
    if total and total.get("shape") != "per_currency_list":
        flag(findings, "total-not-per-currency", "total_value",
             "BR-X6a: the total must be one amount per currency, never a single scalar")
    if table.get("key") != ["target_month"]:
        flag(findings, "key-not-month", "key",
             "the key should be target_month so a re-run replaces the row (SP-125 AC-7)", "info")


def check_code(requirements, run_fields, required_fields, findings, states):
    unprobed = []
    for r in requirements:
        field = r["field"]
        if field in run_fields:
            state = "written"
        else:
            state = "not-written"
            flag(findings, "notifier-does-not-write", r["id"],
                 "%s requires %s, but ShiftPayExportNotifier does not write it" % (r["id"], field))
        probed = "probed" if field in required_fields else "not-probed"
        if probed == "not-probed":
            unprobed.append(field)
        states.append({"id": r["id"], "field": field, "notifier": state, "installer": probed})
    if unprobed:
        flag(findings, "installer-does-not-probe", "installer",
             "the installer's REQUIRED_FIELDS does not check %s, so a table without them installs with no warning"
             % ", ".join(unprobed), "info")


def validate_record(rec, seen_months):
    """Findings for one run record against the contract in the BRD and the notifier's outcomes."""
    out = []
    where = rec.get("target_month", "?")

    month = str(rec.get("target_month", ""))
    if not MONTH_RX.match(month):
        flag(out, "month-format", where, "target_month must be YYYY-MM")
    if month in seen_months:
        flag(out, "duplicate-month", where, "two rows for one month; a re-run must replace, not add (SP-125)")
    seen_months.add(month)

    status = rec.get("status")
    if status not in STATUSES:
        flag(out, "unknown-status", where, "status %r is not one of the notifier's outcomes" % (status,))
        return out

    count = rec.get("timesheet_count")
    # A failed run may not know how many timesheets it had; every other status must say.
    if count is None and status == "failed":
        count = None
    elif not isinstance(count, int) or count < 0:
        flag(out, "bad-count", where, "timesheet_count must be a whole number of 0 or more")
        count = None

    if status in SUCCESS:
        if not rec.get("target_record"):
            flag(out, "success-without-record", where, "%s has no attached record (FR-X6)" % status)
        if not count:
            flag(out, "success-without-timesheets", where, "%s with no timesheets counted" % status)

    if status == "no_approved_timesheets" and (count not in (0, None) or rec.get("total_value")):
        flag(out, "empty-run-has-value", where, "no approved timesheets, but the run shows a count or value")
    if status == "no_target_record" and rec.get("target_record"):
        flag(out, "no-record-but-record-set", where, "status says no record, yet target_record is set")
    if status == "failed" and not rec.get("exception_summary"):
        flag(out, "failed-without-summary", where, "a failed run needs an exception_summary (NF-6)")

    total = rec.get("total_value", [])
    if not isinstance(total, list):
        flag(out, "total-not-list", where, "total_value must be a list of {currency, amount} (BR-X6a)")
    else:
        currencies = [t.get("currency") for t in total]
        if len(currencies) != len(set(currencies)):
            flag(out, "currency-repeated", where, "total_value lists a currency twice; sum per currency first")
        for t in total:
            try:
                Decimal(str(t.get("amount")))
            except (InvalidOperation, TypeError):
                flag(out, "amount-not-number", where, "amount %r is not a number" % (t.get("amount"),))
            if not t.get("currency"):
                flag(out, "currency-missing", where, "a total must name its currency; none is assumed (PC-2)")

    excluded_count = rec.get("excluded_count")
    excluded_list = str(rec.get("excluded_list", ""))
    if isinstance(excluded_count, int):
        if excluded_count == 0:
            if excluded_list != "None":
                flag(out, "excluded-mismatch", where, "excluded_count is 0 but excluded_list is not 'None'")
        else:
            lines = [ln for ln in excluded_list.split("\n") if ln.strip()]
            if len(lines) != excluded_count:
                flag(out, "excluded-mismatch", where,
                     "excluded_count is %d but excluded_list has %d line(s) (FR-X8)" % (excluded_count, len(lines)))
    else:
        if not excluded_list.startswith(UNKNOWN_EXCLUDED):
            flag(out, "excluded-unknown-unlabelled", where,
                 "excluded_count is blank, so excluded_list must say the list could not be determined (FR-X8)")
        if status == "completed":
            flag(out, "completed-with-unknown-exclusions", where,
                 "exclusions are unknown, which the administrator must hear about; status should not be 'completed'")
    return out


def run(root=ROOT, table_path=TABLE, requirements_path=REQUIREMENTS, records_path=RECORDS):
    requirements = json.loads(Path(requirements_path).read_text(encoding="utf-8"))
    table = json.loads(Path(table_path).read_text(encoding="utf-8"))
    notifier_fields, _ = code_fields(Path(root) / "Script Includes" / "ShiftPayExportNotifier.js")
    _, installer_required = code_fields(Path(root) / "One Time Scripts" / "install-export-notifications.js")

    findings, states = [], []
    check_table(table, requirements, findings)
    check_code(requirements, notifier_fields, installer_required, findings, states)

    records = []
    if records_path and Path(records_path).exists():
        records = json.loads(Path(records_path).read_text(encoding="utf-8"))
        seen = set()
        for rec in records:
            findings.extend(validate_record(rec, seen))
    return findings, states, len(records)


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-126 export run log readiness check")
    p.add_argument("--root", default=str(ROOT))
    p.add_argument("--table", default=str(TABLE))
    p.add_argument("--records", default=str(RECORDS))
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, states, n = run(Path(args.root), Path(args.table), REQUIREMENTS, Path(args.records))
    except (OSError, ValueError, KeyError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps({"states": states, "findings": findings, "records": n}, indent=2))
    else:
        for s in states:
            print("%-8s %-20s notifier=%-12s installer=%s" % (s["id"], s["field"], s["notifier"], s["installer"]))
        print()
        for f in findings:
            print("%-8s %-30s %-14s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("records checked: %d; items: %d" % (n, len(findings)))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
