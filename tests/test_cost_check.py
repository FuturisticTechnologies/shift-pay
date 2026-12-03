"""SP-45: the monthly cost checker (analytics/SP-45-monthly-cost/cost_check.py).

The checker is loaded by path because its folder name has hyphens. The template findings and the
reconciliation findings are asserted separately: the shipped template is expected to fail the
template checks (the pages are not built), and the reconciliation of the clean sample is expected
to pass on its own.
"""
import importlib.util
import json
import zipfile
from decimal import Decimal
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "analytics" / "SP-45-monthly-cost"
TEMPLATE = ROOT / "Power BI" / "ShiftPay-Reports.pbit"
SAMPLE = PACK / "sample"
COST = SAMPLE / "month-cost-sample.csv"
DIRECTORY = SAMPLE / "directory-sample.csv"
DAYS = SAMPLE / "days-sample.csv"
BAD_COST = SAMPLE / "month-cost-bad-sample.csv"
BAD_DIRECTORY = SAMPLE / "directory-bad-sample.csv"
BAD_DAYS = SAMPLE / "days-bad-sample.csv"

_spec = importlib.util.spec_from_file_location("cost_check", PACK / "cost_check.py")
cc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cc)

TEMPLATE_CATEGORIES = {"page-missing", "not-a-drillthrough", "manager-not-modelled"}


def non_template(findings):
    return sorted(f["category"] for f in findings if f["category"] not in TEMPLATE_CATEGORIES)


def cats(findings):
    return sorted(f["category"] for f in findings)


def build(path, sections=(), relationships=(), tables=("DimUser",), drill_marked=True):
    model = {"tables": [{"name": t, "columns": [], "measures": []} for t in tables],
             "relationships": list(relationships)}
    layout_sections = []
    for name in sections:
        section = {"displayName": name, "visualContainers": []}
        if name == cc.PAGE_DRILL and drill_marked:
            section["config"] = {"pageBinding": {"type": "Drillthrough"}}
        layout_sections.append(section)
    layout = {"sections": layout_sections}
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("DataModelSchema", json.dumps({"model": model}).encode("utf-16"))
        zf.writestr("Report/Layout", json.dumps(layout).encode("utf-16"))
    return path


def write(path, text):
    path.write_text(text, encoding="utf-8")
    return path


def reconcile(tmp_path, cost_rows, directory_rows, day_rows=None):
    cost = write(tmp_path / "cost.csv", "u_user,u_period_type,u_year,u_month,u_shift_type,u_count,"
                 "u_rate_snapshot,u_amount,u_currency\n" + "\n".join(cost_rows) + "\n")
    directory = write(tmp_path / "dir.csv", "sys_id,name,manager\n" + "\n".join(directory_rows) + "\n")
    days = None
    if day_rows is not None:
        days = write(tmp_path / "days.csv", "u_user,u_date,u_shift_type\n" + "\n".join(day_rows) + "\n")
    template = build(tmp_path / "t.pbit", sections=[cc.PAGE_BY_SHIFT, cc.PAGE_BY_MANAGER, cc.PAGE_DRILL],
                     relationships=[{"fromColumn": "manager", "toColumn": "sys_id"}])
    findings, result = cc.run(template, str(cost), str(directory), str(days) if days else None)
    return findings, result


# ---- the shipped template ---------------------------------------------------------------

@pytest.fixture(scope="module")
def shipped():
    findings = []
    cc.check_template(TEMPLATE, findings)
    return findings


def test_shipped_template_has_none_of_the_three_pages(shipped):
    missing = sorted(f["where"] for f in shipped if f["category"] == "page-missing")
    assert missing == sorted([cc.PAGE_BY_SHIFT, cc.PAGE_BY_MANAGER, cc.PAGE_DRILL])


def test_shipped_template_cannot_group_cost_by_manager(shipped):
    assert "manager-not-modelled" in cats(shipped)


def test_a_drillthrough_must_say_so(tmp_path):
    template = build(tmp_path / "t.pbit", sections=[cc.PAGE_BY_SHIFT, cc.PAGE_BY_MANAGER, cc.PAGE_DRILL],
                     relationships=[{"fromColumn": "manager", "toColumn": "sys_id"}], drill_marked=False)
    findings = []
    cc.check_template(template, findings)
    assert cats(findings) == ["not-a-drillthrough"]


def test_complete_template_passes_the_template_checks(tmp_path):
    template = build(tmp_path / "t.pbit", sections=[cc.PAGE_BY_SHIFT, cc.PAGE_BY_MANAGER, cc.PAGE_DRILL],
                     relationships=[{"fromColumn": "manager", "toColumn": "sys_id"}])
    findings = []
    cc.check_template(template, findings)
    assert findings == []


def test_manager_table_counts_as_modelling_a_manager(tmp_path):
    template = build(tmp_path / "t.pbit", sections=[], tables=("DimUser", "DimManager"))
    findings = []
    cc.check_template(template, findings)
    assert "manager-not-modelled" not in cats(findings)


# ---- the clean sample reconciles ----------------------------------------------------------

def test_clean_sample_reconciles_with_no_findings_outside_the_template():
    findings, _ = cc.run(TEMPLATE, str(COST), str(DIRECTORY), str(DAYS))
    assert non_template(findings) == []


def test_clean_sample_totals_and_partitions():
    _, result = cc.run(TEMPLATE, str(COST), str(DIRECTORY), str(DAYS))
    totals, by_shift, by_manager, counts, notes = result
    key = ("2026-08", "INR")
    assert totals[key] == Decimal("50000")
    assert by_shift[key]["UK"] == Decimal("38000")
    assert by_shift[key]["OC"] == Decimal("6000")
    assert by_shift[key]["L"] == Decimal("6000")
    assert by_manager[key]["Leela Rao"] == Decimal("36000")
    assert by_manager[key]["Unassigned"] == Decimal("14000")
    assert counts[key] == 5


