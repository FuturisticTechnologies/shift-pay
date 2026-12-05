"""Tests for import_readiness.py: each check on synthetic input, and a smoke run on the real repo."""
import json
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACK))

import import_readiness as ir  # noqa: E402

JIRA = json.loads((PACK / "sample" / "jira-SP-143.json").read_text(encoding="utf-8"))
AGG_RATE_FIRST = "var rm = rateMap[shiftId] || previous[shiftId] || { rate: '0' };"
AGG_SNAPSHOT_FIRST = "var rm = previous[shiftId] || rateMap[shiftId] || { rate: '0' };"


def ids(findings):
    return [f["id"] for f in findings]


def test_no_import_code_is_a_blocker():
    hits, out = ir.check_import_code({"Script Includes/X.js": "var a = 1;"})
    assert hits == []
    assert ids(out) == ["import-code-absent"]
    assert out[0]["severity"] == "blocker"


def test_import_code_found_by_name_or_text():
    files = {"One Time Scripts/load-historical-months.js": "x", "Other.js": "back-load the months"}
    hits, out = ir.check_import_code(files)
    assert sorted(hits) == ["One Time Scripts/load-historical-months.js", "Other.js"]
    assert out == []


def test_markdown_is_not_code_for_import_detection():
    hits, out = ir.check_import_code({"BRD-ShiftPay.md": "back-loading is out of scope"})
    assert hits == []
    assert ids(out) == ["import-code-absent"]


def test_source_tag_absent_is_a_gap():
    assert ids(ir.check_source_tag({"a.js": "x"})) == ["source-tag-absent"]
    assert ir.check_source_tag({"a.js": "source = 'historical_import'"}) == []


def test_write_path_must_use_aggregator_when_import_exists():
    files = {"imp.js": "table.insert();"}
    assert ids(ir.check_write_path(files, ["imp.js"])) == ["import-bypasses-aggregator"]
    files = {"imp.js": "new ShiftPayAggregator({}).recompute(dates);"}
    assert ir.check_write_path(files, ["imp.js"]) == []


def test_write_path_not_checked_without_import_code():
    assert ir.check_write_path({"a.js": "x"}, []) == []


def test_rate_first_lookup_is_a_rate_lock_blocker():
    out = ir.check_aggregator({"Script Includes/ShiftPayAggregator.js": AGG_RATE_FIRST})
    assert ids(out) == ["rate-lock-absent"]
    assert out[0]["severity"] == "blocker"


def test_snapshot_first_lookup_passes_rate_lock():
    assert ir.check_aggregator({"Script Includes/ShiftPayAggregator.js": AGG_SNAPSHOT_FIRST}) == []


def test_missing_aggregator_is_a_blocker():
    assert ids(ir.check_aggregator({})) == ["aggregator-absent"]


def test_replay_guard_present_or_flagged():
    assert ids(ir.check_replay_order({"a.js": "x"})) == ["replay-order-unguarded"]
    assert ir.check_replay_order({"a.js": "// replay oldest first"}) == []


def test_reconciliation_month_only_is_flagged():
    files = {"Power BI/reconcile-monthly-totals.mjs": "compare month totals"}
    assert ids(ir.check_reconciliation(files)) == ["reconciliation-month-only"]


def test_reconciliation_by_cost_centre_and_headcount_passes():
    files = {"tools/reconcile.mjs": "by cost_centre, headcount, pay and hours; reconcile"}
    assert ir.check_reconciliation(files) == []


def test_historical_report_absent_is_flagged_and_present_passes():
    assert ids(ir.check_reports({"Power BI/a.pbit": "x"})) == ["historical-report-absent"]
    assert ir.check_reports({"Power BI/historical-months.md": "historical months report"}) == []


def test_scope_quotes_the_brd_line():
    brd = "intro\n- Out of scope: back-loading of historical months (BRD 5.2)\n"
    out = ir.check_scope(brd)
    assert ids(out) == ["scope-out-of-release"]
    assert "back-loading" in out[0]["detail"]


def test_scope_missing_from_brd_is_a_gap():
    assert ids(ir.check_scope("nothing here")) == ["scope-not-stated"]


def test_branch_name_and_commit_checks():
    out = ir.check_branch("feature/other", ["SP-103: jwt"])
    assert ids(out) == ["branch-name-mismatch", "branch-has-no-sp143-commit"]
    assert ir.check_branch(ir.EXPECTED_BRANCH, ["SP-143: import history"]) == []


def test_import_commit_subject_counts_as_related_work():
    assert ir.check_branch(ir.EXPECTED_BRANCH, ["Add historical import"]) == []


def test_done_without_code_is_a_blocker():
    assert ids(ir.check_done({"status": "Done", "resolved": "2026-12-03"}, False)) == ["done-without-code"]
    assert ir.check_done({"status": "Done"}, True) == []
    assert ir.check_done({"status": "To Do"}, False) == []


def test_stale_dev_panel_is_reported_as_info():
    out = ir.check_dev_panel(JIRA)
    assert ids(out) == ["dev-panel-stale"]
    assert out[0]["severity"] == "info"


def test_open_questions_are_listed_from_the_snapshot():
    out = ir.check_open_questions(JIRA)
    assert ids(out) == ["open-decisions"]
    assert "5 open question" in out[0]["detail"]


def test_assess_on_empty_repo_reports_core_blockers():
    results = ir.assess({}, [], ir.EXPECTED_BRANCH, "", JIRA)
    sev = {f["id"]: f["severity"] for f in results}
    assert sev["import-code-absent"] == "blocker"
    assert sev["done-without-code"] == "blocker"
    assert sev["aggregator-absent"] == "blocker"


def test_real_repo_smoke_run_returns_structured_findings(capsys):
    """Runs against the live working tree. Asserts shape only, so it stays true as the code changes."""
    assert ir.main([]) == 0
    text = capsys.readouterr().out
    assert text.startswith("SP-143 readiness")
    assert "summary:" in text
    results = ir.assess(ir.read_repo(ir.ROOT), [], "", "", JIRA)
    for f in results:
        assert set(f) == {"id", "severity", "ac", "detail"}
        assert f["severity"] in {"blocker", "gap", "info"}


def test_json_mode_emits_parseable_list(capsys):
    assert ir.main(["--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert isinstance(data, list)


def test_output_is_ascii_only(capsys):
    ir.main([])
    capsys.readouterr().out.encode("ascii")  # raises if any non-ASCII character is printed
