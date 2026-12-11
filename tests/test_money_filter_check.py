"""SP-44: the period-filter checker (analytics/SP-44-period-filter/money_filter_check.py).

The checker is loaded by path because its folder name has hyphens. Each rule is proven on a
small synthetic template written to tmp_path, and the shipped template and the two summary
samples are checked for the results the pack documents.
"""
import importlib.util
import json
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "analytics" / "SP-44-period-filter"
TEMPLATE = ROOT / "Power BI" / "ShiftPay-Reports.pbit"
README = ROOT / "Power BI" / "README.md"
GOOD = PACK / "sample" / "summary-period-sample.csv"
BAD = PACK / "sample" / "summary-bad-sample.csv"

_spec = importlib.util.spec_from_file_location("money_filter_check", PACK / "money_filter_check.py")
mf = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mf)

MONTH = 'FactPay[u_period_type] = "month"'
RULE = 'Every money measure filters `u_period_type = "month"`.'


def measure(name, expr):
    return {"name": name, "expression": expr}


def build(path, measures=(), visuals=(), table="FactPay"):
    model = {"tables": [{"name": table, "columns": [], "measures": list(measures)}], "expressions": [],
             "relationships": []}
    layout = {"sections": [{"visualContainers": [{"config": {"singleVisual": {"prototypeQuery": v}}}
                                                for v in visuals]}]}
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("DataModelSchema", json.dumps({"model": model}).encode("utf-16"))
        zf.writestr("Report/Layout", json.dumps(layout).encode("utf-16"))
    return path


def readme(path, text=RULE):
    path.write_text("# Power BI\n\n> **%s**\n" % text, encoding="utf-8")
    return path


def run_template(tmp_path, measures=(), visuals=(), rule=RULE):
    template = build(tmp_path / "t.pbit", measures, visuals)
    rd = readme(tmp_path / "README.md", rule)
    findings, rows, _ = mf.run(template, rd)
    return findings, dict(rows)


def cats(findings):
    return sorted(f["category"] for f in findings)


def visual(entity, prop, kind="Column", label=None, alias="s"):
    select = {kind: {"Expression": {"SourceRef": {"Source": alias}}, "Property": prop}, "Name": label or entity + "." + prop}
    return {"From": [{"Name": alias, "Entity": entity, "Type": 0}], "Select": [select]}


# ---- the shipped template and samples --------------------------------------------------

@pytest.fixture(scope="module")
def real():
    return mf.run(TEMPLATE, README)


def test_shipped_template_has_no_findings(real):
    findings, _, _ = real
    assert findings == []


def test_every_money_measure_is_filtered_or_inherits_the_filter(real):
    _, rows, _ = real
    money = {n: r for n, r in rows if r["money"]}
    assert len(money) == 9
    assert all(r["ok"] for r in money.values())
    assert sum(1 for r in money.values() if r["status"] == "filtered") == 7
    assert money["Snapshot Gap"]["status"] == "derived, inherits filter"
    assert money["Weekend Share"]["status"] == "derived, inherits filter"


def test_live_rate_measures_in_the_template_are_exactly_the_documented_exceptions():
    model, _ = mf.load_template(TEMPLATE)
    measures = mf.model_measures(model, [])
    live = {name for name, m in measures.items() if mf.LIVE_RATE in m["expr"]}
    assert live == set(mf.LIVE_RATE_EXCEPTIONS)


def test_good_sample_reconciles_to_month_totals_with_no_findings():
    findings, _, totals = mf.run(TEMPLATE, README, GOOD)
    assert findings == []
    inr = totals["INR"]
    assert str(inr["month"]) == "42000"
    assert str(inr["week"]) == "42000"
    assert str(inr["unfiltered"]) == "84000"
    assert "%.2f" % inr["factor"] == "2.00"


def test_bad_sample_produces_each_expected_category():
    findings, _, _ = mf.run(TEMPLATE, README, BAD)
    assert sorted(set(cats(findings))) == [
        "amount-without-rate", "blank-currency", "multi-currency-sum",
        "unknown-period-type", "week-month-mismatch", "week-only-user", "zero-rate-snapshot",
    ]


def test_bad_sample_unknown_period_type_is_named_with_its_value():
    findings, _, _ = mf.run(TEMPLATE, README, BAD)
    detail = [f["detail"] for f in findings if f["category"] == "unknown-period-type"][0]
    assert "'Month'" in detail


