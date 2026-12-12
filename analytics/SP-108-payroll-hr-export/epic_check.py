#!/usr/bin/env python3
"""SP-108 data-analyst check: how much of the BRD payroll export the repo actually contains.

The epic (BRD module 3, "Payroll and HR export") is To Do. Its children are in mixed states. This checker
reads the repo for evidence of each BRD requirement and records what it finds, so the epic's status can
be judged against the code rather than the ticket titles. It also checks the ticket references the epic
and its children rely on, because several of them name the wrong ticket.

Repo evidence is text search over code files only (.js .mjs .py .html .ts). Markdown is excluded so the
BRD and READMEs do not count as implementation. The analytics folder is excluded so this pack does not
count as evidence for itself. The export notifier is excluded from evidence for the requirements it does
not cover: it raises a notification, it does not produce a file, select lines or attach anything.

    python analytics/SP-108-payroll-hr-export/epic_check.py [--root PATH] [--json]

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
JIRA = PACK / "sample" / "jira-SP-108.json"
CODE_EXT = (".js", ".mjs", ".py", ".html", ".ts")
NOTIFIER_NAMES = ("ExportNotifier", "install-export-notifications")
# Requirements the notifier is allowed to evidence. Every other requirement ignores its hits.
NOTIFIER_COVERS = {"FR-X6", "FR-X7 / NF-5 / NF-6", "FR-X8", "Section 11"}

# (id, requirement, regex that marks evidence, expected state if no evidence, notes)
REQUIREMENTS = [
    ("FR-X1", "Scheduled job runs on the configured working day", r"sysauto|Scheduled Script Execution|export_job|ExportJob",
     "absent", "no scheduled job in the repo"),
    ("FR-X2 / BR-X4", "Only approved timesheets are exported", r"status\s*===?\s*'approved'.*export|export.*approved",
     "absent", "the notifier reads 'approved' to skip rows; no export selects on it"),
    ("FR-X3", "CSV of pay lines (per-shift subtotal and total monthly pay)", r"Shift subtotal|Total monthly pay|toCsv|buildCsv",
     "absent", "the BRD columns exist only in the BRD and this pack"),
    ("FR-X4", "CSV attached to a RITM or HR Case", r"sc_req_item|sc_task|hr_case|\.attach\(",
     "absent", "no attach call in the repo"),
    ("FR-X5 / AC-7", "Re-run replaces the file, no double-count", r"export.{0,120}(idempot|\bre-?run\b|replace)|(idempot|\bre-?run\b|replace).{0,120}export",
     "absent", "no export code to re-run"),
    ("FR-X6", "Each run logged (target month, count, value, record, status)", r"x_1995110_shift_0_export_run",
     "partial", "the run table name is referenced by the notifier install script; the table is not created in the repo"),
    ("FR-X7 / NF-5 / NF-6", "Success and failure notifications", r"export\.completed|export\.exception",
     "partial", "ShiftPayExportNotifier and its install script are in the repo; nothing calls report() yet"),
    ("FR-X8", "Unapproved timesheets listed in the run log and admin notice", r"excluded_list|excluded_count",
     "partial", "the notifier writes excluded_list; no job produces the exclusion list"),
    ("FR-X9 / NFR-5", "CSV headers, delimiter and encoding configurable without code", r"delimiter|csv_header|csv_encoding",
     "absent", "no export options exist in any widget"),
    ("BR-X9 / DD-8", "Optional split by manager or cost centre", r"split_by|cost_centre|cost_center",
     "absent", "no split option anywhere"),
    ("Section 11", "Timesheet status 'Exported' written when a run includes it", r"setValue\(\s*'status'\s*,\s*'exported'\)",
     "absent", "the notifier reads 'exported' but nothing writes it"),
    ("NFR-1 / SP-129", "Payroll and HR role sees only the exported file", r"x_1995110_shift_0\.payroll|payroll_hr_role|role\.payroll",
     "absent", "no payroll role or ACL in the repo; the BRD and SP-129 both say so"),
    ("FR-M15 / SP-116", "Delegated approval honoured in assertReportee and the queue", r"sys_user_delegate|getDelegat|delegate[dD]\w*approv",
     "absent", "the manager widget checks only the configured manager field"),
    ("BRD 5.2 / SP-133", "Direct payroll integration (out of scope)", r"payroll[_ -]?api|rest_message|RESTMessageV2",
     "out-of-scope", "must not be started without a BRD amendment; the check reports if code appears"),
]

# Each entry: (ticket that cites it, ticket it cites, topic the citation claims, sentence for the report).
# A citation is wrong when the cited ticket's real summary does not contain the topic.
REFERENCE_CHECKS = [
    ("SP-129", "SP-82", "acl", "SP-129 cites SP-82 for ACLs"),
    ("SP-124", "SP-60", "working-day", "SP-124 cites SP-60 for the working-day count fix"),
    ("SP-86", "SP-46", "period", "the SP-86 closing comment cites SP-46 for the period-filter guard"),
    ("SP-108", "SP-116", "attachment", "the SP-108 description cites SP-116 as the attachment"),
]


def flag(findings, category, where, detail, severity="finding"):
    findings.append({"category": category, "where": where, "detail": detail, "severity": severity})


def is_notifier(rel):
    return any(name in rel for name in NOTIFIER_NAMES)


def code_files(root):
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix not in CODE_EXT:
            continue
        rel = p.relative_to(root).parts
        if any(part in ("node_modules", ".git", "__pycache__", "analytics") for part in rel):
            continue
        yield p


def evidence(root, pattern, allow_notifier):
    rx = re.compile(pattern, re.IGNORECASE)
    hits = []
    for p in code_files(root):
        rel = str(p.relative_to(root)).replace("\\", "/")
        if not allow_notifier and is_notifier(rel):
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        if rx.search(text):
            hits.append(rel)
    return sorted(hits)


def check_requirements(root, findings, state_out):
    for rid, req, pattern, expected, notes in REQUIREMENTS:
        hits = evidence(root, pattern, allow_notifier=rid in NOTIFIER_COVERS)
        if expected == "out-of-scope":
            if hits:
                state = "UNEXPECTED: out-of-scope code present"
                flag(findings, "out-of-scope-code", rid, "code matches out-of-scope %s: %s" % (req, ", ".join(hits)))
            else:
                state = "out-of-scope"
        elif hits:
            state = "partial" if expected == "partial" else "present"
        else:
            state = expected
        state_out.append({"id": rid, "requirement": req, "state": state, "evidence": hits, "notes": notes})
    for row in state_out:
        if row["state"] == "partial":
            flag(findings, "partial-only", row["id"],
                 "%s: %s" % (row["requirement"], row["notes"]), "info")


def check_references(jira, findings):
    if not jira:
        return
    refs = jira.get("referenced_tickets", {})
    for parent, ref, topic, sentence in REFERENCE_CHECKS:
        entry = refs.get(ref)
        if entry is None:
            flag(findings, "reference-unknown", "%s -> %s" % (parent, ref),
                 "%s, but %s is not in the snapshot" % (sentence, ref))
            continue
        if topic not in entry.get("actual_summary", "").lower():
            flag(findings, "reference-mismatch", "%s -> %s" % (parent, ref),
                 "%s, but %s is '%s'" % (sentence, ref, entry["actual_summary"]))


def check_children(jira, findings):
    if not jira:
        return
    for c in jira.get("children", []):
        if c["key"] == "SP-124" and c["status"] == "Done":
            flag(findings, "done-without-job", "SP-124",
                 "Done, but the scheduled export job it describes is not in the repo; Done cannot be verified here",
                 "info")
        if c["key"] == "SP-125" and c["status"] == "Test":
            flag(findings, "test-without-code", "SP-125",
                 "in Test, but there is no export code in the repo for it to test", "info")


def run(root=ROOT, jira_path=JIRA):
    jira = json.loads(Path(jira_path).read_text(encoding="utf-8")) if jira_path and Path(jira_path).exists() else None
    findings, states = [], []
    check_requirements(root, findings, states)
    check_references(jira, findings)
    check_children(jira, findings)
    return findings, states


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-108 payroll export readiness check")
    p.add_argument("--root", default=str(ROOT))
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, states = run(Path(args.root))
    except (OSError, ValueError, KeyError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps({"requirements": states, "findings": findings}, indent=2))
    else:
        for s in states:
            print("%-20s %-38s %-34s %s" % (s["id"], s["requirement"][:38], s["state"], s["notes"]))
        print()
        for f in findings:
            print("%-8s %-22s %-28s %s" % (f["severity"], f["category"], f["where"], f["detail"]))
        print("items: %d" % len(findings))
    return 1 if any(f["severity"] == "finding" for f in findings) else 0


if __name__ == "__main__":
    sys.exit(main())
