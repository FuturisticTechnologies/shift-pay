"""Tests for check_reconcile_sources.py. Run from the repo root:

    python -m pytest analytics/SP-86-reconcile-report/tests -q
"""
import importlib.util
import json
from pathlib import Path

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]

spec = importlib.util.spec_from_file_location("check_reconcile_sources", PACK / "check_reconcile_sources.py")
cr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cr)

GOOD = (
    "var TABLE_SUM = options.summary_table || 'x_1995110_shift_0_shift_submission_summary';\n"
    "gr.addQuery('u_period_type', 'month');\n"
    "var amount = parseFloat(gr.getValue('u_amount')) || 0;\n"
)


def make_root(tmp_path, report=GOOD, manager=GOOD):
    root = tmp_path / "repo"
    (root / "Reporting UI Widget").mkdir(parents=True)
    (root / "Manager Approval UI Widget").mkdir(parents=True)
    (root / cr.REPORT).write_text(report, encoding="utf-8")
    (root / cr.MANAGER).write_text(manager, encoding="utf-8")
    return root


def cats(findings):
    return sorted(f["category"] for f in findings if f["severity"] == "finding")


def test_good_widgets_raise_no_findings(tmp_path):
    assert cats(cr.run(make_root(tmp_path), jira_path=None)) == []


def test_missing_period_filter_is_flagged(tmp_path):
    bad = GOOD.replace("gr.addQuery('u_period_type', 'month');", "")
    assert "period-filter" in cats(cr.run(make_root(tmp_path, report=bad), jira_path=None))


def test_summary_table_default_drift_is_flagged(tmp_path):
    bad = GOOD.replace("x_1995110_shift_0_shift_submission_summary", "x_1995110_shift_0_summary")
    assert "summary-source" in cats(cr.run(make_root(tmp_path, manager=bad), jira_path=None))


def test_catalogue_rate_read_for_money_is_flagged(tmp_path):
    bad = GOOD + "var rate = cat.getValue('rate');\n"
    assert "catalogue-rate-in-money" in cats(cr.run(make_root(tmp_path, report=bad), jira_path=None))


def test_declined_pull_request_is_info_not_a_finding(tmp_path):
    jira = tmp_path / "jira.json"
    jira.write_text(json.dumps({"pr_state": "DECLINED"}), encoding="utf-8")
    f = cr.run(make_root(tmp_path), jira_path=jira)
    assert cats(f) == []
    assert any(x["category"] == "linked-pr-declined" and x["severity"] == "info" for x in f)


def test_branch_name_mismatch_is_info(tmp_path):
    jira = tmp_path / "jira.json"
    jira.write_text(json.dumps({"branch_requested": "a", "branch_checked_out": "b"}), encoding="utf-8")
    f = cr.run(make_root(tmp_path), jira_path=jira)
    assert any(x["category"] == "branch-name-mismatch" for x in f)


def test_referenced_ticket_absent_is_reported_when_nothing_mentions_it(tmp_path):
    root = make_root(tmp_path)
    (root / "analytics").mkdir()
    jira = tmp_path / "jira.json"
    jira.write_text(json.dumps({"referenced_ticket": "SP-46"}), encoding="utf-8")
    f = cr.run(root, jira_path=jira)
    assert any(x["category"] == "referenced-ticket-absent" for x in f)


def test_referenced_ticket_present_clears_the_info(tmp_path):
    root = make_root(tmp_path)
    (root / "analytics").mkdir()
    (root / "analytics" / "note.md").write_text("guards SP-46 fixed the period filter\n", encoding="utf-8")
    jira = tmp_path / "jira.json"
    jira.write_text(json.dumps({"referenced_ticket": "SP-46"}), encoding="utf-8")
    f = cr.run(root, jira_path=jira)
    assert not any(x["category"] == "referenced-ticket-absent" for x in f)


def test_repo_as_it_stands_has_no_source_findings():
    """The two widgets, as committed, follow the design the closing comment relies on."""
    f = cr.run(ROOT, jira_path=cr.JIRA)
    assert cats(f) == []
    got = {x["category"] for x in f}
    assert "linked-pr-declined" in got
    assert "branch-name-mismatch" in got