def test_decimal_totals_are_exact_not_float_artefacts(tmp_path):
    rows = tmp_path / "s.csv"
    rows.write_text(
        "u_user,u_period_type,u_period_start,u_year,u_month,u_shift_type,u_count,u_rate_snapshot,u_amount,u_currency\n"
        "A,month,2026-08-01,2026,8,UK,1,0.1,0.1,INR\n"
        "A,month,2026-08-01,2026,8,OC,1,0.2,0.2,INR\n", encoding="utf-8")
    _, _, totals = mf.run(TEMPLATE, README, rows)
    assert str(totals["INR"]["month"]) == "0.3"


# ---- measure rules, one synthetic template each ---------------------------------------

def test_filtered_money_measure_passes(tmp_path):
    findings, rows = run_template(tmp_path, [measure("Total", "CALCULATE(SUM(FactPay[u_amount]), %s)" % MONTH)])
    assert findings == []
    assert rows["Total"]["status"] == "filtered"


def test_unfiltered_money_measure_is_flagged(tmp_path):
    findings, rows = run_template(tmp_path, [measure("Total", "SUM(FactPay[u_amount])")])
    assert cats(findings) == ["unfiltered-money-measure"]
    assert rows["Total"]["status"] == "UNFILTERED"


def test_unfiltered_volume_measure_is_flagged_too(tmp_path):
    findings, _ = run_template(tmp_path, [measure("Shifts", "SUM(FactPay[u_count])")])
    assert cats(findings) == ["unfiltered-money-measure"]


def test_derived_measure_inherits_and_does_not_repeat_the_finding(tmp_path):
    findings, rows = run_template(tmp_path, [
        measure("Raw", "SUM(FactPay[u_amount])"),
        measure("Gap", "[Raw] - 0"),
    ])
    assert cats(findings) == ["unfiltered-money-measure"]          # reported once, on Raw
    assert rows["Gap"]["status"] == "derived from an unfiltered measure"


def test_derived_measure_over_filtered_inputs_passes(tmp_path):
    findings, rows = run_template(tmp_path, [
        measure("Total", "CALCULATE(SUM(FactPay[u_amount]), %s)" % MONTH),
        measure("Half", "[Total] / 2"),
    ])
    assert findings == []
    assert rows["Half"]["status"] == "derived, inherits filter"


def test_weakened_filter_with_an_or_is_flagged(tmp_path):
    expr = 'CALCULATE(SUM(FactPay[u_amount]), %s || FactPay[u_period_type] = "week")' % MONTH
    findings, _ = run_template(tmp_path, [measure("Total", expr)])
    assert "period-filter-form" in cats(findings)


def test_wrong_literal_gets_no_filter_credit(tmp_path):
    expr = 'CALCULATE(SUM(FactPay[u_amount]), FactPay[u_period_type] = "Month")'
    findings, rows = run_template(tmp_path, [measure("Total", expr)])
    assert cats(findings) == ["period-filter-form", "unfiltered-money-measure"]
    assert rows["Total"]["status"] == "UNFILTERED"


def test_live_rate_read_outside_the_exceptions_is_flagged(tmp_path):
    expr = 'SUMX(FILTER(FactPay, %s), FactPay[u_count] * RELATED(DimShiftType[rate]))' % MONTH
    findings, _ = run_template(tmp_path, [measure("Repriced", expr)])
    assert cats(findings) == ["live-rate-read"]


def test_live_rate_exception_names_are_not_flagged(tmp_path):
    expr = 'SUMX(FILTER(FactPay, %s), FactPay[u_count] * RELATED(DimShiftType[rate]))' % MONTH
    findings, _ = run_template(tmp_path, [measure("Value At Current Rates", expr)])
    assert findings == []


def test_measures_that_read_no_money_are_out_of_scope(tmp_path):
    findings, rows = run_template(tmp_path, [measure("Never", "COUNTROWS(Timesheets)")])
    assert findings == []
    assert rows["Never"]["status"] == "not money"


# ---- visuals and documentation ----------------------------------------------------------

def test_visual_placing_a_raw_money_column_is_flagged(tmp_path):
    findings, _ = run_template(tmp_path, [measure("Total", "CALCULATE(SUM(FactPay[u_amount]), %s)" % MONTH)],
                               visuals=[visual("FactPay", "u_amount")])
    assert cats(findings) == ["implicit-aggregation"]


def test_visual_placing_a_dimension_column_is_not_flagged(tmp_path):
    findings, _ = run_template(tmp_path, [measure("Total", "CALCULATE(SUM(FactPay[u_amount]), %s)" % MONTH)],
                               visuals=[visual("DimShiftType", "name", label="DimShiftType.name")])
    assert findings == []


