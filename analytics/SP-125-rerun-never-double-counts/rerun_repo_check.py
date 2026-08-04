#!/usr/bin/env python3
"""SP-125 data-analyst check: what the repo shows about re-running an export (FR-X5, AC-7).

SP-125 is in Test. Its ticket asks that re-running a month replaces the file and its log entry, and that
amounts come from the summary snapshot without double-counting. The export job is not in the repo, so the
file and log behaviour can only be checked on the instance. What the repo does show is checked here:

  * is there code that writes or replaces an export file?          -> export-file-absent
  * is there a log table written by code, or only named?          -> log-table-not-created
  * does the summary recompute delete before it inserts?          -> present (positive evidence)
  * does a re-run reprice a past month at today's rate?           -> reprices-on-rerun (open question)
  * is there a recorded QA result on the ticket?                  -> qa-results-missing

    python analytics/SP-125-rerun-never-double-counts/rerun_repo_check.py [--root PATH] [--json]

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
JIRA = PACK / "sample" / "jira-SP-125.json"
CODE_EXT = (".js", ".mjs", ".py", ".html", ".ts")
SKIP_DIRS = ("node_modules", ".git", "__pycache__", "analytics")
AGGREGATOR = Path("Script Includes") / "ShiftPayAggregator.js"
NOTIFIER_NAMES = ("ExportNotifier", "install-export-notifications")

EXPORT_WRITE_RX = re.compile(r"ExportJob|export_job|sysauto_script|\.attach\(|writeExportFile", re.IGNORECASE)
LOG_TABLE = "x_1995110_shift_0_export_run"


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def code_files(root):
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix not in CODE_EXT:
            continue
        if any(part in SKIP_DIRS for part in p.relative_to(root).parts):
            continue
        yield p


def grep_repo(root, pattern, exclude=()):
    rx = re.compile(pattern) if isinstance(pattern, str) else pattern
    hits = []
    for p in code_files(root):
        rel = str(p.relative_to(root)).replace("\\", "/")
        if any(name in rel for name in exclude):
            continue
        try:
            if rx.search(p.read_text(encoding="utf-8")):
                hits.append(rel)
        except (UnicodeDecodeError, OSError):
            continue
    return sorted(hits)


def check_repo(root, findings, states):
    export_hits = grep_repo(root, EXPORT_WRITE_RX)
    if export_hits:
        states.append({"id": "file replace", "state": "present", "evidence": export_hits})
    else:
        states.append({"id": "file replace", "state": "export-file-absent", "evidence": []})
        flag(findings, "export-file-absent", "FR-X5 file",
             "no code in the repo writes or replaces an export file; the re-run behaviour cannot be read from code")

    log_hits = grep_repo(root, re.escape(LOG_TABLE), exclude=NOTIFIER_NAMES)
    if log_hits:
        states.append({"id": "log entry", "state": "present", "evidence": log_hits})
    else:
        states.append({"id": "log entry", "state": "table-not-created", "evidence": []})
        flag(findings, "log-table-not-created", "AC-7 log entry",
             "%s is named only by the notifier install script; no code writes a log entry (SP-126 To Do)" % LOG_TABLE)

    agg = root / AGGREGATOR
    text = agg.read_text(encoding="utf-8") if agg.exists() else ""
    if "deleteMultiple" in text and "recompute" in text:
        states.append({"id": "summary recompute", "state": "delete-then-insert", "evidence": [str(AGGREGATOR)]})
    else:
        states.append({"id": "summary recompute", "state": "not-found", "evidence": []})
        flag(findings, "recompute-not-found", "AC-7 summary",
             "ShiftPayAggregator does not show delete-then-insert; a re-run could add rows")

    if "_getRateMap" in text and re.search(r"rateMap\[", text):
        states.append({"id": "rate on rerun", "state": "reprices-on-rerun", "evidence": [str(AGGREGATOR)]})
        flag(findings, "reprices-on-rerun", "amounts",
             "a recompute prices a past month at today's catalogue rate, by design (aggregator.test.mjs). "
             "SP-125 says amounts stay on the snapshot; this is the open question on the rerun-simulation todo",
             "info")


def check_snapshot(jira, findings):
    if not jira:
        return
    if jira.get("status") == "Test" and not jira.get("qa_results_recorded", False):
        flag(findings, "qa-results-missing", "SP-125",
             "in Test since 2026-11-24 with seven QA scenarios assigned, and no result recorded on the ticket")
    if jira.get("development", {}).get("branches") and not jira["development"].get("pull_requests"):
        flag(findings, "no-pull-request", "SP-125",
             "a branch is linked but no pull request is recorded; the code's review status is unknown", "info")


def run(root=ROOT, jira_path=JIRA):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings, states = [], []
    check_repo(root, findings, states)
    check_snapshot(jira, findings)
    return findings, states


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-125 rerun readiness check")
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
            print("%-18s %-22s %s" % (s["id"], s["state"], ", ".join(s["evidence"]) or "-"))
        print()
        for f in findings:
            print("%-8s %-24s %-16s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("items: %d" % len(findings))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
