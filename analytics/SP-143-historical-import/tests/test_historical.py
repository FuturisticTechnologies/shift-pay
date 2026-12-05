"""Tests for historical_contract.py: the import rules from the SP-143 data comment (1 Dec)."""
import copy
import datetime as dt
import json
import sys
from decimal import Decimal
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACK))

import historical_contract as hc  # noqa: E402

SAMPLE = json.loads((PACK / "sample" / "import-sample.json").read_text(encoding="utf-8"))


def fresh():
    return copy.deepcopy(SAMPLE)


# ---- rate on the shift date ------------------------------------------------

def test_rate_is_taken_on_shift_date_not_month_start():
    h = SAMPLE["rate_history"]
    assert hc.rate_for("day", dt.date(2026, 6, 30), h) == (Decimal("500"), "INR")
    assert hc.rate_for("day", dt.date(2026, 7, 1), h) == (Decimal("550"), "INR")


def test_rate_effective_date_is_inclusive():
    h = SAMPLE["rate_history"]
    assert hc.rate_for("day", dt.date(2026, 7, 1), h)[0] == Decimal("550")


def test_no_rate_before_first_effective_date():
    assert hc.rate_for("day", dt.date(2025, 12, 31), SAMPLE["rate_history"]) is None


def test_unknown_shift_type_has_no_rate():
    assert hc.rate_for("night", dt.date(2026, 5, 1), SAMPLE["rate_history"]) is None


# ---- pre-load validation ---------------------------------------------------

def test_sample_validates_clean_for_every_month():
    s = fresh()
    for month, block in s["months"].items():
        assert hc.validate_rows(block["rows"], month, s["master"], s["rate_history"]) == [], month


def test_unknown_employee_refused():
    s = fresh()
    rows = [{"employee_id": "ZZ", "date": "2026-05-04", "shift_type": "day", "hours": "8"}]
    cats = [c for c, _ in hc.validate_rows(rows, "2026-05", s["master"], s["rate_history"])]
    assert cats == ["unknown-employee"]


def test_date_outside_month_refused():
    s = fresh()
    rows = [{"employee_id": "E1", "date": "2026-06-01", "shift_type": "day", "hours": "8"}]
    cats = [c for c, _ in hc.validate_rows(rows, "2026-05", s["master"], s["rate_history"])]
    assert cats == ["date-outside-month"]


def test_duplicate_shift_refused():
    s = fresh()
    row = {"employee_id": "E1", "date": "2026-05-04", "shift_type": "day", "hours": "8"}
    cats = [c for c, _ in hc.validate_rows([row, dict(row)], "2026-05", s["master"], s["rate_history"])]
    assert cats == ["duplicate-shift"]


def test_missing_rate_refused():
    s = fresh()
    rows = [{"employee_id": "E1", "date": "2025-01-02", "shift_type": "day", "hours": "8"}]
    cats = [c for c, _ in hc.validate_rows(rows, "2025-01", s["master"], s["rate_history"])]
    assert cats == ["no-rate"]


def test_bad_date_refused():
    s = fresh()
    rows = [{"employee_id": "E1", "date": "04/05/2026", "shift_type": "day", "hours": "8"}]
    cats = [c for c, _ in hc.validate_rows(rows, "2026-05", s["master"], s["rate_history"])]
    assert cats == ["bad-date"]


def test_bad_month_format_refused():
    s = fresh()
    assert hc.validate_rows([], "2026-5", s["master"], s["rate_history"])[0][0] == "month-format"


# ---- pricing and tagging ----------------------------------------------------

def test_priced_rows_carry_rate_currency_and_source_tag():
    s = fresh()
    priced = hc.price_rows(s["months"]["2026-07"]["rows"], s["rate_history"], s["import_date"])
    for r in priced:
        assert r["source"] == "historical_import"
        assert r["import_date"] == "2026-12-04"
        assert r["currency"] == "INR"
        assert r["amount"] == "550"


def test_price_rows_does_not_mutate_input():
    s = fresh()
    before = copy.deepcopy(s["months"]["2026-05"]["rows"])
    hc.price_rows(s["months"]["2026-05"]["rows"], s["rate_history"], s["import_date"])
    assert s["months"]["2026-05"]["rows"] == before


# ---- reconciliation ----------------------------------------------------------

def _priced(month):
    s = fresh()
    return s, hc.price_rows(s["months"][month]["rows"], s["rate_history"], s["import_date"])


@pytest.mark.parametrize("month", ["2026-05", "2026-06", "2026-07"])
def test_clean_sample_reconciles_with_no_differences(month):
    s, priced = _priced(month)
    assert hc.reconcile(priced, s["master"], s["months"][month]["source"]) == []


