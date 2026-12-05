#!/usr/bin/env python3
"""SP-75 data-analyst check: the aggregator's pricing source against the approved rule and the ticket.

Source checks read Script Includes/ShiftPayAggregator.js as text. They do not run it: the scenario
runner and the node tests do that. Doc checks read the test register and CLAUDE.md.

    python analytics/SP-75-snapshot-rate/check_snapshot_rate.py [--root PATH] [--json]

Exit: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[2]
JIRA_SNAPSHOT = PACK / "sample" / "jira-SP-75.json"


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def read(root, rel):
    return (root / rel).read_text(encoding="utf-8")


def check_source(root, findings):
    src = read(root, "Script Includes/ShiftPayAggregator.js")

    # The ticket's proposed fix reads the rate from the summary snapshot. The code reads the catalogue
    # first and uses the snapshot only when the row is gone. Flag the difference, do not call it wrong.
    if re.search(r"rateMap\[shiftId\]\s*\|\|\s*previous\[shiftId\]", src):
        flag(findings, "design-differs-from-ticket", "ShiftPayAggregator._writeSummary",
             "prices from the catalogue first and the snapshot only if the row is gone; SP-75 proposed "
             "reading the snapshot. Deactivation is covered; a rate change on a deactivated type is not.",
             "finding")

    # Regression guard: the rate map must not filter on active again.
    rate_map = re.search(r"_getRateMap:\s*function\s*\(\)\s*\{(.*?)\n  \}", src, re.S)
    if rate_map and re.search(r"addQuery\(\s*'active'", rate_map.group(1)):
        flag(findings, "deactivated-rate-dropped", "ShiftPayAggregator._getRateMap",
             "filters the catalogue on active: a deactivated type re-aggregates at 0 again (SP-80 regression)")

    # A missing snapshot is read as the string '0', indistinguishable from a real zero.
    if re.search(r"getValue\('u_rate_snapshot'\)\s*\|\|\s*'0'", src):
        flag(findings, "null-snapshot-as-zero", "ShiftPayAggregator._writeSummary",
             "a null u_rate_snapshot on the row being replaced becomes '0' and is saved as the new snapshot")

    # parseFloat of a non-numeric rate is NaN; nothing in the file guards it.
    if re.search(r"parseFloat\(", src) and not re.search(r"isFinite|isNaN", src):
        flag(findings, "nan-unguarded", "ShiftPayAggregator._writeSummary",
             "amount = count * parseFloat(rate) has no finite-number guard; a non-numeric rate is written as NaN")


def check_docs(root, findings, jira):
    tc = read(root, "testing/TEST-CASES-SHIFTPAY.md")
    m = re.search(r"### TC-SP-027 .*?\n.*?\| \*\*Status\*\* \| (.+?) \|", tc, re.S)
    status = m.group(1).strip() if m else None
    if jira and jira.get("resolution") == "Done" and status and status.startswith("PENDING"):
        flag(findings, "deployment-unverified", "TEST-CASES-SHIFTPAY.md TC-SP-027",
             "status %r; the register says it stays pending until the Script Include is redeployed. "
             "Jira SP-75 is Done. Whether the instance runs the fix cannot be checked from the repo." % status,
             "info")

    claude = read(root, "CLAUDE.md")
    if re.search(r"deployed Script Include stays that way", claude):
        flag(findings, "deploy-state-unknown", "CLAUDE.md",
             "says the deployed Script Include still reads active rows only until redeployed",
             "info")


def check_ticket(jira, findings):
    if not jira:
        return
    for q in jira.get("open_questions", []):
        flag(findings, "open-question", "Jira SP-75 comment", q, "info")


def run(root=ROOT, jira_path=JIRA_SNAPSHOT):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings = []
    check_source(root, findings)
    check_docs(root, findings, jira)
    check_ticket(jira, findings)
    return findings


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-75 snapshot-rate source and doc check")
    p.add_argument("--root", default=str(ROOT))
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings = run(Path(args.root))
    except (OSError, ValueError, KeyError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(findings, indent=2))
    else:
        for f in findings:
            print("%-8s %-26s %-40s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("items: %d" % len(findings))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
