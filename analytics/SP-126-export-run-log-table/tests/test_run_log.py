"""Tests for the SP-126 analyst pack: the run log contract, the proposed table and the code's field lists.

Run from the repo root:
    python -m pytest analytics/SP-126-export-run-log-table/tests -q
"""
import copy
import json
import sys
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACK))

import run_log_schema as S  # noqa: E402

SAMPLE = PACK / "sample"
RECORDS = json.loads((SAMPLE / "run-records.json").read_text(encoding="utf-8"))
TABLE = json.loads((SAMPLE / "run-log-table.json").read_text(encoding="utf-8"))
REQUIREMENTS = json.loads((SAMPLE / "brd-run-log-requirements.json").read_text(encoding="utf-8"))
NOTIFIER_FIELDS, _ = S.code_fields(S.NOTIFIER)
_, INSTALLER_FIELDS = S.code_fields(S.INSTALLER)


def cats(findings):
    return {f["category"] for f in findings}


def check(record):
    return S.validate_record(copy.deepcopy(record), set())


def good(month):
    # A copy: tests edit the record to break it, and must not leak the edit into later tests.
    return copy.deepcopy(next(r for r in RECORDS if r["target_month"] == month))


# ---- the code's own field lists ---------------------------------------------------------------

def test_notifier_declares_six_run_fields():
    assert NOTIFIER_FIELDS == ["period_label", "target_record", "exception_summary",
                               "exception_detail", "excluded_count", "excluded_list"]


def test_installer_probes_the_same_six_fields_the_notifier_writes():
    assert INSTALLER_FIELDS == NOTIFIER_FIELDS


def test_notifier_does_not_write_the_fields_fr_x6_asks_for():
    _, states = S.run(root=ROOT)[0], S.run(root=ROOT)[1]
    missing = {s["field"] for s in states if s["notifier"] == "not-written"}
    assert missing == {"target_month", "timesheet_count", "total_value", "status", "started_on", "finished_on"}


def test_installer_would_install_a_table_missing_the_new_fields():
    findings, _, _ = S.run(root=ROOT)
    info = [f for f in findings if f["category"] == "installer-does-not-probe"]
    assert info and info[0]["severity"] == "info"
    assert "total_value" in info[0]["detail"]


# ---- the proposed table -----------------------------------------------------------------------

def test_proposed_table_defines_every_field_the_brd_requires():
    names = {c["name"] for c in TABLE["columns"]}
    assert {r["field"] for r in REQUIREMENTS} <= names


def test_proposed_table_has_no_u_prefixed_columns():
    assert not [c["name"] for c in TABLE["columns"] if c["name"].startswith("u_")]


def test_proposed_table_is_keyed_by_target_month():
    assert TABLE["key"] == ["target_month"]


def test_total_value_is_per_currency():
    total = next(c for c in TABLE["columns"] if c["name"] == "total_value")
    assert total["shape"] == "per_currency_list"


def test_u_prefixed_column_in_a_table_is_flagged():
    t = copy.deepcopy(TABLE)
    t["columns"].append({"name": "u_status", "type": "String"})
    findings = []
    S.check_table(t, REQUIREMENTS, findings)
    assert "u-prefix" in cats(findings)


def test_scalar_total_is_flagged():
    t = copy.deepcopy(TABLE)
    next(c for c in t["columns"] if c["name"] == "total_value")["shape"] = "scalar"
    findings = []
    S.check_table(t, REQUIREMENTS, findings)
    assert "total-not-per-currency" in cats(findings)


def test_table_missing_a_required_field_is_flagged():
    t = copy.deepcopy(TABLE)
    t["columns"] = [c for c in t["columns"] if c["name"] != "excluded_list"]
    findings = []
    S.check_table(t, REQUIREMENTS, findings)
    assert "table-missing-field" in cats(findings)


# ---- the sample records pass the contract -----------------------------------------------------

@pytest.mark.parametrize("record", RECORDS, ids=lambda r: r["target_month"])
def test_sample_records_pass(record):
    assert check(record) == []


def test_sample_records_have_one_row_per_month():
    findings = []
    seen = set()
    for r in RECORDS:
        findings.extend(S.validate_record(copy.deepcopy(r), seen))
    assert findings == []


