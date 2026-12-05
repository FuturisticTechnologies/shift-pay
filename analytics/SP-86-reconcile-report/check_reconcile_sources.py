#!/usr/bin/env python3
"""SP-86 data-analyst check: the two widgets' money reads, as source, and the ticket's claims about them.

The reconciliation itself runs the real server scripts (reconcile.mjs). This checker reads the source to
confirm the design the closing comment relies on: both widgets price from the summary table, both keep to
period = month, and neither reads a catalogue rate for money. It also records the ticket facts that the
repo cannot confirm (the referenced SP-46 fix, the declined pull request, the branch name).

    python analytics/SP-86-reconcile-report/check_reconcile_sources.py [--root PATH] [--json]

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
JIRA = PACK / "sample" / "jira-SP-86.json"
REPORT = "Reporting UI Widget/widget.server-script.js"
MANAGER = "Manager Approval UI Widget/widget.server-script.js"
SUMMARY_DEFAULT = "x_1995110_shift_0_shift_submission_summary"


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def check_widgets(root, findings):
    for rel in (REPORT, MANAGER):
        src = (root / rel).read_text(encoding="utf-8")
        if not re.search(r"options\.summary_table\s*\|\|\s*'%s'" % SUMMARY_DEFAULT, src):
            flag(findings, "summary-source", rel, "does not default its summary table to %s" % SUMMARY_DEFAULT)
        if not re.search(r"addQuery\('u_period_type',\s*'month'\)", src):
            flag(findings, "period-filter", rel, "no u_period_type = 'month' filter on the summary read")
        if re.search(r"getValue\('rate'\)", src):
            flag(findings, "catalogue-rate-in-money", rel,
                 "reads the live catalogue 'rate' column; money must come from the snapshot")


def check_ticket_facts(root, jira, findings):
    if not jira:
        return
    if jira.get("pr_state") == "DECLINED":
        flag(findings, "linked-pr-declined", "Jira SP-86 Development",
             "the linked pull request is DECLINED; the code the ticket relies on may not be on main",
             "info")
    ref = jira.get("referenced_ticket")
    if ref:
        hits = [p for p in (root / "analytics").rglob("*.md") if ref in p.read_text(encoding="utf-8", errors="replace")]
        code_hits = [p for p in (root / "Reporting UI Widget").rglob("*") if p.is_file() and ref in p.read_text(encoding="utf-8", errors="replace")]
        if not hits and not code_hits:
            flag(findings, "referenced-ticket-absent", "Jira SP-86 comment",
                 "the closing comment cites %s as the guard for the period filter; nothing in the repo refers to it" % ref,
                 "info")
    if jira.get("branch_requested") and jira.get("branch_requested") != jira.get("branch_checked_out"):
        flag(findings, "branch-name-mismatch", "git",
             "requested %r; checked out %r" % (jira["branch_requested"], jira.get("branch_checked_out")),
             "info")


def run(root=ROOT, jira_path=JIRA):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings = []
    check_widgets(root, findings)
    check_ticket_facts(root, jira, findings)
    return findings


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-86 source and ticket-fact check")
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
