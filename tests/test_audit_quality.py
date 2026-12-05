"""SP-27 / SP-29 analyst checks: the audit-export checker must catch every defect it names.

The checker lives in analytics/SP-27-audit/, a folder name the import system
cannot address, so it is loaded by path. Each test states one data-quality
rule from the acceptance criteria and proves the checker enforces it.
"""
import importlib.util
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ANALYTICS = ROOT / "analytics" / "SP-27-audit"
SAMPLE = ANALYTICS / "sample" / "audit-export-sample.csv"

_spec = importlib.util.spec_from_file_location("audit_quality", ANALYTICS / "audit_quality.py")
audit = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(audit)


def good_row(**overrides):
    row = {
        "sys_id": "a1",
        "user": "emp-1",
        "date": "2026-10-05",
        "previous_shift": "day",
        "new_shift": "leave",
        "reason": "Entered on the wrong day",
        "changed_by": "manager-1",
        "changed_on": "2026-10-08 09:14:00",
    }
    row.update(overrides)
    return row


def codes(row):
    return [code for code, _ in audit.row_issues(row)]


def test_a_complete_correction_has_no_issues():
    assert audit.row_issues(good_row()) == []


@pytest.mark.parametrize("field", ["user", "date", "changed_by", "changed_on", "reason"])
def test_every_required_field_is_enforced(field):
    assert (audit.MISSING_FIELD, field) in audit.row_issues(good_row(**{field: "  "}))


def test_a_blank_reason_is_refused_by_the_check():
    # SP-27: the reason is mandatory, so an audit row without one is a finding.
    assert audit.MISSING_FIELD in codes(good_row(reason=""))


def test_a_clear_with_an_empty_new_shift_is_legitimate():
    # A cleared day writes an empty new_shift. That is a valid audit row.
    assert audit.row_issues(good_row(new_shift="", previous_shift="leave")) == []


def test_adding_a_shift_to_an_empty_day_is_legitimate():
    assert audit.row_issues(good_row(previous_shift="", new_shift="day")) == []


def test_a_correction_that_changes_nothing_is_flagged():
    assert audit.NO_CHANGE in codes(good_row(previous_shift="day", new_shift="day"))


@pytest.mark.parametrize("value", ["2026-13-01", "2026-02-30", "05/10/2026", "2026-10-5", "not a date"])
def test_a_malformed_date_is_flagged(value):
    assert audit.BAD_DATE in codes(good_row(date=value))


@pytest.mark.parametrize("value", ["2026-10-08T09:14:00", "08/10/2026 09:14", "yesterday"])
def test_a_malformed_timestamp_is_flagged(value):
    assert audit.BAD_TIMESTAMP in codes(good_row(changed_on=value))


def test_a_timestamp_without_seconds_is_accepted():
    assert audit.parse_timestamp("2026-10-08 09:14") is not None


def test_a_duplicate_row_is_flagged_once_on_the_second_occurrence():
    rows = [good_row(sys_id="a1"), good_row(sys_id="a2")]
    findings, _ = audit.check_rows(rows)
    duplicates = [f for f in findings if f["code"] == audit.DUPLICATE]
    assert len(duplicates) == 1
    assert duplicates[0]["line"] == 2


def test_the_same_day_corrected_at_two_times_is_not_a_duplicate():
    rows = [good_row(), good_row(changed_on="2026-10-09 09:14:00")]
    findings, _ = audit.check_rows(rows)
    assert all(f["code"] != audit.DUPLICATE for f in findings)


def test_summary_counts_corrections_by_manager_and_transition():
    rows = [
        good_row(),
        good_row(sys_id="b", user="emp-2", changed_by="manager-2", new_shift="day", previous_shift="leave"),
        good_row(sys_id="c", user="emp-3", new_shift="", previous_shift="leave"),
    ]
    _, summary = audit.check_rows(rows)
    assert summary["rows"] == 3
    assert summary["corrections_by_manager"] == {"manager-1": 2, "manager-2": 1}
    transitions = dict(summary["transitions"])
    assert transitions[("day", "leave")] == 1
    assert transitions[("leave", "(cleared)")] == 1


def test_reasons_are_counted_case_insensitively():
    rows = [good_row(reason="Wrong day"), good_row(sys_id="x", reason="WRONG DAY")]
    _, summary = audit.check_rows(rows)
    assert summary["top_reasons"][0] == ("wrong day", 2)


def test_the_sample_export_passes_end_to_end(capsys):
    assert audit.main([str(SAMPLE)]) == 0
    out = capsys.readouterr().out
    assert "Audit rows checked: 4" in out
    assert "Rows with findings: 0" in out


def test_main_exits_one_when_a_row_has_a_finding(tmp_path, capsys):
    export = tmp_path / "export.csv"
    export.write_text(
        "user,date,previous_shift,new_shift,reason,changed_by,changed_on\n"
        "emp-1,2026-10-05,day,day,,manager-1,2026-10-08 09:14:00\n",
        encoding="utf-8",
    )
    assert audit.main([str(export)]) == 1
    out = capsys.readouterr().out
    assert audit.NO_CHANGE in out
    assert audit.MISSING_FIELD in out


def test_since_keeps_only_rows_changed_on_or_after_the_date(tmp_path):
    export = tmp_path / "export.csv"
    export.write_text(
        "user,date,previous_shift,new_shift,reason,changed_by,changed_on\n"
        "emp-1,2026-10-05,day,leave,Old,manager-1,2026-09-30 09:00:00\n"
        "emp-1,2026-10-06,day,leave,New,manager-1,2026-10-01 09:00:00\n",
        encoding="utf-8",
    )
    rows = audit.load_rows(str(export), since="2026-10-01")
    assert [r["reason"] for r in rows] == ["New"]


def test_a_byte_order_mark_from_excel_does_not_corrupt_the_first_column(tmp_path):
    export = tmp_path / "export.csv"
    export.write_bytes(
        "﻿user,date,previous_shift,new_shift,reason,changed_by,changed_on\n"
        "emp-1,2026-10-05,day,leave,Reason,manager-1,2026-10-08 09:14:00\n".encode("utf-8")
    )
    rows = audit.load_rows(str(export))
    assert rows[0]["user"] == "emp-1"
