#!/usr/bin/env python3
"""SP-68 data-analyst check: SETUP.md's three-track install runbook.

Jira SP-68 (Done, subtask of SP-67) says SETUP.md splits the Power BI demo, the test pack and
widget deployment into independent tracks, each listing only its own dependencies, with an explicit
statement that most of the repository has no build step.

This checker tests the runbook against the repo it describes:
  * the four tracks exist, and each names only its own dependencies
  * the "no build step" statement is present
  * every repo path the runbook names exists, or is a ZIP-only file the runbook says is absent from git
  * no credential value is written into the runbook
  * the Python probe order in the runbook matches the runner
  * the "nine automated cases" claim matches the test-case register
  * claims about the repo's own tooling (no root test runner) hold
  * claims agree with other tickets' Done status (SP-58)

    python install_check.py          # exit 0 nothing flagged, 1 findings, 2 unreadable input

Standard library only. The ZIP-only list is the one piece of judgement: those files travel in the
folder ZIP and are gitignored, so their absence from a clone is expected, not a defect.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[2]
JIRA_SNAPSHOT = PACK / "sample" / "jira-SP-68.json"

# Gitignored, or created at run time, and carried only in the folder ZIP (SETUP "What the ZIP already contains").
ZIP_ONLY = (
    "connection.txt",
    "testing/automation/.env",
    "testing/automation/node_modules",
    "Power BI/ShiftPay.pbix",
    "testing/automation/.auth",
)

# Dependencies each track may name. Track D (rebuild) is out of scope for the leak rule.
TRACK_FORBIDDEN = {
    "A": [r"pip install", r"npx ", r"npm install", r"winget install", r"Power BI Desktop", r"python-docx"],
    "B": [r"pip install", r"npx ", r"npm install", r"python-docx", r"Playwright"],
    "C": [r"Power BI Desktop", r"Microsoft Store", r"\.pbix"],
}

PATH_EXTS = (".ps1", ".mjs", ".py", ".csv", ".json", ".md", ".pbix", ".pbit", ".txt", ".env")


def flag(findings, category, where, detail):
    findings.append({"category": category, "where": where, "detail": detail})


def split_sections(text):
    """(title, body) for each level-2 heading. Level-3 headings stay inside their parent body."""
    parts = re.split(r"^## (.+)$", text, flags=re.M)
    return [(parts[i].strip(), parts[i + 1]) for i in range(1, len(parts) - 1, 2)]


def track_bodies(text):
    bodies = {}
    for title, body in split_sections(text):
        m = re.match(r"Track ([A-D]) —", title)
        if m:
            bodies[m.group(1)] = body
    return bodies


def block(text, heading):
    """Body of a heading (level 2 or 3) up to the next heading of level 1 to 3."""
    m = re.search(r"^#{2,3} " + re.escape(heading) + r"[^\n]*\n(.*?)(?=^#{1,3} |\Z)", text, flags=re.M | re.S)
    return m.group(1) if m else None


def check_tracks(text, findings):
    bodies = track_bodies(text)
    for t in "ABCD":
        if t not in bodies:
            flag(findings, "track-missing", "SETUP.md", "no '## Track %s' section" % t)
    decision = block(text, "First: decide which track you need") or ""
    for t in "ABCD":
        if "**%s**" % t not in decision:
            flag(findings, "decision-table-incomplete", "SETUP.md decision table", "track %s is not in the table" % t)
    if "Nothing to install" not in bodies.get("A", ""):
        flag(findings, "track-a-not-zero-install", "SETUP.md Track A", "Track A no longer says it needs nothing installed")
    for t, patterns in TRACK_FORBIDDEN.items():
        body = bodies.get(t, "")
        hits = [pat for pat in patterns if re.search(pat, body)]
        if hits:
            flag(findings, "track-dependency-leak", "SETUP.md Track %s" % t,
                 "names %s, which are not dependencies of track %s" % (", ".join(map(repr, hits)), t))
    no_need = block(text, "What this repo does NOT need") or ""
    if not re.search(r"no build step", no_need, re.I):
        flag(findings, "no-build-statement-missing", "SETUP.md 'What this repo does NOT need'",
             "the explicit 'no build step' statement is gone")


def path_candidates(text):
    out = []
    for tok in re.findall(r"`([^`]+)`", text):
        if any(x in tok for x in ("://", "%", "<", "$", "{", "*")):
            continue
        if tok.endswith(PATH_EXTS) or tok.endswith("/"):
            out.append(tok)
            continue
        for word in tok.split():
            if word.endswith(PATH_EXTS) and ("/" in word or "\\" in word or word.startswith(".")):
                out.append(word)
    return out


def check_paths(root, text, findings, info):
    for raw in sorted(set(path_candidates(text))):
        p = raw.replace("\\", "/")
        if p.startswith("./"):
            p = p[2:]
        p = p.rstrip("/")
        if any(p == z or p.startswith(z + "/") for z in ZIP_ONLY):
            info.append({"category": "zip-only-expected-absent", "where": p,
                         "detail": "carried in the folder ZIP, gitignored or created at run time"})
        elif not (root / p).exists():
            flag(findings, "path-missing", p, "SETUP.md names this path and it is not in the repo")


def check_credentials(text, findings):
    for m in re.finditer(r"SN_PASSWORD\s*=\s*([^\s`]+)", text):
        if not m.group(1).startswith("<"):
            flag(findings, "credential-literal", "SETUP.md", "a credential value is written into the runbook")


def check_probe(root, text, findings):
    mjs = (root / "testing" / "automation" / "run-case.mjs").read_text(encoding="utf-8")
    m = re.search(r"\[((?:\s*'[^']+'\s*,?)+)\]\s*\.find", mjs)
    code = re.findall(r"'([^']+)'", m.group(1)) if m else []
    s = re.search(r"tries\s+`(\w+)`,\s+then\s+`(\w+)`,\s+then\s+`(\w+)`", text)
    doc = list(s.groups()) if s else []
    if not code or code != doc:
        flag(findings, "probe-order-drift", "SETUP.md Track C vs run-case.mjs",
             "runbook says %s, runner probes %s" % (doc, code))


def automated_ids(tc_text):
    ids, cur = set(), None
    for line in tc_text.splitlines():
        h = re.match(r"### (TC-SP-\d{3}) ", line)
        if h:
            cur = h.group(1)
            continue
        if cur and re.match(r"\|\s*\*\*Status\*\*\s*\|\s*AUTOMATED\b", line):
            ids.add(cur)
            cur = None
    return ids


def check_automated(root, text, findings):
    tc = (root / "testing" / "TEST-CASES-SHIFTPAY.md").read_text(encoding="utf-8")
    actual = automated_ids(tc)
    m = re.search(r"Nine cases are automated,\s+`TC-SP-(\d{3})`\s+through\s+`TC-SP-(\d{3})`", text)
    if not m:
        flag(findings, "automated-claim-missing", "SETUP.md Track C", "the 'nine cases are automated' sentence is gone")
        return
    lo, hi = int(m.group(1)), int(m.group(2))
    claimed = {"TC-SP-%03d" % i for i in range(lo, hi + 1)}
    if claimed != actual or len(actual) != 9:
        flag(findings, "automated-set-drift", "SETUP.md Track C vs TEST-CASES",
             "runbook names %s; register marks %s AUTOMATED" % (sorted(claimed), sorted(actual)))


def root_runner_evidence(root):
    ev = []
    for name in ("pytest.ini", "pyproject.toml", "setup.cfg", "tox.ini", "conftest.py"):
        if (root / name).exists():
            ev.append(name)
    wf = root / ".github" / "workflows"
    if wf.is_dir():
        for f in sorted(wf.glob("*.y*ml")):
            if re.search(r"^\s*(run:\s*)?pytest\s*$", f.read_text(encoding="utf-8"), re.M):
                ev.append(".github/workflows/%s runs pytest" % f.name)
    tests = root / "tests"
    if tests.is_dir() and any(tests.glob("test_*.py")):
        ev.append("tests/ holds pytest modules")
    return ev


def check_root_runner(root, text, findings):
    no_need = block(text, "What this repo does NOT need") or ""
    if re.search(r"no test runner at the root", no_need, re.I):
        ev = root_runner_evidence(root)
        if ev:
            flag(findings, "claim-contradicted", "SETUP.md 'What this repo does NOT need'",
                 "says there is no test runner at the root; the repo has: %s" % "; ".join(ev))


def check_cross_ticket(text, jira_path, findings):
    if not jira_path or not Path(jira_path).exists():
        return
    snap = json.loads(Path(jira_path).read_text(encoding="utf-8"))
    sp58 = snap.get("related", {}).get("SP-58", {})
    flat = re.sub(r"\s+", " ", text)  # the sentence wraps across lines in SETUP.md
    if sp58.get("status") == "Done" and "No holiday schedule is configured on this instance" in flat:
        flag(findings, "cross-ticket-stale", "SETUP.md Track A",
             "says no holiday schedule is configured; Jira SP-58 is Done and says the property was created")


def run(root=ROOT, jira_path=JIRA_SNAPSHOT):
    text = (root / "SETUP.md").read_text(encoding="utf-8")
    findings, info = [], []
    check_tracks(text, findings)
    check_paths(root, text, findings, info)
    check_credentials(text, findings)
    check_probe(root, text, findings)
    check_automated(root, text, findings)
    check_root_runner(root, text, findings)
    check_cross_ticket(text, jira_path, findings)
    return findings, info


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-68 three-track install runbook check")
    p.add_argument("--root", default=str(ROOT), help="repo root (default: this repo)")
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, info = run(Path(args.root))
    except (OSError, ValueError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps({"findings": findings, "expected_absent": info}, indent=2))
    else:
        for i in info:
            print("%-26s %-34s %s" % (i["category"], i["where"], i["detail"]))
        for f in findings:
            print("%-26s %-34s %s" % (f["category"], f["where"], f["detail"]))
        print("findings: %d; expected-absent ZIP-only paths: %d" % (len(findings), len(info)))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
