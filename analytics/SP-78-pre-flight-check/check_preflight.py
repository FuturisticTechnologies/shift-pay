#!/usr/bin/env python3
"""SP-78 data-analyst check: does the test pack's pre-flight assert the two configuration findings?

The ticket (Done, 2026-12-02) says a pre-flight step runs before the pack and fails when:
  * the holiday property x_shiftpay.holiday_schedule is missing (TC-SP-030), and
  * any of the five configured table names does not resolve (TC-SP-031).

The pre-flight is the block of testing/automation/run-case.mjs between its "1. Preflight" and
"2. Authenticate" markers. This checker reads that block as text. It does not contact the instance,
so it cannot prove the assertions pass on a live instance. It proves whether the assertions exist.

    python analytics/SP-78-pre-flight-check/check_preflight.py [--root PATH] [--json]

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
ORACLE = PACK / "sample" / "expected-preflight-assertions.json"
JIRA = PACK / "sample" / "jira-SP-78.json"
RUNNER = "testing/automation/run-case.mjs"
SCHEMA = "Employee Calendar UI Widget/option-schema.json"
SERVER = "Employee Calendar UI Widget/widget.server-script.js"
REGISTER = "testing/TEST-CASES-SHIFTPAY.md"


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def preflight_block(runner_text, markers):
    start = runner_text.find(markers["start"])
    end = runner_text.find(markers["end"])
    if start < 0 or end < 0 or end <= start:
        return None
    return runner_text[start:end]


def schema_defaults(root):
    data = json.loads((root / SCHEMA).read_text(encoding="utf-8"))
    return {o["name"]: o.get("default") for o in data if o.get("section") == "Data"}


def server_fallbacks(root):
    src = (root / SERVER).read_text(encoding="utf-8")
    return dict(re.findall(r"options\.(\w+)\s*\|\|\s*'([^']+)'", src))


def check_oracle_consistency(root, oracle, findings):
    """The oracle, the option schema and the server fallbacks must name the same tables."""
    schema = schema_defaults(root)
    fallbacks = server_fallbacks(root)
    for t in oracle["table_options"]:
        opt, want = t["option"], t["default"]
        if schema.get(opt) != want:
            flag(findings, "defaults-drift", "option-schema.json %s" % opt,
                 "schema default %r, oracle expects %r" % (schema.get(opt), want))
        if fallbacks.get(opt) != want:
            flag(findings, "defaults-drift", "widget.server-script.js options.%s" % opt,
                 "fallback %r, oracle expects %r" % (fallbacks.get(opt), want))


def check_preflight(root, oracle, findings):
    runner = (root / RUNNER).read_text(encoding="utf-8")
    block = preflight_block(runner, oracle["preflight_section_markers"])
    if block is None:
        flag(findings, "preflight-section-missing", RUNNER,
             "no block between the '1. Preflight' and '2. Authenticate' markers")
        return
    prop = oracle["holiday_property"]["name"]
    if prop not in block:
        flag(findings, "preflight-holiday-missing", RUNNER,
             "the pre-flight never reads %s, so a missing holiday property passes silently (TC-SP-030)" % prop)
    for t in oracle["table_options"]:
        if t["default"] not in block:
            flag(findings, "preflight-table-missing", RUNNER,
                 "the pre-flight never resolves %s (option %s) (TC-SP-031)" % (t["default"], t["option"]))


def check_register_and_ticket(root, jira, findings):
    reg = (root / REGISTER).read_text(encoding="utf-8")
    for case in ("TC-SP-030", "TC-SP-031"):
        m = re.search(r"### %s .*?\n.*?\| \*\*Status\*\* \| (.+?) \|" % case, reg, re.S)
        status = m.group(1).strip() if m else None
        if jira and jira.get("resolution") == "Done" and status and status.startswith("PENDING"):
            flag(findings, "register-behind-ticket", "%s in %s" % (case, REGISTER),
                 "status %r; SP-78 is Done and its comments say both findings are addressed" % status,
                 "info")
    if jira:
        flag(findings, "cannot-verify-offline", "Jira SP-78 comment 2026-12-01",
             "'passed on the latest run' cannot be checked from the repo or offline; needs a live run of the pack",
             "info")


def run(root=ROOT, oracle_path=ORACLE, jira_path=JIRA):
    oracle = json.loads(Path(oracle_path).read_text(encoding="utf-8"))
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings = []
    check_oracle_consistency(root, oracle, findings)
    check_preflight(root, oracle, findings)
    check_register_and_ticket(root, jira, findings)
    return findings


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-78 pre-flight assertion check")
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
