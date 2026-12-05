"""Tests for check_preflight.py. Run from the repo root:

    python -m pytest analytics/SP-78-pre-flight-check/tests -q
"""
import importlib.util
import json
from pathlib import Path

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]

spec = importlib.util.spec_from_file_location("check_preflight", PACK / "check_preflight.py")
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)

ORACLE = json.loads((PACK / "sample" / "expected-preflight-assertions.json").read_text(encoding="utf-8"))
TABLES = [t["default"] for t in ORACLE["table_options"]]
PROP = ORACLE["holiday_property"]["name"]


def runner_with(preflight_lines):
    return (
        "// header\n"
        "// ── 1. Preflight ────────────\n"
        + "\n".join(preflight_lines) + "\n"
        "// ── 2. Authenticate, if the saved session is missing or stale ──\n"
        "const x = 'x_shiftpay.holiday_schedule outside the preflight';\n"
    )


def make_root(tmp_path, runner_text, schema_overrides=None, server_overrides=None, register_status="PENDING"):
    root = tmp_path / "repo"
    (root / "testing" / "automation").mkdir(parents=True)
    (root / "Employee Calendar UI Widget").mkdir(parents=True)
    (root / "testing" / "automation" / "run-case.mjs").write_text(runner_text, encoding="utf-8")

    defaults = {t["option"]: t["default"] for t in ORACLE["table_options"]}
    defaults.update(schema_overrides or {})
    schema = [{"name": k, "section": "Data", "default": v} for k, v in defaults.items()]
    (root / "Employee Calendar UI Widget" / "option-schema.json").write_text(json.dumps(schema), encoding="utf-8")

    fallbacks = {t["option"]: t["default"] for t in ORACLE["table_options"]}
    fallbacks.update(server_overrides or {})
    lines = "\n".join("  var T_%d = options.%s || '%s';" % (i, k, v)
                      for i, (k, v) in enumerate(fallbacks.items()))
    (root / "Employee Calendar UI Widget" / "widget.server-script.js").write_text(
        "var HOLIDAY_PROP = 'x_shiftpay.holiday_schedule';\n" + lines + "\n", encoding="utf-8")

    (root / "testing" / "TEST-CASES-SHIFTPAY.md").write_text(
        "### TC-SP-030 — h\n\n| **Status** | %s |\n\n### TC-SP-031 — t\n\n| **Status** | %s |\n"
        % (register_status, register_status), encoding="utf-8")
    return root


def jira(tmp_path, resolution="Done"):
    p = tmp_path / "jira.json"
    p.write_text(json.dumps({"resolution": resolution}), encoding="utf-8")
    return p


def cats(findings):
    return sorted(f["category"] for f in findings if f["severity"] == "finding")


def full_preflight():
    return ["const prop = '%s';" % PROP] + ["const t = '%s';" % t for t in TABLES]


def test_complete_preflight_has_no_findings(tmp_path):
    root = make_root(tmp_path, runner_with(full_preflight()))
    f = cp.run(root, jira_path=None)
    assert cats(f) == []


def test_missing_holiday_assertion_is_flagged(tmp_path):
    lines = ["const t = '%s';" % t for t in TABLES]
    f = cp.run(make_root(tmp_path, runner_with(lines)), jira_path=None)
    assert "preflight-holiday-missing" in cats(f)
    assert "preflight-table-missing" not in cats(f)


def test_each_missing_table_is_reported_by_name(tmp_path):
    lines = ["const prop = '%s';" % PROP, "const t = '%s';" % TABLES[0]]
    f = cp.run(make_root(tmp_path, runner_with(lines)), jira_path=None)
    missing = [x["detail"] for x in f if x["category"] == "preflight-table-missing"]
    assert len(missing) == 4
    assert all(TABLES[1] in m or TABLES[2] in m or TABLES[3] in m or TABLES[4] in m for m in missing)


def test_assertion_outside_the_preflight_block_does_not_count(tmp_path):
    # The holiday name appears only after the Authenticate marker, so it is not pre-flight.
    lines = ["const t = '%s';" % t for t in TABLES]
    f = cp.run(make_root(tmp_path, runner_with(lines)), jira_path=None)
    assert "preflight-holiday-missing" in cats(f)


def test_missing_preflight_block_is_flagged(tmp_path):
    text = "// no markers here\nconst x = 1;\n"
    f = cp.run(make_root(tmp_path, text), jira_path=None)
    assert "preflight-section-missing" in cats(f)


def test_schema_default_drift_from_oracle_is_flagged(tmp_path):
    root = make_root(tmp_path, runner_with(full_preflight()),
                     schema_overrides={"lock_table": "x_1995110_shift_0_lock"})
    f = cp.run(root, jira_path=None)
    assert "defaults-drift" in cats(f)


def test_server_fallback_drift_from_oracle_is_flagged(tmp_path):
    root = make_root(tmp_path, runner_with(full_preflight()),
                     server_overrides={"summary_table": "x_1995110_shift_0_summary"})
    f = cp.run(root, jira_path=None)
    assert "defaults-drift" in cats(f)


def test_register_behind_done_ticket_is_info_not_a_failure(tmp_path):
    root = make_root(tmp_path, runner_with(full_preflight()))
    f = cp.run(root, jira_path=jira(tmp_path))
    behind = [x for x in f if x["category"] == "register-behind-ticket"]
    assert len(behind) == 2 and all(x["severity"] == "info" for x in behind)
    assert cats(f) == []


def test_offline_claim_is_reported_as_unverifiable(tmp_path):
    f = cp.run(make_root(tmp_path, runner_with(full_preflight())), jira_path=jira(tmp_path))
    assert any(x["category"] == "cannot-verify-offline" and x["severity"] == "info" for x in f)


def test_repo_as_it_stands_reports_the_missing_assertions():
    """Pins the current state: SP-78 is Done in Jira, but the pre-flight is not in the repo."""
    f = cp.run(ROOT, jira_path=cp.JIRA)
    got = cats(f)
    assert "preflight-holiday-missing" in got
    assert got.count("preflight-table-missing") == 5
    assert "defaults-drift" not in got
    assert "preflight-section-missing" not in got
