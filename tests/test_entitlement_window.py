"""SP-34 analyst checks: the entitlement-window checker must catch every defect it names.

The checker lives in analytics/SP-34-entitlement-window/, a folder name the
import system cannot address, so it is loaded by path. The expected dates are
written out by hand so the tests do not depend on the checker agreeing with
itself.
"""
import importlib.util
import pathlib
from datetime import date

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ANALYTICS = ROOT / "analytics" / "SP-34-entitlement-window"
SAMPLE = ANALYTICS / "sample" / "entitlement-export-sample.csv"

_spec = importlib.util.spec_from_file_location("window_check", ANALYTICS / "window_check.py")
window = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(window)


def good_row(**overrides):
    # Friday 2 Oct 2026 grant: seven weekdays later is Tuesday 13 Oct.
    row = {
        "sys_id": "w1",
        "u_user": "emp-1",
        "oc_date": "2026-10-02",
        "u_oc_window_end": "2026-10-13",
        "u_oc_entry": "oc-entry-1",
        "u_co_entry": "",
        "u_co_date": "",
    }
    row.update(overrides)
    return row


def codes(row):
    return [code for code, _ in window.row_findings(row)]


# ---- the weekday arithmetic (AC-1, AC-2) ----

@pytest.mark.parametrize(
    "start, expected",
    [
        (date(2026, 10, 2), date(2026, 10, 13)),    # Fri -> Tue
        (date(2026, 10, 5), date(2026, 10, 14)),    # Mon -> Wed
        (date(2026, 10, 8), date(2026, 10, 19)),    # Thu over a long weekend -> Mon
        (date(2026, 12, 30), date(2027, 1, 8)),     # across a year end
    ],
)
def test_add_weekdays_skips_weekends(start, expected):
    assert window.add_weekdays(start, 7) == expected


def test_add_weekdays_never_lands_on_a_weekend():
    day = date(2026, 1, 1)
    for _ in range(200):
        day = window.add_weekdays(day, 1)
        assert day.weekday() < 5


# ---- a correct row (AC-1 to AC-3) ----

def test_a_correct_open_window_has_no_findings():
    assert window.row_findings(good_row()) == []


def test_a_correct_consumed_window_has_no_findings():
    row = good_row(u_co_entry="co-entry-1", u_co_date="2026-10-09")
    assert window.row_findings(row) == []


# ---- AC-1 / AC-2: the window length ----

def test_a_calendar_day_window_is_named_as_such():
    # The defect SP-34 exists to prevent: seven calendar days from Friday 2 Oct is Friday 9 Oct.
    row = good_row(u_oc_window_end="2026-10-09")
    assert window.CALENDAR_DAY_WINDOW in codes(row)


def test_a_window_of_the_wrong_length_is_flagged():
    row = good_row(u_oc_window_end="2026-10-20")
    assert window.WRONG_WINDOW_LENGTH in codes(row)


def test_a_window_ending_on_a_weekend_is_flagged_as_wrong():
    row = good_row(u_oc_window_end="2026-10-11")   # a Sunday
    assert window.WRONG_WINDOW_LENGTH in codes(row)


# ---- AC-3: the consuming CO ----

def test_a_co_on_the_grant_day_is_flagged():
    row = good_row(u_co_entry="co-entry-1", u_co_date="2026-10-02")
    assert window.CO_NOT_AFTER_OC in codes(row)


def test_a_co_after_the_window_is_flagged():
    row = good_row(u_co_entry="co-entry-1", u_co_date="2026-10-14")
    assert window.CO_AFTER_WINDOW in codes(row)


def test_a_co_on_the_last_day_of_the_window_is_accepted():
    row = good_row(u_co_entry="co-entry-1", u_co_date="2026-10-13")
    assert window.row_findings(row) == []


def test_a_co_on_a_weekend_is_flagged():
    row = good_row(u_co_entry="co-entry-1", u_co_date="2026-10-10")   # Saturday
    assert window.CO_ON_WEEKEND in codes(row)


def test_a_consumption_with_no_entry_link_is_half_linked():
    row = good_row(u_co_date="2026-10-09")
    assert window.HALF_LINKED in codes(row)


def test_an_entry_link_with_no_consumption_date_is_half_linked():
    row = good_row(u_co_entry="co-entry-1")
    assert window.HALF_LINKED in codes(row)


# ---- required fields and dates ----

def test_a_missing_employee_is_flagged():
    assert window.MISSING_FIELD in codes(good_row(u_user=""))


@pytest.mark.parametrize("value", ["2026-13-01", "02/10/2026", "", "not a date"])
def test_a_malformed_grant_date_is_flagged(value):
    assert window.BAD_DATE in codes(good_row(oc_date=value))


def test_a_malformed_window_end_is_flagged():
    assert window.BAD_DATE in codes(good_row(u_oc_window_end="13-10-2026"))


# ---- duplicates and the summary ----

def test_the_same_grant_twice_is_flagged_once_on_the_second_row():
    rows = [good_row(sys_id="w1"), good_row(sys_id="w2")]
    findings, _ = window.check_rows(rows)
    duplicates = [f for f in findings if f["code"] == window.DUPLICATE_WINDOW]
    assert len(duplicates) == 1
    assert duplicates[0]["line"] == 2


def test_summary_separates_consumed_from_open_and_counts_expired():
    rows = [
        good_row(),                                                       # open, expires 13 Oct
        good_row(sys_id="w2", u_user="emp-2", oc_date="2026-10-05",
                 u_oc_window_end="2026-10-14",
                 u_co_entry="co-entry-2", u_co_date="2026-10-07"),        # consumed
    ]
    _, summary = window.check_rows(rows, as_of=date(2026, 12, 3))
    assert summary["consumed"] == 1
    assert summary["open"] == 1
    assert summary["open_by_user"] == {"emp-1": 1}
    assert summary["expired_unused"] == 1


def test_expired_count_is_none_without_an_as_of_date():
    _, summary = window.check_rows([good_row()])
    assert summary["expired_unused"] is None


# ---- the command line ----

def test_the_sample_export_passes_end_to_end(capsys):
    assert window.main([str(SAMPLE), "--as-of", "2026-12-03"]) == 0
    out = capsys.readouterr().out
    assert "Entitlement rows checked: 4" in out
    assert "Rows with findings: 0" in out
    assert "Open but already expired: 3" in out


def test_main_exits_one_and_names_the_defect(tmp_path, capsys):
    export = tmp_path / "export.csv"
    export.write_text(
        "sys_id,u_user,oc_date,u_oc_window_end,u_oc_entry,u_co_entry,u_co_date\n"
        "w1,emp-1,2026-10-02,2026-10-09,oc-1,,\n",
        encoding="utf-8",
    )
    assert window.main([str(export)]) == 1
    out = capsys.readouterr().out
    assert window.CALENDAR_DAY_WINDOW in out


def test_an_invalid_as_of_is_refused(capsys):
    with pytest.raises(SystemExit):
        window.main([str(SAMPLE), "--as-of", "03/12/2026"])


def test_a_byte_order_mark_does_not_corrupt_the_first_column(tmp_path):
    export = tmp_path / "export.csv"
    export.write_bytes(
        "﻿sys_id,u_user,oc_date,u_oc_window_end,u_oc_entry,u_co_entry,u_co_date\n"
        "w1,emp-1,2026-10-02,2026-10-13,oc-1,,\n".encode("utf-8")
    )
    rows = window.load_rows(str(export))
    assert rows[0]["u_user"] == "emp-1"
