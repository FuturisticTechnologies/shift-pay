#!/usr/bin/env python3
"""SP-143 readiness checker: what the repo, the branch and Jira actually show for the historical-month import.

Read-only. It reads the working tree, the commit subjects on the branch ahead of main, BRD-ShiftPay.md and
sample/jira-SP-143.json, and reports each acceptance criterion as evidence found or missing. It does not
decide the ticket. Findings are graded:

  blocker  the criterion cannot be met by the code as it stands
  gap      evidence is missing or contradicts the ticket
  info     context the reader needs, not a defect

    python analytics/SP-143-historical-import/import_readiness.py          # report
    python analytics/SP-143-historical-import/import_readiness.py --json   # machine-readable

Exit code is 0 whatever the report says; judge readiness from the report, not the exit code.
Output is ASCII only so it prints on a Windows console.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parent
ROOT = PACK.parents[1]
TICKET = "SP-143"
EXPECTED_BRANCH = "feature/SP-143-Import-historical-months-at-go-live"
CODE_SUFFIXES = {".js", ".mjs", ".py", ".html", ".ps1"}
SCAN_SUFFIXES = CODE_SUFFIXES | {".md", ".json", ".scss"}
SKIP_DIRS = {".git", "node_modules", "analytics", "testing"}
MAX_BYTES = 2_000_000
IMPORT_RX = re.compile(r"historical[_ -]?import|back[- ]?load|historical[_ -]?months?", re.I)
RATE_FIRST_RX = re.compile(r"rateMap\[shiftId\]\s*\|\|\s*previous\[shiftId\]")
GUARD_RX = re.compile(r"oldest[- ]first|OutOfOrder|replay order", re.I)


def finding(fid, severity, ac, detail):
    return {"id": fid, "severity": severity, "ac": ac, "detail": detail}


def read_repo(root):
    """Relative posix path -> text for scannable files outside the excluded folders."""
    files = {}
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix not in SCAN_SUFFIXES:
            continue
        rel = p.relative_to(root)
        if any(part in SKIP_DIRS for part in rel.parts) or p.stat().st_size > MAX_BYTES:
            continue
        files[rel.as_posix()] = p.read_text(encoding="utf-8", errors="replace")
    return files


def code_files(files):
    return {p: t for p, t in files.items() if Path(p).suffix in CODE_SUFFIXES}


def check_import_code(files):
    """AC-1/AC-2: some code must import history at all."""
    hits = [p for p, t in code_files(files).items() if IMPORT_RX.search(p) or IMPORT_RX.search(t)]
    if hits:
        return hits, []
    return hits, [finding("import-code-absent", "blocker", "AC-2",
                          "No code file in the repo (outside analytics/ and testing/) contains a historical "
                          "import: searched for historical_import, back-load, historical months.")]


def check_source_tag(files):
    """AC-5: imported rows are tagged source = historical_import."""
    if any("historical_import" in t for t in code_files(files).values()):
        return []
    return [finding("source-tag-absent", "gap", "AC-5",
                    "No code writes source = 'historical_import'; imported rows cannot be told apart from live ones.")]


def check_write_path(files, import_hits):
    """AC-2: history must be written through ShiftPayAggregator.recompute, never by direct insert."""
    if not import_hits:
        return []
    for p in import_hits:
        t = files[p]
        if "ShiftPayAggregator" in t and "recompute(" in t:
            return []
    return [finding("import-bypasses-aggregator", "blocker", "AC-2",
                    "Import code found (%s) but it does not call ShiftPayAggregator.recompute." %
                    ", ".join(import_hits))]


def check_aggregator(files):
    """AC-7: a recompute must not restate a locked month. Catalogue rate first means it does."""
    agg = files.get("Script Includes/ShiftPayAggregator.js")
    if agg is None:
        return [finding("aggregator-absent", "blocker", "AC-2", "Script Includes/ShiftPayAggregator.js not found.")]
    if RATE_FIRST_RX.search(agg):
        return [finding("rate-lock-absent", "blocker", "AC-7",
                        "ShiftPayAggregator._writeSummary prices from the live catalogue first "
                        "(rateMap[shiftId] || previous[shiftId]). Recomputing an imported month after a "
                        "rate change restates it; the snapshot on the row is only a fallback.")]
    return []


def check_replay_order(files):
    """AC-3: oldest-first replay must be enforced in code, not only in the ticket."""
    if any(GUARD_RX.search(t) for t in code_files(files).values()):
        return []
    return [finding("replay-order-unguarded", "gap", "AC-3",
                    "No code refuses out-of-order months; oldest-first exists only in the ticket comments.")]


def check_reconciliation(files):
    """AC-9: reconciliation must cover month, employee and cost centre on pay, hours and headcount."""
    for p, t in code_files(files).items():
        if re.search(r"reconcil", p + t, re.I) and re.search(r"cost[_ ]?cent(re|er)", t, re.I) \
                and re.search(r"headcount", t, re.I):
            return []
    return [finding("reconciliation-month-only", "gap", "AC-9",
                    "No reconciliation tool compares by cost centre and headcount; the only reconcile script "
                    "found is month-level.")]


def check_reports(files):
    """AC-12: the 3 Dec comment says Power BI reports for historical months were created."""
    for p, t in files.items():
        if (p.startswith("Power BI/") or p.startswith("Reporting UI Widget/")) and re.search(r"historical", t, re.I):
            return []
    return [finding("historical-report-absent", "gap", "AC-12",
                    "No Power BI or Reporting file mentions historical months, although the 3 Dec comment says "
                    "reports were created.")]


def check_scope(brd_text):
    """AC-1: BRD 5.2 excludes back-loading. The scope line must exist and be quoted."""
    for line in brd_text.splitlines():
        if re.search(r"back[- ]?load", line, re.I):
            return [finding("scope-out-of-release", "info", "AC-1",
                            "BRD says: " + line.strip()[:160])]
    return [finding("scope-not-stated", "gap", "AC-1", "BRD-ShiftPay.md has no back-loading scope line.")]


def check_branch(current, subjects):
    """AC-11: the branch must be the named one and carry SP-143 work."""
    out = []
    if current != EXPECTED_BRANCH:
        out.append(finding("branch-name-mismatch", "gap", "AC-11",
                           "Checked-out branch is %r, expected %r." % (current, EXPECTED_BRANCH)))
    related = [s for s in subjects if TICKET in s or IMPORT_RX.search(s)]
    if not related:
        out.append(finding("branch-has-no-sp143-commit", "gap", "AC-11",
                           "No commit ahead of main mentions SP-143 or history/import (%d commits checked). "
                           "The 3 Dec comment says the code was pushed to this branch." % len(subjects)))
    return out


def check_done(jira, has_code):
    """AC-11: Done must be backed by code and evidence."""
    if jira.get("status") == "Done" and not has_code:
        return [finding("done-without-code", "blocker", "AC-11",
                        "Jira status is Done (resolved %s) but no import code exists on the branch." %
                        jira.get("resolved", "?"))]
    return []


def check_dev_panel(jira):
    dev = jira.get("development_panel", {})
    if dev.get("stale"):
        return [finding("dev-panel-stale", "info", "AC-11",
                        "Development panel is marked stale: %d branch, last updated %s, %d successful build. "
                        "It cannot confirm the 3 Dec push." % (
                            dev.get("branches", 0), dev.get("branch_last_updated", "?"),
                            dev.get("successful_builds", 0)))]
    return []


def check_open_questions(jira):
    open_q = [q["question"] for q in jira.get("open_questions", []) if not q.get("resolved")]
    if open_q:
        return [finding("open-decisions", "info", "AC-6/AC-9",
                        "%d open question(s) on the ticket: %s" % (len(open_q), " | ".join(open_q)))]
    return []


def assess(files, subjects, current_branch, brd_text, jira):
    import_hits, out = check_import_code(files)
    has_code = bool(import_hits)
    out += check_source_tag(files)
    out += check_write_path(files, import_hits)
    out += check_aggregator(files)
    out += check_replay_order(files)
    out += check_reconciliation(files)
    out += check_reports(files)
    out += check_scope(brd_text)
    out += check_branch(current_branch, subjects)
    out += check_done(jira, has_code)
    out += check_dev_panel(jira)
    out += check_open_questions(jira)
    return out


def git(args):
    try:
        r = subprocess.run(["git", *args], cwd=str(ROOT), capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout.strip() if r.returncode == 0 else None


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--json", action="store_true", help="print findings as JSON")
    args = ap.parse_args(argv)

    files = read_repo(ROOT)
    branch = git(["rev-parse", "--abbrev-ref", "HEAD"]) or ""
    log = git(["log", "--format=%s", "main..HEAD"])
    subjects = log.splitlines() if log else []
    brd_path = ROOT / "BRD-ShiftPay.md"
    brd = brd_path.read_text(encoding="utf-8", errors="replace") if brd_path.exists() else ""
    jira = json.loads((PACK / "sample" / "jira-SP-143.json").read_text(encoding="utf-8"))

    results = assess(files, subjects, branch, brd, jira)
    if args.json:
        print(json.dumps(results, indent=2))
        return 0
    print("SP-143 readiness  branch=%s  files-scanned=%d  commits-ahead-of-main=%d" % (
        branch or "?", len(files), len(subjects)))
    if log is None:
        print("note: git log unavailable; commit checks skipped")
    counts = {}
    for r in results:
        counts[r["severity"]] = counts.get(r["severity"], 0) + 1
        print("[%-7s] %-6s %-30s %s" % (r["severity"], r["ac"], r["id"], r["detail"]))
    print("summary: " + ", ".join("%s=%d" % (k, counts[k]) for k in sorted(counts)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