def test_hours_mismatch_is_reported_exactly():
    s, priced = _priced("2026-05")
    src = copy.deepcopy(s["months"]["2026-05"]["source"])
    src["by_employee"][0]["hours"] = "21"
    cats = [d[0] for d in hc.reconcile(priced, s["master"], src)]
    assert "employee-hours" in cats


def test_pay_within_tolerance_is_not_reported():
    s, priced = _priced("2026-05")
    src = copy.deepcopy(s["months"]["2026-05"]["source"])
    src["by_employee"][1]["pay"] = "1000.4"
    assert hc.reconcile(priced, s["master"], src) == []


def test_pay_beyond_tolerance_is_reported():
    s, priced = _priced("2026-05")
    src = copy.deepcopy(s["months"]["2026-05"]["source"])
    src["by_employee"][1]["pay"] = "1002"
    cats = [d[0] for d in hc.reconcile(priced, s["master"], src)]
    assert "employee-pay" in cats


def test_offsetting_errors_are_caught_by_cost_centre_not_month():
    """Why the ticket asks for three levels: a month total can hide two errors that cancel."""
    s, priced = _priced("2026-05")
    src = copy.deepcopy(s["months"]["2026-05"]["source"])
    # E1 is 1000 too high, E2 is 1000 too low: month total is unchanged.
    src["by_employee"][0]["pay"] = "1000"
    src["by_employee"][1]["pay"] = "2000"
    cats = [d[0] for d in hc.reconcile(priced, s["master"], src)]
    assert "month-pay" not in cats
    assert "cost-centre-pay" in cats
    assert "employee-pay" in cats


def test_headcount_mismatch_is_reported():
    s, priced = _priced("2026-06")
    src = copy.deepcopy(s["months"]["2026-06"]["source"])
    src["by_employee"].append({"employee_id": "E2", "hours": "0", "pay": "0"})
    cats = [d[0] for d in hc.reconcile(priced, s["master"], src)]
    assert "month-headcount" in cats


# ---- store: order, idempotence, locking ------------------------------------

def test_replay_oldest_first_is_accepted():
    s = fresh()
    st = hc.HistoricalStore()
    for m in sorted(s["months"]):
        st.load(m, hc.price_rows(s["months"][m]["rows"], s["rate_history"], s["import_date"]))
    assert st.latest == "2026-07"


def test_out_of_order_month_refused():
    s = fresh()
    st = hc.HistoricalStore()
    st.load("2026-06", hc.price_rows(s["months"]["2026-06"]["rows"], s["rate_history"], s["import_date"]))
    with pytest.raises(hc.OutOfOrder):
        st.load("2026-05", hc.price_rows(s["months"]["2026-05"]["rows"], s["rate_history"], s["import_date"]))


def test_reload_of_same_month_replaces_never_adds():
    s = fresh()
    st = hc.HistoricalStore()
    priced = hc.price_rows(s["months"]["2026-05"]["rows"], s["rate_history"], s["import_date"])
    st.load("2026-05", priced)
    first = st.pay("2026-05")
    st.load("2026-05", priced)
    st.load("2026-05", priced)
    assert st.pay("2026-05") == first == Decimal("3000")
    assert len(st.months["2026-05"]) == 4


def test_reload_of_earlier_loaded_month_is_allowed_when_it_already_exists():
    s = fresh()
    st = hc.HistoricalStore()
    for m in sorted(s["months"]):
        st.load(m, hc.price_rows(s["months"][m]["rows"], s["rate_history"], s["import_date"]))
    st.load("2026-05", hc.price_rows(s["months"]["2026-05"]["rows"], s["rate_history"], s["import_date"]))
    assert st.pay("2026-05") == Decimal("3000")


def test_loaded_month_is_not_restated_by_later_rate_change():
    s = fresh()
    st = hc.HistoricalStore()
    st.load("2026-05", hc.price_rows(s["months"]["2026-05"]["rows"], s["rate_history"], s["import_date"]))
    before = st.pay("2026-05")
    s["rate_history"][0]["rate"] = "9999"  # a later change to the rate table
    assert st.pay("2026-05") == before == Decimal("3000")


def test_year_to_date_sums_loaded_months_up_to_month():
    s = fresh()
    st = hc.HistoricalStore()
    for m in sorted(s["months"]):
        st.load(m, hc.price_rows(s["months"][m]["rows"], s["rate_history"], s["import_date"]))
    assert st.year_to_date("2026-06") == Decimal("3000") + Decimal("2000")
    assert st.year_to_date("2026-07") == Decimal("3000") + Decimal("2000") + Decimal("1100")


def test_bad_month_name_refused_by_store():
    st = hc.HistoricalStore()
    with pytest.raises(ValueError):
        st.load("2026/05", [])


# ---- end to end --------------------------------------------------------------

def test_cli_main_on_sample_exits_zero(capsys):
    assert hc.main() == 0
    out = capsys.readouterr().out
    assert "2026-05 loaded 4 rows" in out
    assert "reconciliation differences: 0" in out
