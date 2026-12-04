"""Tests for check_snapshot_rate.py. Run from the repo root:

    python -m pytest analytics/SP-75-snapshot-rate/tests -q
"""
import importlib.util
import json
from pathlib import Path

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]

spec = importlib.util.spec_from_file_location("check_snapshot_rate", PACK / "check_snapshot_rate.py")
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)

RATE_MAP = """  _getRateMap: function () {
    var map = {};
    var gr = new GlideRecord(this.catalogTable);
    gr.query();
    return map;
  },
"""

SAFE_WRITE = """  _writeSummary: function (type) {
    var rm = previous[shiftId] || rateMap[shiftId];
    var amount = cnt * parseFloat(rm.rate || 0);
    if (!isFinite(amount)) amount = 0;
  },
"""

TC_PENDING = "### TC-SP-027 — x\n\n| **Status** | PENDING |\n"
CLAUDE_LINE = "Until SP-80 the map was active-only. The deployed Script Include stays that way until it is redeployed.\n"


def make_root(tmp_path, source, tc=TC_PENDING, claude=CLAUDE_LINE):
    root = tmp_path / "repo"
    (root / "Script Includes").mkdir(parents=True)
    (root / "testing").mkdir(parents=True)
    (root / "Script Includes" / "ShiftPayAggregator.js").write_text(source, encoding="utf-8")
    (root / "testing" / "TEST-CASES-SHIFTPAY.md").write_text(tc, encoding="utf-8")
    (root / "CLAUDE.md").write_text(claude, encoding="utf-8")
    return root


def cats(findings):
    return sorted(f["category"] for f in findings)


def test_guarded_snapshot_first_source_raises_no_source_findings(tmp_path):
    f = cs.run(make_root(tmp_path, RATE_MAP + SAFE_WRITE), jira_path=None)
    assert "design-differs-from-ticket" not in cats(f)
    assert "deactivated-rate-dropped" not in cats(f)
    assert "null-snapshot-as-zero" not in cats(f)
    assert "nan-unguarded" not in cats(f)


def test_active_filter_in_rate_map_is_a_regression(tmp_path):
    src = RATE_MAP.replace("gr.query();", "gr.addQuery('active', true);\n    gr.query();") + SAFE_WRITE
    f = cs.run(make_root(tmp_path, src), jira_path=None)
    assert "deactivated-rate-dropped" in cats(f)


def test_null_snapshot_read_as_zero_is_flagged(tmp_path):
    src = RATE_MAP + SAFE_WRITE.replace(
        "var rm = previous[shiftId] || rateMap[shiftId];",
        "var prev = old.getValue('u_rate_snapshot') || '0';\n    var rm = previous[shiftId] || rateMap[shiftId];")
    f = cs.run(make_root(tmp_path, src), jira_path=None)
    assert "null-snapshot-as-zero" in cats(f)


def test_unguarded_parsefloat_is_flagged_and_guard_clears_it(tmp_path):
    unguarded = RATE_MAP + "  _writeSummary: function () { var a = cnt * parseFloat(rm.rate); },\n"
    assert "nan-unguarded" in cats(cs.run(make_root(tmp_path / "a", unguarded), jira_path=None))
    assert "nan-unguarded" not in cats(cs.run(make_root(tmp_path / "b", RATE_MAP + SAFE_WRITE), jira_path=None))


def test_pending_status_with_done_ticket_is_reported_as_unverified_info(tmp_path):
    jira = tmp_path / "jira.json"
    jira.write_text(json.dumps({"resolution": "Done", "open_questions": []}), encoding="utf-8")
    f = cs.run(make_root(tmp_path, RATE_MAP + SAFE_WRITE), jira_path=jira)
    unv = [x for x in f if x["category"] == "deployment-unverified"]
    assert unv and unv[0]["severity"] == "info"
    # Informational items never make the run fail on their own.
    assert all(x["severity"] == "info" for x in f if x["category"] == "deployment-unverified")


def test_open_question_from_ticket_is_surfaced(tmp_path):
    jira = tmp_path / "jira.json"
    jira.write_text(json.dumps({"resolution": "Done", "open_questions": ["missing snapshot edge case"]}),
                    encoding="utf-8")
    f = cs.run(make_root(tmp_path, RATE_MAP + SAFE_WRITE), jira_path=jira)
    assert any(x["category"] == "open-question" and "missing snapshot" in x["detail"] for x in f)


def test_repo_as_it_stands_reports_the_known_divergences():
    """Pins the current state so a fix shows up as a change, not silently."""
    f = cs.run(ROOT, jira_path=cs.JIRA_SNAPSHOT)
    got = cats(f)
    assert "design-differs-from-ticket" in got
    assert "null-snapshot-as-zero" in got
    assert "nan-unguarded" in got
    assert "deactivated-rate-dropped" not in got
    assert "deployment-unverified" in got
    assert "open-question" in got
