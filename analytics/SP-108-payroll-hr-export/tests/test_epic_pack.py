"""Tests for the SP-108 analyst pack: the export validator and the epic readiness check.

Run from the repo root:
    python -m pytest analytics/SP-108-payroll-hr-export/tests -q
"""
import csv
import sys
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACK))

import epic_check as E  # noqa: E402
import validate_export as V  # noqa: E402

SAMPLE = PACK / "sample"
SUMMARY = SAMPLE / "summary-august.csv"
REFERENCE = SAMPLE / "export-reference.csv"
TIMESHEETS = SAMPLE / "timesheets-august.csv"
MONTH = "2026-08"
APPROVED_ON = {"E001": "2026-09-02", "E002": "2026-09-03"}


def cats(findings):
    return {f["category"] for f in findings}


def read(path):
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def write_export(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(header)
        for r in rows:
            w.writerow(r)
    return path


def reference_header():
    return list(V.BRD_COLUMNS.values())


def reference_rows():
    return [list(r.values()) for r in read(REFERENCE)]


# ---- validator -------------------------------------------------------------------------------

def test_reference_export_is_clean():
    assert V.validate(REFERENCE, SUMMARY, TIMESHEETS, MONTH) == []


def test_naive_export_of_all_summary_rows_is_caught(tmp_path):
    # The double-count the validator exists to catch: every summary row, week rows included,
    # for approved employees, with the total column left at 0.
    dates = {"E001": "2026-09-02", "E002": "2026-09-03"}
    rows = []
    for r in read(SUMMARY):
        if r["user_id"] not in dates:
            continue
        rows.append([r["employee_name"], r["user_id"], r["manager"], MONTH, r["shift_type"],
                     r["count"], r["rate_snapshot"], r["currency"], r["amount"], "0", dates[r["user_id"]]])
    naive = write_export(tmp_path / "naive.csv", reference_header(), rows)
    found = cats(V.validate(naive, SUMMARY, TIMESHEETS, MONTH))
    assert {"duplicate-line", "line-mismatch", "total-mismatch"} <= found


def test_unapproved_employee_in_export_is_flagged(tmp_path):
    rows = reference_rows() + [["Chen Wu", "E003", "Priya Nair", MONTH, "Day shift", "8", "500", "INR",
                                "4000", "4000", "2026-09-04"]]
    export = write_export(tmp_path / "e.csv", reference_header(), rows)
    assert "unapproved-included" in cats(V.validate(export, SUMMARY, TIMESHEETS, MONTH))


def test_missing_brd_column_stops_the_run(tmp_path):
    header = [h for h in reference_header() if h != "Approval date"]
    rows = [r[:-1] for r in reference_rows()]
    export = write_export(tmp_path / "e.csv", header, rows)
    assert cats(V.validate(export, SUMMARY, TIMESHEETS, MONTH)) == {"missing-column"}


def test_total_that_does_not_equal_subtotals_is_flagged(tmp_path):
    rows = reference_rows()
    rows[0][9] = "10000"  # Asha Rao total; her subtotals sum to 10500
    export = write_export(tmp_path / "e.csv", reference_header(), rows)
    assert "total-mismatch" in cats(V.validate(export, SUMMARY, TIMESHEETS, MONTH))


def test_identical_rerun_is_accepted_and_changed_rerun_is_not(tmp_path):
    same = write_export(tmp_path / "same.csv", reference_header(), reference_rows())
    assert V.validate(REFERENCE, SUMMARY, TIMESHEETS, MONTH, rerun=same) == []
    changed = write_export(tmp_path / "changed.csv", reference_header(), reference_rows()[:-1])
    assert "rerun-differs" in cats(V.validate(REFERENCE, SUMMARY, TIMESHEETS, MONTH, rerun=changed))


def test_byte_order_mark_is_reported(tmp_path):
    export = tmp_path / "bom.csv"
    text = REFERENCE.read_text(encoding="utf-8")
    export.write_bytes(b"\xef\xbb\xbf" + text.encode("utf-8"))
    assert "bom-present" in cats(V.validate(export, SUMMARY, TIMESHEETS, MONTH))


# ---- readiness check: the real repo ----------------------------------------------------------

def test_epic_check_flags_every_wrong_ticket_citation():
    findings, _ = E.run(root=ROOT)
    wrong = {f["where"] for f in findings if f["category"] == "reference-mismatch"}
    assert wrong == {"SP-129 -> SP-82", "SP-124 -> SP-60", "SP-86 -> SP-46", "SP-108 -> SP-116"}


def test_epic_check_finds_no_out_of_scope_payroll_code_in_repo():
    findings, states = E.run(root=ROOT)
    assert not [f for f in findings if f["category"] == "out-of-scope-code"]
    row = next(s for s in states if s["id"] == "BRD 5.2 / SP-133")
    assert row["state"] == "out-of-scope"


def test_snapshot_has_the_children_the_pack_reports_on():
    import json
    snap = json.loads((SAMPLE / "jira-SP-108.json").read_text(encoding="utf-8"))
    keys = {c["key"]: c["status"] for c in snap["children"]}
    assert keys["SP-124"] == "Done" and keys["SP-125"] == "Test" and keys["SP-129"] == "To Do"


# ---- readiness check: detectors on synthetic repos -------------------------------------------

def states_for(root):
    _, states = E.run(root=root, jira_path=None)
    return {s["id"]: s["state"] for s in states}


def test_empty_repo_reports_absent_partial_and_out_of_scope(tmp_path):
    s = states_for(tmp_path)
    assert s["FR-X1"] == "absent"
    assert s["FR-X6"] == "partial"
    assert s["BRD 5.2 / SP-133"] == "out-of-scope"


def test_scheduled_export_job_in_repo_is_detected(tmp_path):
    (tmp_path / "jobs").mkdir()
    (tmp_path / "jobs" / "x.js").write_text("var j = new ExportJob();\n", encoding="utf-8")
    assert states_for(tmp_path)["FR-X1"] == "present"


def test_notifier_is_not_evidence_of_an_approved_only_export(tmp_path):
    (tmp_path / "Script Includes").mkdir()
    (tmp_path / "Script Includes" / "ShiftPayExportNotifier.js").write_text(
        "if (status === 'approved') { export(); }\n", encoding="utf-8")
    assert states_for(tmp_path)["FR-X2 / BR-X4"] == "absent"


def test_notifier_is_evidence_for_the_notification_row(tmp_path):
    (tmp_path / "Script Includes").mkdir()
    (tmp_path / "Script Includes" / "ShiftPayExportNotifier.js").write_text(
        "gs.eventQueue('x_1995110_shift_0.export.completed', run);\n", encoding="utf-8")
    assert states_for(tmp_path)["FR-X7 / NF-5 / NF-6"] == "partial"


def test_out_of_scope_integration_code_raises_a_finding(tmp_path):
    (tmp_path / "x.js").write_text("var r = new RESTMessageV2();\n", encoding="utf-8")
    findings, _ = E.run(root=tmp_path, jira_path=None)
    assert "out-of-scope-code" in cats(findings)


def test_correct_citation_is_not_flagged(tmp_path):
    jira = {"referenced_tickets": {"SP-82": {"actual_summary": "ACL rules for the payroll role"}},
            "children": []}
    findings = []
    E.check_references(jira, findings)
    assert not [f for f in findings if f["category"] == "reference-mismatch"]
