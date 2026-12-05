"""Tests for the SP-125 analyst pack: the rerun readiness check, the QA scenario map and the Node simulation.

Run from the repo root:
    python -m pytest analytics/SP-125-rerun-never-double-counts/tests -q
"""
import csv
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACK))

import rerun_repo_check as C  # noqa: E402

SAMPLE = PACK / "sample"
SIMULATION = PACK / "tests" / "rerun-simulation.test.mjs"
ALLOWED_STATUS = {"automated", "instance-only", "open-question"}


def cats(findings):
    return {f["category"] for f in findings}


def scenarios():
    with open(SAMPLE / "qa-scenarios.csv", newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


# ---- the real repo ----------------------------------------------------------------------------

def test_repo_has_no_code_that_replaces_an_export_file():
    findings, states = C.run(root=ROOT)
    row = next(s for s in states if s["id"] == "file replace")
    assert row["state"] == "export-file-absent"
    assert "export-file-absent" in cats(findings)


def test_log_table_is_named_but_not_created():
    findings, states = C.run(root=ROOT)
    assert next(s for s in states if s["id"] == "log entry")["state"] == "table-not-created"
    assert "log-table-not-created" in cats(findings)


def test_aggregator_recompute_is_delete_then_insert():
    findings, states = C.run(root=ROOT)
    assert next(s for s in states if s["id"] == "summary recompute")["state"] == "delete-then-insert"
    assert "recompute-not-found" not in cats(findings)


def test_rerun_reprices_is_reported_as_an_open_question_not_a_failure():
    findings, _ = C.run(root=ROOT)
    rep = [f for f in findings if f["category"] == "reprices-on-rerun"]
    assert rep and all(f["severity"] == "info" for f in rep)


def test_ticket_in_test_with_no_qa_result_is_flagged():
    findings, _ = C.run(root=ROOT)
    assert "qa-results-missing" in cats(findings)


def test_real_repo_exit_code_is_nonzero_because_findings_exist():
    assert C.main(["--root", str(ROOT)]) == 1


# ---- the snapshot and the scenario map --------------------------------------------------------

def test_snapshot_records_test_status_and_no_qa_result():
    jira = json.loads((SAMPLE / "jira-SP-125.json").read_text(encoding="utf-8"))
    assert jira["status"] == "Test"
    assert jira["qa_results_recorded"] is False
    assert jira["parent"]["key"] == "SP-108"


def test_scenario_map_covers_all_seven_ticket_scenarios_plus_the_rate_question():
    rows = scenarios()
    assert [r["n"] for r in rows] == [str(i) for i in range(1, 9)]
    assert {r["status"] for r in rows} <= ALLOWED_STATUS


def test_every_automated_scenario_names_its_simulation_test():
    simulated = SIMULATION.read_text(encoding="utf-8")
    for r in scenarios():
        if r["status"] == "automated":
            assert r["test_name"] in simulated, r["qa_scenario"]


def test_instance_only_scenarios_say_why_they_cannot_run_here():
    for r in scenarios():
        if r["status"] == "instance-only":
            assert r["how_checked"].strip(), r["qa_scenario"]


# ---- detectors on synthetic repos -------------------------------------------------------------

def test_export_replace_code_in_repo_is_detected(tmp_path):
    (tmp_path / "jobs").mkdir()
    (tmp_path / "jobs" / "exp.js").write_text("writeExportFile(run);\n", encoding="utf-8")
    findings, states = C.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "file replace")["state"] == "present"
    assert "export-file-absent" not in cats(findings)


def test_log_table_written_by_code_is_detected(tmp_path):
    (tmp_path / "a.js").write_text("new GlideRecord('x_1995110_shift_0_export_run');\n", encoding="utf-8")
    _, states = C.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "log entry")["state"] == "present"


def test_notifier_naming_the_log_table_does_not_count_as_writing_it(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ShiftPayExportNotifier.js").write_text("var RUN = 'x_1995110_shift_0_export_run';\n", encoding="utf-8")
    _, states = C.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "log entry")["state"] == "table-not-created"


def test_recompute_without_delete_is_flagged(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ShiftPayAggregator.js").write_text("function recompute(){ ins.insert(); }\n", encoding="utf-8")
    findings, _ = C.run(root=tmp_path, jira_path=None)
    assert "recompute-not-found" in cats(findings)


# ---- the Node simulation, run for real --------------------------------------------------------

@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_node_simulation_passes():
    proc = subprocess.run(["node", "--test", str(SIMULATION)], cwd=str(ROOT),
                          capture_output=True, text=True, timeout=120)
    assert proc.returncode == 0, proc.stdout + proc.stderr
