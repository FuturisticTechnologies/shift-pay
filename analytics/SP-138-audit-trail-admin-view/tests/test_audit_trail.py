"""Tests for the SP-138 analyst pack: the audit trail contract and the source readiness check.

Run from the repo root:
    python -m pytest analytics/SP-138-audit-trail-admin-view/tests -q
"""
import copy
import json
import sys
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACK))

import audit_sources as A  # noqa: E402
import audit_trail_contract as T  # noqa: E402

SAMPLE = json.loads((PACK / "sample" / "events-sample.json").read_text(encoding="utf-8"))


def cats(findings):
    return {f["category"] for f in findings}


def approval(**over):
    e = {"id": "A-1", "kind": "approval", "when": "2026-09-02 10:15:00", "who": "Priya Nair",
         "user": "Asha Rao", "month": "2026-08", "approver": "Priya Nair"}
    e.update(over)
    return e


def correction(**over):
    e = {"id": "C-1", "kind": "correction", "when": "2026-09-02 11:30:00", "who": "Priya Nair",
         "user": "Asha Rao", "date": "2026-08-05", "previous_shift": "Day shift", "new_shift": "On call",
         "reason": "Covered the rota"}
    e.update(over)
    return e


# ---- the contract: one event ------------------------------------------------------------------

def test_well_formed_events_have_no_problems():
    for e in (approval(), correction(),
              {"id": "R", "kind": "rejection", "when": "2026-09-01 16:05:00", "who": "P", "user": "C",
               "month": "2026-08", "approver": "P", "comment": "fix it"},
              {"id": "E", "kind": "export", "when": "2026-09-03 09:00:42", "who": "system",
               "month": "2026-08", "outcome": "completed"}):
        assert T.problems(e) == [], e


def test_unknown_kind_is_refused():
    assert T.problems(approval(kind="login")) == ["unknown kind 'login'"]


def test_missing_source_id_is_refused():
    assert "no source id" in T.problems(approval(id=""))


@pytest.mark.parametrize("when", ["2026-09-02", "2026-09-02T10:15:00", "02/09/2026 10:15:00", ""])
def test_bad_timestamp_is_refused(when):
    assert any("when must be" in p for p in T.problems(approval(when=when)))


def test_blank_actor_is_refused():
    assert "no actor (who)" in T.problems(approval(who="  "))


def test_rejection_without_comment_is_refused():
    e = {"id": "R", "kind": "rejection", "when": "2026-09-01 16:05:00", "who": "P", "user": "C",
         "month": "2026-08", "approver": "P", "comment": ""}
    assert "rejection needs comment" in T.problems(e)


def test_correction_without_reason_is_refused():
    assert "correction needs reason" in T.problems(correction(reason=""))


def test_correction_may_clear_a_day_with_blank_new_shift():
    assert T.problems(correction(new_shift="", previous_shift="Day shift")) == []


def test_correction_may_log_from_empty_with_blank_previous_shift():
    assert T.problems(correction(previous_shift="")) == []


def test_correction_date_must_be_a_real_date():
    assert any("correction date" in p for p in T.problems(correction(date="2026-02-30")))


def test_export_outcome_must_be_a_notifier_outcome():
    e = {"id": "E", "kind": "export", "when": "2026-09-03 09:00:42", "who": "system", "month": "2026-08",
         "outcome": "done"}
    assert any("not one of the notifier" in p for p in T.problems(e))


def test_month_must_be_yyyy_mm():
    assert any("month must be" in p for p in T.problems(approval(month="2026-8")))


# ---- the contract: merging --------------------------------------------------------------------

def test_sample_merges_in_time_order_with_the_bad_row_held_back():
    events, rejected = T.merge(SAMPLE)
    assert [e["id"] for e in events] == [
        "RUN-2026-07", "REJ-001", "APR-001", "COR-001", "RUN-2026-08", "APR-002"]
    assert [r["event"]["id"] for r in rejected] == ["COR-002"]


def test_merge_never_drops_a_bad_row_silently():
    events, rejected = T.merge({"s": [approval(), approval(id="", who="")]})
    assert len(events) == 1 and len(rejected) == 1
    assert rejected[0]["problems"]


def test_merge_does_not_change_its_inputs():
    before = copy.deepcopy(SAMPLE)
    events, _ = T.merge(SAMPLE)
    events[0]["who"] = "changed"
    assert SAMPLE == before


def test_ties_on_time_sort_by_kind_then_id_so_the_order_is_stable():
    a = approval(id="B", when="2026-09-02 10:00:00")
    b = approval(id="A", when="2026-09-02 10:00:00")
    c = correction(id="Z", when="2026-09-02 10:00:00")
    first, _ = T.merge({"s": [a, b, c]})
    second, _ = T.merge({"s": [c, b, a]})
    assert [e["id"] for e in first] == [e["id"] for e in second] == ["A", "B", "Z"]


def test_merge_records_which_source_each_event_came_from():
    events, _ = T.merge({"approvals": [approval()]})
    assert events[0]["source"] == "approvals"


# ---- the contract: filters --------------------------------------------------------------------

def test_user_filter_keeps_only_that_employees_events_and_drops_exports():
    events, _ = T.merge(SAMPLE)
    mine = T.filter_events(events, user="Asha Rao")
    assert {e["id"] for e in mine} == {"APR-001", "COR-001"}


