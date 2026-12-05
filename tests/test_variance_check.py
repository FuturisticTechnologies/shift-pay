"""SP-134 analyst checks: the variance checker must recompute the report correctly and
catch every defect it names.

The checker lives in analytics/SP-134-variance-report/, a folder name the import
system cannot address, so it is loaded by path. Expected values are written out
by hand so the tests do not depend on the checker agreeing with itself.
"""
import csv
import importlib.util
import pathlib
from decimal import Decimal

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ANALYTICS = ROOT / "analytics" / "SP-134-variance-report"
SUMMARY = ANALYTICS / "sample" / "summary-export-sample.csv"
REPORT = ANALYTICS / "sample" / "report-export-sample.csv"

_spec = importlib.util.spec_from_file_location("variance_check", ANALYTICS / "variance_check.py")
vc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(vc)

SUMMARY_HEADER = "u_user,u_period_type,u_year,u_month,u_currency,u_amount"


def month_row(user, y, m, currency, amount, period="month"):
    return {"u_user": user, "u_period_type": period, "u_year": str(y), "u_month": str(m),
            "u_currency": currency, "u_amount": str(amount)}


def recompute(rows, **kwargs):
    totals, findings, skipped = vc.read_summary(rows)
    expected = vc.recompute(totals, Decimal(str(kwargs.get("threshold", "0.25"))),
                            kwargs.get("baseline_months", 3), kwargs.get("min_months", 1))
    return expected, findings, skipped


def steady(user="emp-1", currency="AAA", last=130):
    return [month_row(user, 2026, 6, currency, 100), month_row(user, 2026, 7, currency, 100),
            month_row(user, 2026, 8, currency, 100), month_row(user, 2026, 9, currency, last)]


def status_of(expected, user, currency, y, m):
    return expected[(user, currency, y, m)]["status"]


# ---- the sample: recomputation agrees with the report ----

def test_the_sample_report_matches_the_independent_recomputation(capsys):
    assert vc.main([str(SUMMARY), "--report", str(REPORT)]) == 0
    out = capsys.readouterr().out
    assert "Variance rows recomputed: 16" in out
    assert "Report compared: yes" in out


def test_the_sample_splits_into_each_status():
    rows = list(csv.DictReader(open(SUMMARY, encoding="utf-8")))
    totals, _, _ = vc.read_summary(rows)
    expected = vc.recompute(totals, Decimal("0.25"), 3, 1)
    summary = vc.summarise(expected)
    assert summary["statuses"] == {"within": 9, "no-baseline": 5, "increase": 1, "decrease": 1}


# ---- a wrong report is caught ----

def test_a_tampered_status_is_a_report_mismatch(tmp_path, capsys):
    report = tmp_path / "report.csv"
    text = REPORT.read_text(encoding="utf-8").replace(
        "emp-1,2026,9,AAA,130,3,100,30,0.3,increase",
        "emp-1,2026,9,AAA,130,3,100,30,0.3,within")
    report.write_text(text, encoding="utf-8")
    assert vc.main([str(SUMMARY), "--report", str(report)]) == 1
    out = capsys.readouterr().out
    assert vc.REPORT_MISMATCH in out
    assert "status within, recomputed increase" in out


def test_a_wrong_current_total_is_a_report_mismatch(tmp_path, capsys):
    report = tmp_path / "report.csv"
    text = REPORT.read_text(encoding="utf-8").replace(
        "emp-4,2026,9,AAA,0,3,300,-300,-1,decrease",
        "emp-4,2026,9,AAA,50,3,300,-250,-0.83,decrease")
    report.write_text(text, encoding="utf-8")
    assert vc.main([str(SUMMARY), "--report", str(report)]) == 1
    assert "current 50" in capsys.readouterr().out


def test_a_report_row_with_no_summary_behind_it_is_extra(tmp_path):
    report = tmp_path / "report.csv"
    report.write_text(
        "userId,year,month,currency,current,baselineMonths,baseline,variance,variancePct,status\n"
        "ghost,2026,9,AAA,10,3,10,0,0,within\n",
        encoding="utf-8")
    assert vc.main([str(SUMMARY), "--report", str(report)]) == 1


def test_a_summary_row_missing_from_the_report_is_flagged(tmp_path, capsys):
    report = tmp_path / "report.csv"
    lines = REPORT.read_text(encoding="utf-8").splitlines()
    report.write_text("\n".join(l for l in lines if not l.startswith("emp-3,2026,5")) + "\n", encoding="utf-8")
    assert vc.main([str(SUMMARY), "--report", str(report)]) == 1
    assert vc.MISSING_IN_REPORT in capsys.readouterr().out


# ---- the money rules ----

def test_week_rows_are_ignored_and_never_summed():
    rows = steady() + [month_row("emp-1", 2026, 9, "AAA", 500, period="week")]
    expected, _, skipped = recompute(rows)
    assert skipped == 1
    assert expected[("emp-1", "AAA", 2026, 9)]["current"] == Decimal("130.00")


