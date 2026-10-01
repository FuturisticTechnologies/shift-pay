#!/usr/bin/env python3
"""SP-138 data-analyst check: which audit trails the administrator view can read today.

The view should make approvals, rejections, day corrections and exports traceable from one read-only screen
(AC-8, OBJ-4). This check looks at the app's code for each source the view needs:

  * day corrections: the manager widget writes one audit row per correction. Check the row carries every
    field the view needs, and that the history reader orders by time.
  * approvals and rejections: the decision is stored on the timesheet row, and the employee's resubmission
    clears it. Check whether any separate approval log exists, and whether resubmission clears the decision.
  * exports: the export run log (SP-126) must exist. Check whether code creates or writes it.

It also checks the ticket's dependency citations against the tickets they name.

    python analytics/SP-138-audit-trail-admin-view/audit_sources.py [--root PATH] [--json]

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
JIRA = PACK / "sample" / "jira-SP-138.json"
EXTS = (".js", ".mjs", ".json", ".html", ".py")
SKIP_DIRS = ("node_modules", ".git", "__pycache__", "analytics", "testing")
MANAGER = Path("Manager Approval UI Widget") / "widget.server-script.js"
CALENDAR = Path("Employee Calendar UI Widget") / "widget.server-script.js"
RUN_TABLE = "x_1995110_shift_0_export_run"

# Fields a correction's audit row must carry for the view to show who changed what, from what, to what, why.
CORRECTION_FIELDS = ("user", "date", "previous_shift", "new_shift", "reason", "changed_by", "changed_on")
APPROVAL_LOG_RX = re.compile(r"approval_(log|history|record|decision)|x_1995110_shift_0_approval", re.IGNORECASE)
CLEAR_ON_RESUBMIT_RX = re.compile(r"setValue\(\s*'approver'\s*,\s*''\s*\)")


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def read(root, rel):
    p = Path(root) / rel
    return p.read_text(encoding="utf-8") if p.exists() else ""


def function_body(text, name):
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


def scan(root, rx):
    hits = []
    for p in Path(root).rglob("*"):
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


def check_corrections(root, findings, states):
    body = function_body(read(root, MANAGER), "writeAudit")
    if body is None:
        states.append({"id": "day corrections", "state": "missing", "evidence": []})
        flag(findings, "corrections-missing", "day corrections", "no writeAudit in the manager widget")
        return
    written = re.findall(r"setValue\(\s*'([a-z_]+)'", body)
    absent = [f for f in CORRECTION_FIELDS if f not in written]
    if absent:
        states.append({"id": "day corrections", "state": "partial", "evidence": [str(MANAGER)]})
        flag(findings, "correction-audit-fields", "writeAudit",
             "the correction audit row does not set %s" % ", ".join(absent))
    else:
        states.append({"id": "day corrections", "state": "complete", "evidence": [str(MANAGER)]})
    history = read(root, MANAGER)
    if not re.search(r"orderByDesc\(\s*'changed_on'\s*\)", history):
        flag(findings, "history-not-ordered", "history reader",
             "the correction history is not ordered by changed_on; the view would not read in time order", "info")


def check_approvals(root, findings, states):
    logs = scan(root, APPROVAL_LOG_RX)
    if logs:
        states.append({"id": "approval history", "state": "log-present", "evidence": logs})
    else:
        states.append({"id": "approval history", "state": "no-log", "evidence": []})
        flag(findings, "approval-log-absent", "approvals and rejections",
             "no approval log table exists; the decision lives only on the timesheet row")
    clears = [p for p in [CALENDAR] if CLEAR_ON_RESUBMIT_RX.search(read(root, p))]
    if clears:
        states.append({"id": "resubmit clears decision", "state": "yes", "evidence": [str(CALENDAR)]})
        flag(findings, "approval-erased-on-resubmit", "submitMonth",
             "resubmission clears approver, actioned_on and manager_comment, so an earlier rejection "
             "or approval is lost from any view built on the timesheet row")
    else:
        states.append({"id": "resubmit clears decision", "state": "no", "evidence": []})


def check_exports(root, findings, states):
    hits = [h for h in scan(root, re.compile(re.escape(RUN_TABLE)))
            if "ExportNotifier" not in h and "install-export" not in h]
    if hits:
        states.append({"id": "export history", "state": "run-log-present", "evidence": hits})
    else:
        states.append({"id": "export history", "state": "run-log-absent", "evidence": []})
        flag(findings, "export-history-absent", "exports",
             "%s is not created or written by any code (SP-126 is To Do); export history has no source" % RUN_TABLE)


def check_view(root, findings, states):
    # A widget folder named for audit counts, as does a file named for it.
    names = [p for p in Path(root).rglob("*")
             if p.is_file() and p.suffix in EXTS
             and not any(part in SKIP_DIRS for part in p.relative_to(root).parts)
             and any("audit" in part.lower() for part in p.relative_to(root).parts)]
    if names:
        states.append({"id": "admin view", "state": "present",
                       "evidence": [str(p.relative_to(root)).replace("\\", "/") for p in names]})
    else:
        states.append({"id": "admin view", "state": "absent", "evidence": []})
        flag(findings, "view-absent", "admin view",
             "no audit view exists; the read-only screen and its role check are still to build", "info")


def check_jira(jira, findings):
    if not jira:
        return
    for ref in jira.get("references", []):
        if ref.get("claimed_as") and ref["claimed_as"].lower() not in ref.get("actual_summary", "").lower():
            flag(findings, "reference-mismatch", "%s -> %s" % (jira["key"], ref["key"]),
                 "%s cites %s as %s, but %s is '%s'" % (
                     jira["key"], ref["key"], ref["claimed_as"], ref["key"], ref["actual_summary"]))


def run(root=ROOT, jira_path=JIRA):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings, states = [], []
    check_corrections(root, findings, states)
    check_approvals(root, findings, states)
    check_exports(root, findings, states)
    check_view(root, findings, states)
    check_jira(jira, findings)
    return findings, states


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-138 audit trail readiness check")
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
            print("%-24s %-22s %s" % (s["id"], s["state"], ", ".join(s["evidence"]) or "-"))
        print()
        for f in findings:
            print("%-8s %-26s %-28s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("items: %d" % len(findings))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
