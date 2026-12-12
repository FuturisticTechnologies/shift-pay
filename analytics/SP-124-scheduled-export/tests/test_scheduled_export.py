"""Tests for the SP-124 analyst pack: the Nth-working-day calculator and the repo readiness check.

Run from the repo root:
    python -m pytest analytics/SP-124-scheduled-export/tests -q
"""
import csv
import datetime as dt
import json
import sys
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACK))

import nth_working_day as W  # noqa: E402
import repo_readiness as R  # noqa: E402

SAMPLE = PACK / "sample"
HOLIDAYS = SAMPLE / "holidays-sample.csv"


def sample_holidays():
    return W.load_holidays(HOLIDAYS)


def expected_rows():
    with open(SAMPLE / "expected-run-dates.csv", newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


# ---- calculator: the acceptance table -------------------------------------------------------

@pytest.mark.parametrize("row", expected_rows(), ids=lambda r: "%s-n%s-%s" % (r["period"], r["n"], r["holiday_set"]))
def test_run_date_matches_hand_computed_table(row):
    holidays = sample_holidays() if row["holiday_set"] == "sample" else frozenset()
    got = W.run_date_for_period(row["period"], int(row["n"]), holidays)
    assert got.isoformat() == row["expected_run_date"], row["reason"]


def test_default_n_is_the_third_working_day():
    assert W.DEFAULT_N == 3
    assert W.run_date_for_period("2026-11") == dt.date(2026, 12, 3)


def test_run_always_falls_in_the_month_after_the_period():
    for row in expected_rows():
        run = W.run_date_for_period(row["period"], int(row["n"]))
        py, pm = W.parse_period(row["period"])
        ny, nm = W.next_month(py, pm)
        assert (run.year, run.month) == (ny, nm)


def test_december_rolls_into_january_of_next_year():
    assert W.run_date_for_period("2026-12", 3) == dt.date(2027, 1, 5)


def test_weekend_and_holiday_are_both_skipped():
    hol = {dt.date(2026, 12, 2)}
    assert W.is_working_day(dt.date(2026, 12, 1), hol)
    assert not W.is_working_day(dt.date(2026, 12, 2), hol)
    assert not W.is_working_day(dt.date(2026, 12, 5), hol)  # Saturday


def test_n_beyond_the_month_raises_instead_of_guessing():
    with pytest.raises(ValueError):
        W.nth_working_day(2026, 2, 21)


def test_n_below_one_is_rejected():
    with pytest.raises(ValueError):
        W.nth_working_day(2026, 12, 0)


def test_bad_period_is_rejected():
    for bad in ("2026-13", "2026", "26-11", "2026-1-1", ""):
        with pytest.raises(ValueError):
            W.parse_period(bad)


def test_holiday_csv_with_a_bad_date_is_rejected(tmp_path):
    bad = tmp_path / "h.csv"
    bad.write_text("date,name\n2026-02-30,Impossible day\n", encoding="utf-8")
    with pytest.raises(ValueError):
        W.load_holidays(bad)


def test_cli_prints_the_run_date(capsys):
    assert W.main(["--period", "2026-11", "--holidays", str(HOLIDAYS)]) == 0
    assert capsys.readouterr().out.strip() == "2026-12-04"


def test_cli_bad_input_exits_2(capsys):
    assert W.main(["--period", "nope"]) == 2


# ---- readiness: the real repo -------------------------------------------------------------

def test_repo_has_no_scheduled_job_and_the_check_says_so():
    findings, states = R.run(root=ROOT)
    row = next(s for s in states if s["id"] == "FR-X1")
    assert row["state"] == "job-absent"
    assert any(f["category"] == "job-absent" for f in findings)


def test_calendar_working_day_helper_is_weekends_only():
    findings, states = R.run(root=ROOT)
    assert next(s for s in states if s["id"] == "BR-X8 (client)")["state"] == "weekends-only"
    assert any(f["category"] == "client-ignores-holidays" for f in findings)


def test_no_server_side_nth_working_day_function():
    _, states = R.run(root=ROOT)
    assert next(s for s in states if s["id"] == "BR-X8 (server)")["state"] == "absent"


def test_holiday_source_is_reported_as_instance_dependent():
    findings, _ = R.run(root=ROOT)
    assert any(f["category"] == "instance-dependent" and f["severity"] == "info" for f in findings)


def test_done_ticket_with_open_pr_and_wrong_citation_are_flagged():
    findings, _ = R.run(root=ROOT)
    cats = {f["category"] for f in findings}
    assert "open-pr-with-failed-build" in cats
    assert "reference-mismatch" in cats


# ---- readiness: detectors on synthetic repos ----------------------------------------------

def test_scheduled_job_in_repo_is_detected(tmp_path):
    (tmp_path / "jobs").mkdir()
    (tmp_path / "jobs" / "exp.js").write_text("var j = new ExportJob();\n", encoding="utf-8")
    findings, states = R.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "FR-X1")["state"] == "present"
    assert not any(f["category"] == "job-absent" for f in findings)


def test_helper_that_checks_holidays_is_not_flagged(tmp_path):
    cal = tmp_path / "Employee Calendar UI Widget"
    cal.mkdir()
    (cal / "widget.clientscript.js").write_text(
        "function nthWorkingDayKey(y, m, n) {\n"
        "  if (isHoliday(d)) continue;\n"
        "}\n", encoding="utf-8")
    _, states = R.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "BR-X8 (client)")["state"] == "excludes-holidays"


def test_function_body_extraction_stops_at_the_matching_brace():
    text = "function a() { if (x) { y(); } }\nfunction b() { holiday(); }"
    assert R.function_body(text, "a") == "function a() { if (x) { y(); } }"
    assert R.function_body(text, "missing") is None


def test_snapshot_records_the_open_pr_and_the_citation():
    jira = json.loads((SAMPLE / "jira-SP-124.json").read_text(encoding="utf-8"))
    assert jira["status"] == "Done"
    assert jira["development"]["pull_requests"][0]["state"] == "OPEN"
    assert jira["dependencies_claimed"]["SP-60"]["actual_summary"].startswith("Repeatable deployment")