def test_a_row_that_is_not_month_money_is_skipped_not_counted():
    rows = steady() + [month_row("emp-1", 2026, 9, "AAA", 999, period="")]
    expected, _, skipped = recompute(rows)
    assert skipped == 1
    assert expected[("emp-1", "AAA", 2026, 9)]["current"] == Decimal("130.00")


def test_currencies_stay_apart():
    rows = steady() + [month_row("emp-1", 2026, 9, "BBB", 999)]
    expected, _, _ = recompute(rows)
    assert expected[("emp-1", "BBB", 2026, 9)]["status"] == "no-baseline"
    assert expected[("emp-1", "AAA", 2026, 9)]["current"] == Decimal("130.00")


def test_an_empty_currency_is_flagged_and_kept_apart():
    rows = [month_row("emp-2", 2026, 9, "", 50)]
    _, findings, _ = recompute(rows)
    assert vc.NO_CURRENCY in [f["code"] for f in findings]


def test_a_negative_amount_is_flagged():
    _, findings, _ = recompute([month_row("emp-1", 2026, 9, "AAA", -5)])
    assert vc.NEGATIVE_AMOUNT in [f["code"] for f in findings]


def test_a_bad_month_is_flagged_and_not_guessed():
    _, findings, _ = recompute([{"u_user": "emp-1", "u_period_type": "month", "u_year": "2026",
                                 "u_month": "13", "u_currency": "AAA", "u_amount": "5"}])
    assert vc.BAD_PERIOD in [f["code"] for f in findings]


def test_a_bad_amount_is_flagged():
    _, findings, _ = recompute([month_row("emp-1", 2026, 9, "AAA", "abc")])
    assert vc.BAD_AMOUNT in [f["code"] for f in findings]


# ---- the rules themselves ----

def test_a_move_exactly_at_the_threshold_is_flagged():
    up, _, _ = recompute(steady(last=125))
    assert status_of(up, "emp-1", "AAA", 2026, 9) == "increase"
    down, _, _ = recompute(steady(last=75))
    assert status_of(down, "emp-1", "AAA", 2026, 9) == "decrease"


def test_the_threshold_is_configurable():
    expected, _, _ = recompute(steady(last=130), threshold="0.5")
    assert status_of(expected, "emp-1", "AAA", 2026, 9) == "within"


def test_a_missing_calendar_month_is_not_zero():
    rows = [month_row("emp-3", 2026, 2, "AAA", 100), month_row("emp-3", 2026, 4, "AAA", 100),
            month_row("emp-3", 2026, 5, "AAA", 100)]
    expected, _, _ = recompute(rows)
    may = expected[("emp-3", "AAA", 2026, 5)]
    assert may["baselineMonths"] == 2
    assert may["baseline"] == Decimal("100.00")


def test_an_unpaid_month_with_a_row_lowers_the_baseline():
    rows = [month_row("emp-4", 2026, 6, "AAA", 100), month_row("emp-4", 2026, 7, "AAA", 0),
            month_row("emp-4", 2026, 8, "AAA", 100), month_row("emp-4", 2026, 9, "AAA", 100)]
    expected, _, _ = recompute(rows)
    sep = expected[("emp-4", "AAA", 2026, 9)]
    assert sep["baseline"] == Decimal("66.67")
    assert sep["status"] == "increase"


def test_the_baseline_window_crosses_a_year_end():
    rows = [month_row("emp-1", 2026, 10, "AAA", 100), month_row("emp-1", 2026, 11, "AAA", 100),
            month_row("emp-1", 2026, 12, "AAA", 100), month_row("emp-1", 2027, 1, "AAA", 150)]
    expected, _, _ = recompute(rows)
    assert expected[("emp-1", "AAA", 2027, 1)]["baseline"] == Decimal("100.00")
    assert expected[("emp-1", "AAA", 2027, 1)]["status"] == "increase"


def test_a_zero_baseline_has_no_percentage_and_zero_to_pay_is_an_increase():
    rows = [month_row("emp-6", 2026, 6, "AAA", 0), month_row("emp-6", 2026, 7, "AAA", 0),
            month_row("emp-6", 2026, 8, "AAA", 0), month_row("emp-6", 2026, 9, "AAA", 50)]
    expected, _, _ = recompute(rows)
    sep = expected[("emp-6", "AAA", 2026, 9)]
    assert sep["variancePct"] is None
    assert sep["status"] == "increase"


def test_too_little_history_is_no_baseline():
    expected, _, _ = recompute([month_row("emp-5", 2026, 9, "AAA", 500)])
    sep = expected[("emp-5", "AAA", 2026, 9)]
    assert sep["status"] == "no-baseline"
    assert sep["baseline"] is None


def test_a_full_decrease_to_zero_is_minus_one():
    rows = steady("emp-7", last=0)
    expected, _, _ = recompute(rows)
    sep = expected[("emp-7", "AAA", 2026, 9)]
    assert sep["variancePct"] == Decimal("-1.0000") or sep["variancePct"] == Decimal("-1")
    assert sep["status"] == "decrease"


def test_the_report_export_is_read_without_error():
    with open(REPORT, newline="", encoding="utf-8") as handle:
        rows = vc.read_report(list(csv.DictReader(handle)))
    assert rows[("emp-1", "AAA", 2026, 9)]["status"] == "increase"