def test_month_filter_reads_a_correction_by_its_date():
    events, _ = T.merge(SAMPLE)
    august = T.filter_events(events, month="2026-08")
    assert "COR-001" in {e["id"] for e in august}
    assert "RUN-2026-07" not in {e["id"] for e in august}


def test_kind_filter():
    events, _ = T.merge(SAMPLE)
    assert {e["kind"] for e in T.filter_events(events, kind="export")} == {"export"}


def test_filtered_results_are_copies_not_the_originals():
    events, _ = T.merge(SAMPLE)
    out = T.filter_events(events, kind="approval")
    out[0]["who"] = "changed"
    assert events[[e["id"] for e in events].index(out[0]["id"])]["who"] != "changed"


def test_no_filter_returns_everything():
    events, _ = T.merge(SAMPLE)
    assert len(T.filter_events(events)) == len(events)


# ---- the sources, on the real repo ------------------------------------------------------------

def test_correction_audit_row_carries_every_field_the_view_needs():
    _, states = A.run(root=ROOT)
    assert next(s for s in states if s["id"] == "day corrections")["state"] == "complete"


def test_approval_history_has_no_log_and_resubmission_erases_the_decision():
    findings, states = A.run(root=ROOT)
    assert next(s for s in states if s["id"] == "approval history")["state"] == "no-log"
    assert next(s for s in states if s["id"] == "resubmit clears decision")["state"] == "yes"
    assert {"approval-log-absent", "approval-erased-on-resubmit"} <= cats(findings)


def test_export_history_has_no_source_yet():
    findings, states = A.run(root=ROOT)
    assert next(s for s in states if s["id"] == "export history")["state"] == "run-log-absent"
    assert "export-history-absent" in cats(findings)


def test_ticket_cites_sp81_for_approvals_but_sp81_is_the_export():
    findings, _ = A.run(root=ROOT)
    mismatch = [f for f in findings if f["category"] == "reference-mismatch"]
    assert mismatch and "SP-81" in mismatch[0]["where"]


def test_view_is_not_built_yet_and_that_is_informational():
    findings, states = A.run(root=ROOT)
    assert next(s for s in states if s["id"] == "admin view")["state"] == "absent"
    assert next(f for f in findings if f["category"] == "view-absent")["severity"] == "info"


# ---- the sources, on synthetic repos ----------------------------------------------------------

def _manager(tmp_path, body):
    w = tmp_path / "Manager Approval UI Widget"
    w.mkdir(parents=True, exist_ok=True)
    (w / "widget.server-script.js").write_text(body, encoding="utf-8")


def test_correction_writer_missing_a_field_is_flagged(tmp_path):
    _manager(tmp_path, """
  function writeAudit(userId, date, prevShift, newShift, reason) {
    var gr = new GlideRecord(TABLE_AUDIT);
    gr.setValue('user', userId);
    gr.setValue('date', date);
    gr.setValue('previous_shift', prevShift);
    gr.setValue('new_shift', newShift);
    gr.setValue('changed_by', USER_ID);
    gr.setValue('changed_on', new GlideDateTime());
  }
  function history() { au.orderByDesc('changed_on'); }
""")
    findings, states = A.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "day corrections")["state"] == "partial"
    detail = next(f for f in findings if f["category"] == "correction-audit-fields")["detail"]
    assert "reason" in detail


def test_history_not_ordered_by_time_is_informational(tmp_path):
    _manager(tmp_path, """
  function writeAudit(a,b,c,d,e){ gr.setValue('user'); gr.setValue('date'); gr.setValue('previous_shift');
    gr.setValue('new_shift'); gr.setValue('reason'); gr.setValue('changed_by'); gr.setValue('changed_on'); }
  function history(){ au.orderBy('date'); }
""")
    findings, _ = A.run(root=tmp_path, jira_path=None)
    f = next(f for f in findings if f["category"] == "history-not-ordered")
    assert f["severity"] == "info"


def test_approval_log_table_in_code_is_detected(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ApprovalLog.js").write_text("new GlideRecord('x_1995110_shift_0_approval_log');\n", encoding="utf-8")
    findings, states = A.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "approval history")["state"] == "log-present"
    assert "approval-log-absent" not in cats(findings)


def test_export_run_table_written_by_code_is_detected(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ExportRun.js").write_text("new GlideRecord('x_1995110_shift_0_export_run');\n", encoding="utf-8")
    _, states = A.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "export history")["state"] == "run-log-present"


def test_notifier_naming_the_run_table_is_not_a_run_log(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ShiftPayExportNotifier.js").write_text("var RUN = 'x_1995110_shift_0_export_run';\n", encoding="utf-8")
    _, states = A.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "export history")["state"] == "run-log-absent"


def test_audit_view_file_is_detected(tmp_path):
    w = tmp_path / "Audit Trail UI Widget"
    w.mkdir()
    (w / "widget.template.html").write_text("<div></div>", encoding="utf-8")
    _, states = A.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "admin view")["state"] == "present"


def test_clearing_the_approver_on_resubmit_is_detected(tmp_path):
    cal = tmp_path / "Employee Calendar UI Widget"
    cal.mkdir()
    (cal / "widget.server-script.js").write_text("gr.setValue('approver', '');\n", encoding="utf-8")
    findings, _ = A.run(root=tmp_path, jira_path=None)
    assert "approval-erased-on-resubmit" in cats(findings)


def test_contract_self_check_reports_one_rejection():
    assert T.main([]) == 1