def test_no_manager_is_reported_as_a_note_not_dropped():
    _, result = cc.run(TEMPLATE, str(COST), str(DIRECTORY), str(DAYS))
    notes = result[4]
    assert any("Meera Iyer has no manager" in n for n in notes)
    assert any("Leela Rao has no manager" in n for n in notes)


def test_drill_through_agrees_with_the_month_count_for_every_person():
    findings, _ = cc.run(TEMPLATE, str(COST), str(DIRECTORY), str(DAYS))
    assert not [f for f in findings if f["category"].startswith(("day-", "summary-without"))]


# ---- the broken sample is caught, row by row ---------------------------------------------

def test_broken_sample_produces_each_expected_category():
    findings, _ = cc.run(TEMPLATE, str(BAD_COST), str(BAD_DIRECTORY), str(BAD_DAYS))
    assert sorted(set(non_template(findings))) == sorted([
        "bad-date", "blank-shift-type", "day-count-mismatch", "days-without-summary",
        "manager-not-in-directory", "non-month-row", "self-managed", "summary-without-days",
        "user-not-in-directory",
    ])


def test_unknown_user_cost_stays_in_the_total():
    _, result = cc.run(TEMPLATE, str(BAD_COST), str(BAD_DIRECTORY))
    totals, _, by_manager, _, _ = result
    key = ("2026-08", "INR")
    assert totals[key] == Decimal("45000")
    assert by_manager[key]["Unknown user"] == Decimal("3000")


def test_blank_shift_cost_is_shown_as_blank_not_lost():
    _, result = cc.run(TEMPLATE, str(BAD_COST), str(BAD_DIRECTORY))
    by_shift = result[1]
    assert by_shift[("2026-08", "INR")]["(Blank)"] == Decimal("6000")


def test_day_count_mismatch_names_both_numbers(tmp_path):
    findings, _ = reconcile(tmp_path,
                            ["u-a,month,2026,8,UK,2,1000,2000,INR"],
                            ["u-a,Ann,"],
                            ["u-a,2026-08-01,UK"])
    detail = [f["detail"] for f in findings if f["category"] == "day-count-mismatch"][0]
    assert "shows 1 days" in detail and "counts 2 shifts" in detail


def test_days_in_the_wrong_month_do_not_count_toward_this_month(tmp_path):
    findings, _ = reconcile(tmp_path,
                            ["u-a,month,2026,8,UK,1,1000,1000,INR"],
                            ["u-a,Ann,"],
                            ["u-a,2026-07-31,UK", "u-a,2026-08-01,UK"])
    assert "day-count-mismatch" not in cats(findings)


def test_amounts_are_exact_decimals(tmp_path):
    _, result = reconcile(tmp_path,
                          ["u-a,month,2026,8,UK,1,0.1,0.1,INR", "u-b,month,2026,8,UK,1,0.2,0.2,INR"],
                          ["u-a,Ann,", "u-b,Bob,"])
    assert str(result[0][("2026-08", "INR")]) == "0.3"


def test_two_currencies_are_totalled_separately(tmp_path):
    _, result = reconcile(tmp_path,
                          ["u-a,month,2026,8,UK,1,1000,1000,INR", "u-a,month,2026,8,UK,1,1000,1000,USD"],
                          ["u-a,Ann,"])
    totals = result[0]
    assert totals[("2026-08", "INR")] == Decimal("1000")
    assert totals[("2026-08", "USD")] == Decimal("1000")


def test_duplicate_directory_entry_is_flagged(tmp_path):
    findings, _ = reconcile(tmp_path, ["u-a,month,2026,8,UK,1,1000,1000,INR"],
                            ["u-a,Ann,", "u-a,Ann again,"])
    assert "directory-duplicate" in cats(findings)


# ---- inputs and exit codes ---------------------------------------------------------------

def test_missing_column_is_an_input_error(tmp_path):
    bad = write(tmp_path / "bad.csv", "u_user,u_amount\nu-a,1\n")
    with pytest.raises(ValueError, match="lacks columns"):
        cc.read_csv(bad, cc.COST_COLUMNS, "cost")


def test_non_numeric_amount_is_an_input_error(tmp_path):
    with pytest.raises(ValueError, match="not a number"):
        reconcile(tmp_path, ["u-a,month,2026,8,UK,1,1000,lots,INR"], ["u-a,Ann,"])


def test_days_without_cost_and_directory_is_an_input_error():
    with pytest.raises(ValueError, match="needs --cost and --directory"):
        cc.run(TEMPLATE, None, None, str(DAYS))


def test_cost_without_directory_is_an_input_error():
    with pytest.raises(ValueError, match="needs --directory"):
        cc.run(TEMPLATE, str(COST), None, None)


def test_main_exit_codes(tmp_path):
    assert cc.main(["--template", str(TEMPLATE)]) == 1                 # the template fails, as it should
    assert cc.main(["--template", str(TEMPLATE), "--cost", str(COST),
                    "--directory", str(DIRECTORY), "--days", str(DAYS)]) == 1
    assert cc.main(["--template", str(TEMPLATE), "--cost", str(BAD_COST),
                    "--directory", str(BAD_DIRECTORY), "--days", str(BAD_DAYS)]) == 1
    assert cc.main(["--template", str(tmp_path / "missing.pbit")]) == 2
    assert cc.main(["--template", str(TEMPLATE), "--cost", str(COST)]) == 2