# ---- each rule, broken on purpose -------------------------------------------------------------

def test_success_without_attached_record_is_flagged():
    r = good("2026-08")
    r["target_record"] = ""
    assert "success-without-record" in cats(check(r))


def test_excluded_count_must_match_the_list():
    r = good("2026-08")
    r["excluded_count"] = 2
    assert "excluded-mismatch" in cats(check(r))


def test_zero_excluded_must_say_none():
    r = good("2026-07")
    r["excluded_list"] = "Someone"
    assert "excluded-mismatch" in cats(check(r))


def test_currency_repeated_in_total_is_flagged():
    r = good("2026-07")
    r["total_value"] = [{"currency": "INR", "amount": "1"}, {"currency": "INR", "amount": "2"}]
    assert "currency-repeated" in cats(check(r))


def test_total_without_currency_is_flagged():
    r = good("2026-07")
    r["total_value"] = [{"amount": "1"}]
    assert "currency-missing" in cats(check(r))


def test_non_numeric_amount_is_flagged():
    r = good("2026-07")
    r["total_value"] = [{"currency": "INR", "amount": "lots"}]
    assert "amount-not-number" in cats(check(r))


def test_unknown_status_is_flagged():
    r = good("2026-08")
    r["status"] = "done"
    assert "unknown-status" in cats(check(r))


def test_failed_run_needs_a_summary():
    r = good("2026-06")
    r["exception_summary"] = ""
    assert "failed-without-summary" in cats(check(r))


def test_failed_run_may_not_know_its_count():
    r = good("2026-06")
    assert r["timesheet_count"] is None
    assert check(r) == []


def test_completed_status_with_unknown_exclusions_is_flagged():
    r = good("2026-08")
    r["status"] = "completed"
    r["excluded_count"] = None
    r["excluded_list"] = "Could not be determined. Check the timesheets for this month."
    assert "completed-with-unknown-exclusions" in cats(check(r))


def test_blank_count_must_be_labelled_unknown():
    r = good("2026-08")
    r["excluded_count"] = None
    r["excluded_list"] = "Chen Wu - not approved"
    assert "excluded-unknown-unlabelled" in cats(check(r))


def test_no_approved_timesheets_cannot_show_a_value():
    r = good("2026-08")
    r["status"] = "no_approved_timesheets"
    r["target_record"] = ""
    assert "empty-run-has-value" in cats(check(r))


def test_no_target_record_status_cannot_have_a_record():
    r = good("2026-08")
    r["status"] = "no_target_record"
    assert "no-record-but-record-set" in cats(check(r))


def test_duplicate_month_is_flagged_so_a_rerun_must_replace():
    seen = set()
    findings = []
    findings.extend(S.validate_record(copy.deepcopy(good("2026-08")), seen))
    findings.extend(S.validate_record(copy.deepcopy(good("2026-08")), seen))
    assert "duplicate-month" in cats(findings)


def test_bad_month_format_is_flagged():
    r = good("2026-08")
    r["target_month"] = "2026-8"
    assert "month-format" in cats(check(r))


def test_negative_count_is_flagged():
    r = good("2026-08")
    r["timesheet_count"] = -1
    assert "bad-count" in cats(check(r))


# ---- the run as a whole -----------------------------------------------------------------------

def test_real_repo_run_reports_the_known_gaps():
    findings, _, n = S.run(root=ROOT)
    assert n == 3
    assert "notifier-does-not-write" in cats(findings)
    assert "table-missing-field" not in cats(findings)


def test_cli_exit_is_nonzero_because_the_code_does_not_write_the_brd_fields():
    assert S.main([]) == 1


def test_cli_bad_table_path_exits_2(tmp_path):
    assert S.main(["--table", str(tmp_path / "missing.json")]) == 2


def test_jira_snapshot_is_to_do_with_no_development_link():
    jira = json.loads((SAMPLE / "jira-SP-126.json").read_text(encoding="utf-8"))
    assert jira["status"] == "To Do"
    assert jira["development"]["branches"] == []
    assert jira["parent"]["key"] == "SP-108"