def test_visual_using_a_measure_the_model_lacks_is_flagged(tmp_path):
    findings, _ = run_template(tmp_path, [], visuals=[visual("FactPay", "Ghost", kind="Measure")])
    assert "visual-unknown-measure" in cats(findings)


def test_missing_rule_in_readme_is_flagged(tmp_path):
    findings, _ = run_template(tmp_path, [measure("Total", "CALCULATE(SUM(FactPay[u_amount]), %s)" % MONTH)],
                               rule="Some other sentence.")
    assert cats(findings) == ["rule-not-documented"]


# ---- reconciliation rules, one summary each --------------------------------------------

def summary(tmp_path, rows):
    header = ("u_user,u_period_type,u_period_start,u_year,u_month,u_shift_type,"
              "u_count,u_rate_snapshot,u_amount,u_currency\n")
    path = tmp_path / "s.csv"
    path.write_text(header + "\n".join(rows) + "\n", encoding="utf-8")
    return path


def findings_for(tmp_path, rows):
    template = build(tmp_path / "t.pbit", [])
    findings, _, _ = mf.run(template, readme(tmp_path / "README.md"), summary(tmp_path, rows))
    return findings


def test_week_only_user_is_flagged(tmp_path):
    f = findings_for(tmp_path, ["Dev,week,2026-08-01,2026,8,UK,3,1000,3000,INR"])
    assert "week-only-user" in cats(f)


def test_weeks_that_do_not_partition_the_month_are_flagged(tmp_path):
    f = findings_for(tmp_path, [
        "A,month,2026-08-01,2026,8,UK,10,1000,10000,INR",
        "A,week,2026-08-01,2026,8,UK,5,1000,5000,INR",
    ])
    assert "week-month-mismatch" in cats(f)


def test_weeks_that_partition_the_month_are_not_flagged(tmp_path):
    f = findings_for(tmp_path, [
        "A,month,2026-08-01,2026,8,UK,10,1000,10000,INR",
        "A,week,2026-08-01,2026,8,UK,4,1000,4000,INR",
        "A,week,2026-08-05,2026,8,UK,6,1000,6000,INR",
    ])
    assert f == []


def test_unknown_period_type_is_flagged(tmp_path):
    f = findings_for(tmp_path, ["A,quarter,2026-07-01,2026,7,UK,1,1000,1000,INR"])
    assert "unknown-period-type" in cats(f)


def test_multi_currency_is_flagged_because_one_total_would_add_them(tmp_path):
    f = findings_for(tmp_path, [
        "A,month,2026-08-01,2026,8,UK,1,1000,1000,INR",
        "B,month,2026-08-01,2026,8,UK,1,1000,1000,USD",
    ])
    assert cats(f) == ["multi-currency-sum"]


def test_amount_with_zero_rate_is_flagged(tmp_path):
    f = findings_for(tmp_path, ["A,month,2026-08-01,2026,8,UK,10,0,10000,INR"])
    assert "amount-without-rate" in cats(f)
    assert "zero-rate-snapshot" in cats(f)


def test_blank_currency_is_flagged(tmp_path):
    f = findings_for(tmp_path, ["A,month,2026-08-01,2026,8,UK,1,1000,1000,"])
    assert "blank-currency" in cats(f)


# ---- inputs and exit codes ----------------------------------------------------------

def test_non_numeric_amount_is_an_input_error(tmp_path):
    with pytest.raises(ValueError, match="not a number"):
        findings_for(tmp_path, ["A,month,2026-08-01,2026,8,UK,1,1000,lots,INR"])


def test_summary_missing_a_column_is_an_input_error(tmp_path):
    path = tmp_path / "s.csv"
    path.write_text("u_user,u_amount\nA,1\n", encoding="utf-8")
    with pytest.raises(ValueError, match="lacks columns"):
        mf.load_summary(path)


def test_main_exit_codes(tmp_path):
    assert mf.main(["--template", str(TEMPLATE), "--readme", str(README)]) == 0
    assert mf.main(["--template", str(TEMPLATE), "--readme", str(README), "--summary", str(GOOD)]) == 0
    assert mf.main(["--template", str(TEMPLATE), "--readme", str(README), "--summary", str(BAD)]) == 1
    assert mf.main(["--template", str(tmp_path / "missing.pbit"), "--readme", str(README)]) == 2


def test_csv_output_has_one_row_per_measure(tmp_path):
    out = tmp_path / "measures.csv"
    mf.main(["--template", str(TEMPLATE), "--readme", str(README), "--csv", str(out)])
    lines = out.read_text(encoding="utf-8").splitlines()
    assert lines[0] == "measure,status,money,period_filter,raw_fact_columns,uses_measures"
    assert len(lines) == 1 + 21
