#!/usr/bin/env python3
"""SP-124 data-analyst check: what the repo shows about the scheduled export and its working-day rule.

SP-124 is Done in Jira. CLAUDE.md says the export job is not in the repo yet, so the repo cannot prove the
ticket. This check records what the code does show, so the Done status is judged against evidence:

  * is there a scheduled job in the repo?                         -> job-absent
  * does the calendar's nth-working-day helper exclude holidays?  -> client-ignores-holidays
  * is there a server-side nth-working-day function?              -> server-nth-absent
  * does the holiday lookup depend on an instance property?       -> instance-dependent (unverified here)
  * do the ticket's dependency citations match the tickets?       -> reference-mismatch
  * is the Done ticket's development work finished?               -> open-pr-with-failed-build

    python analytics/SP-124-scheduled-export/repo_readiness.py [--root PATH] [--json]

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
JIRA = PACK / "sample" / "jira-SP-124.json"
CODE_EXT = (".js", ".mjs", ".py", ".html", ".ts")
SKIP_DIRS = ("node_modules", ".git", "__pycache__", "analytics")
CALENDAR_CLIENT = Path("Employee Calendar UI Widget") / "widget.clientscript.js"
RULES_SCRIPT = Path("Script Includes") / "ShiftPayCalendarRules.js"

JOB_RX = re.compile(r"ScheduledScriptExecution|sysauto|export_job|ExportJob|scheduled export", re.IGNORECASE)
NTH_SERVER_RX = re.compile(r"nthWorking|NthWorking|nth_working", re.IGNORECASE)


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def code_files(root):
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix not in CODE_EXT:
            continue
        if any(part in SKIP_DIRS for part in p.relative_to(root).parts):
            continue
        yield p


def grep_repo(root, rx):
    hits = []
    for p in code_files(root):
        try:
            if rx.search(p.read_text(encoding="utf-8")):
                hits.append(str(p.relative_to(root)).replace("\\", "/"))
        except (UnicodeDecodeError, OSError):
            continue
    return sorted(hits)


def function_body(text, name):
    """The source of `function name(...) {...}` by brace matching, or None if absent."""
    m = re.search(r"function\s+%s\s*\(" % re.escape(name), text)
    if not m:
        return None
    start = text.index("{", m.end())
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[m.start():i + 1]
    return None


def check_repo(root, findings, states):
    hits = grep_repo(root, JOB_RX)
    if hits:
        states.append({"id": "FR-X1", "state": "present", "evidence": hits})
    else:
        states.append({"id": "FR-X1", "state": "job-absent", "evidence": []})
        flag(findings, "job-absent", "FR-X1",
             "Done in Jira, but no scheduled export job exists in the repo (CLAUDE.md: export job not in repo yet)")

    cal = root / CALENDAR_CLIENT
    body = None
    if cal.exists():
        body = function_body(cal.read_text(encoding="utf-8"), "nthWorkingDayKey")
    if body is None:
        states.append({"id": "BR-X8 (client)", "state": "not-found", "evidence": []})
    elif re.search(r"holiday", body, re.IGNORECASE):
        states.append({"id": "BR-X8 (client)", "state": "excludes-holidays", "evidence": [str(CALENDAR_CLIENT)]})
    else:
        states.append({"id": "BR-X8 (client)", "state": "weekends-only", "evidence": [str(CALENDAR_CLIENT)]})
        flag(findings, "client-ignores-holidays", "nthWorkingDayKey",
             "the calendar's nth-working-day helper counts weekends only; BR-X8 needs holidays excluded too")

    # Server side only: Script Includes and server scripts. The client helper has a similar name and is
    # checked above, so counting it here would report a server function that does not exist.
    nth_hits = [h for h in grep_repo(root, NTH_SERVER_RX) if "Script Includes" in h or "server-script" in h]
    if nth_hits:
        states.append({"id": "BR-X8 (server)", "state": "present", "evidence": nth_hits})
    else:
        states.append({"id": "BR-X8 (server)", "state": "absent", "evidence": []})
        flag(findings, "server-nth-absent", "BR-X8",
             "no server-side nth-working-day function; the export has nothing to call")

    rules = root / RULES_SCRIPT
    if rules.exists() and "x_shiftpay.holiday_schedule" in rules.read_text(encoding="utf-8"):
        states.append({"id": "holiday source", "state": "instance-dependent",
                       "evidence": [str(RULES_SCRIPT)]})
        flag(findings, "instance-dependent", "holidays()",
             "holidays come from property x_shiftpay.holiday_schedule; TC-SP-030 records that property "
             "missing on the instance, so no holiday is excluded there. Verify on the instance, not here.",
             "info")


def check_snapshot(jira, findings):
    if not jira:
        return
    for name, dep in jira.get("dependencies_claimed", {}).items():
        if name == "SP-60" and "holiday" in dep.get("claimed_as", "").lower() \
                and "deployment" in dep.get("actual_summary", "").lower():
            flag(findings, "reference-mismatch", "SP-124 -> SP-60",
                 "SP-124 cites SP-60 for the holiday / working-day count fix, but SP-60 is '%s'"
                 % dep["actual_summary"])
    dev = jira.get("development", {})
    open_prs = [p for p in dev.get("pull_requests", []) if p.get("state") == "OPEN"]
    failed = sum(b.get("failed", 0) for b in dev.get("builds", []))
    if jira.get("status") == "Done" and open_prs:
        flag(findings, "open-pr-with-failed-build", "SP-124",
             "status Done, but the development panel shows %d OPEN pull request and %d failed build "
             "(last updated %s); confirm in GitHub" % (len(open_prs), failed, open_prs[0].get("last_updated")))


def run(root=ROOT, jira_path=JIRA):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings, states = [], []
    check_repo(root, findings, states)
    check_snapshot(jira, findings)
    return findings, states


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-124 scheduled export readiness check")
    p.add_argument("--root", default=str(ROOT))
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, states = run(Path(args.root))
    except (OSError, ValueError, KeyError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps({"states": states, "findings": findings}, indent=2))
    else:
        for s in states:
            print("%-18s %-20s %s" % (s["id"], s["state"], ", ".join(s["evidence"]) or "-"))
        print()
        for f in findings:
            print("%-8s %-28s %-22s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("items: %d" % len(findings))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
