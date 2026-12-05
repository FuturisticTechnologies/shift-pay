#!/usr/bin/env python3
"""SP-130 data-analyst check: what the repo and the ticket show about the configurable export format.

The ticket asks for the export's labels, delimiter and encoding to be configured without code. That needs
two things in the app: a configuration option, and a writer that reads it. This check looks for both in the
app's code (Script Includes, widgets, one-time scripts). It excludes the analytics and testing folders, so
this pack does not count as evidence for itself.

It also checks the ticket's development status against the repo, because Jira shows a merged pull request
while the ticket is To Do and no commit in the history names SP-130.

    python analytics/SP-130-configurable-csv-format/format_readiness.py [--root PATH] [--json]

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
JIRA = PACK / "sample" / "jira-SP-130.json"
EXTS = (".js", ".mjs", ".json", ".html", ".py")
SKIP_DIRS = ("node_modules", ".git", "__pycache__", "analytics", "testing")

CONFIG_RX = re.compile(r"csv_encoding|csv_delimiter|export_delimiter|export_format|csv_header|export_headers",
                       re.IGNORECASE)
WRITER_RX = re.compile(r"ShiftPayExportWriter|renderCsv|toCsv\(|buildCsv\(|csv\.writer|text/csv")


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def scan(root, rx):
    hits = []
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix not in EXTS:
            continue
        if any(part in SKIP_DIRS for part in p.relative_to(root).parts):
            continue
        try:
            if rx.search(p.read_text(encoding="utf-8")):
                hits.append(str(p.relative_to(root)).replace("\\", "/"))
        except (UnicodeDecodeError, OSError):
            continue
    return sorted(hits)


def check_repo(root, findings, states):
    config = scan(root, CONFIG_RX)
    if config:
        states.append({"id": "config option", "state": "present", "evidence": config})
    else:
        states.append({"id": "config option", "state": "absent", "evidence": []})
        flag(findings, "config-absent", "FR-X9",
             "no option names a delimiter, encoding or header in any widget or Script Include; "
             "the format cannot change without code")

    writer = scan(root, WRITER_RX)
    if writer:
        states.append({"id": "export writer", "state": "present", "evidence": writer})
    else:
        states.append({"id": "export writer", "state": "absent", "evidence": []})
        flag(findings, "writer-absent", "FR-X9",
             "no CSV writer exists in the app; SP-131's commit says it waits for this ticket's writer")


def check_jira(jira, findings):
    if not jira:
        return
    prs = jira.get("development", {}).get("pull_requests", [])
    merged = [p for p in prs if p.get("state") == "MERGED"]
    if jira.get("status") == "To Do" and merged:
        flag(findings, "status-vs-development", "SP-130",
             "status is To Do, but the development panel shows a MERGED pull request (%s)"
             % merged[0].get("last_updated", "?"))
    own = [c for c in jira.get("repo_history", {}).get("commits_mentioning_SP-130", []) if "SP-131" not in c]
    if merged and not own:
        flag(findings, "merged-pr-not-traceable", "SP-130",
             "a merged pull request is linked, but no commit in the local history is for SP-130; "
             "find which PR Jira means before counting it as done")


def run(root=ROOT, jira_path=JIRA):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings, states = [], []
    check_repo(root, findings, states)
    check_jira(jira, findings)
    return findings, states


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-130 format readiness check")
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
            print("%-16s %-8s %s" % (s["id"], s["state"], ", ".join(s["evidence"]) or "-"))
        print()
        for f in findings:
            print("%-8s %-26s %-10s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("items: %d" % len(findings))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
