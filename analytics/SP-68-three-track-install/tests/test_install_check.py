"""Tests for install_check.py. Run from the repo root:

    python -m pytest analytics/SP-68-three-track-install/tests -q
"""
import importlib.util
import json
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]

spec = importlib.util.spec_from_file_location("install_check", PACK / "install_check.py")
ic = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ic)

GOOD_SETUP = """# Setup

Credentials are **not** here — they are in `connection.txt` at this same root.

## What the ZIP already contains

| `connection.txt` | Instance URL and login |
| `testing/automation/.env` | `SN_USER` / `SN_PASSWORD` |

## First: decide which track you need

| I want to… | Track | Install needed |
|---|---|---|
| Demo the app | **A** | none |
| Demo Power BI | **B** | Power BI Desktop |
| Run the test pack | **C** | Node, Python |
| Rebuild on a second PDI | **D** | an update set |

### What this repo does NOT need

- No build step, bundler, or package manager at the repo root.

## Track A — demo the ShiftPay app

Nothing to install. Open the instance.

## Track B — Power BI report

**Dependency: Power BI Desktop.** Open `Power BI/ShiftPay.pbix`.

## Track C — the automated test pack

| Node.js | 20 LTS | `node --version` |
| python-docx | any | `pip install python-docx` |

```powershell
.\\testing\\run-case.ps1 TC-SP-003
```

If sign-in fails, read `testing/automation/.env`. It tries `python`, then `py`, then `python3`, running `import docx`.

Nine cases are automated, `TC-SP-001` through `TC-SP-009`.

## Track D — second PDI

Export the update set first.
"""

GOOD_MJS = "const py = ['python', 'py', 'python3'].find((bin) => {\n  return 0;\n});\n"


def make_root(tmp_path, setup=GOOD_SETUP, mjs=GOOD_MJS, automated=range(1, 10), extra=None):
    root = tmp_path / "repo"
    (root / "testing" / "automation").mkdir(parents=True)
    (root / "SETUP.md").write_text(setup, encoding="utf-8")
    (root / "testing" / "run-case.ps1").write_text("# runner\n", encoding="utf-8")
    (root / "testing" / "automation" / "run-case.mjs").write_text(mjs, encoding="utf-8")
    rows = []
    for i in range(1, 41):
        status = "AUTOMATED" if i in automated else "PENDING"
        rows.append("### TC-SP-%03d — case\n\n| **Status** | %s |\n" % (i, status))
    (root / "testing" / "TEST-CASES-SHIFTPAY.md").write_text("".join(rows), encoding="utf-8")
    for rel, body in (extra or {}).items():
        f = root / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(body, encoding="utf-8")
    return root


def jira(tmp_path, sp58_status="Done"):
    p = tmp_path / "jira.json"
    p.write_text(json.dumps({"related": {"SP-58": {"status": sp58_status}}}), encoding="utf-8")
    return p


def cats(findings):
    return sorted(f["category"] for f in findings)


def test_good_runbook_is_clean(tmp_path):
    root = make_root(tmp_path)
    findings, info = ic.run(root, jira_path=None)
    assert findings == []
    # The ZIP-only paths are expected absent, not defects.
    assert {i["where"] for i in info} == {"connection.txt", "testing/automation/.env", "Power BI/ShiftPay.pbix"}


def test_missing_track_is_flagged(tmp_path):
    setup = GOOD_SETUP.replace("## Track D — second PDI\n\nExport the update set first.\n", "")
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    assert ("track-missing", "SETUP.md") in [(f["category"], f["where"]) for f in findings]


def test_track_b_naming_a_python_install_is_a_leak(tmp_path):
    setup = GOOD_SETUP.replace("**Dependency: Power BI Desktop.** Open",
                               "**Dependency: Power BI Desktop.** Run `pip install python-docx`. Open")
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    leaks = [f for f in findings if f["category"] == "track-dependency-leak"]
    assert [f["where"] for f in leaks] == ["SETUP.md Track B"]
    assert "pip install" in leaks[0]["detail"] and "python-docx" in leaks[0]["detail"]


def test_track_a_must_stay_zero_install(tmp_path):
    setup = GOOD_SETUP.replace("Nothing to install.", "Run npm install first.")
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    assert "track-a-not-zero-install" in cats(findings)


def test_build_step_statement_can_be_removed(tmp_path):
    setup = GOOD_SETUP.replace("- No build step, bundler, or package manager at the repo root.\n", "")
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    assert "no-build-statement-missing" in cats(findings)


def test_a_named_repo_path_that_does_not_exist_is_flagged(tmp_path):
    setup = GOOD_SETUP.replace("`Power BI/ShiftPay.pbix`", "`Power BI/ShiftPay.pbix` and `tools/nope.py`")
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    assert [f["where"] for f in findings if f["category"] == "path-missing"] == ["tools/nope.py"]


def test_credential_literal_is_flagged(tmp_path):
    setup = GOOD_SETUP + "\nSN_PASSWORD=hunter2\n"
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    assert "credential-literal" in cats(findings)


def test_placeholder_credential_is_not_flagged(tmp_path):
    setup = GOOD_SETUP + "\nSN_PASSWORD=<your password>\n"
    findings, _ = ic.run(make_root(tmp_path, setup=setup), jira_path=None)
    assert "credential-literal" not in cats(findings)


def test_probe_order_drift_is_flagged(tmp_path):
    mjs = "const py = ['py', 'python', 'python3'].find((bin) => {\n});\n"
    findings, _ = ic.run(make_root(tmp_path, mjs=mjs), jira_path=None)
    assert "probe-order-drift" in cats(findings)


def test_automated_count_drift_is_flagged(tmp_path):
    findings, _ = ic.run(make_root(tmp_path, automated=range(1, 9)), jira_path=None)
    assert "automated-set-drift" in cats(findings)


def test_root_runner_contradicts_the_no_runner_claim(tmp_path):
    setup = GOOD_SETUP.replace("- No build step, bundler, or package manager at the repo root.\n",
                               "- No build step, bundler, or package manager at the repo root.\n"
                               "- No lint config, no test runner at the root.\n")
    clean = ic.run(make_root(tmp_path / "a", setup=setup), jira_path=None)[0]
    assert "claim-contradicted" not in cats(clean)

    workflow = "jobs:\n  test:\n    steps:\n    - run: |\n        pytest\n"
    contradicted = ic.run(make_root(tmp_path / "b", setup=setup,
                                    extra={".github/workflows/ci.yml": workflow}), jira_path=None)[0]
    assert "claim-contradicted" in cats(contradicted)


def test_holiday_claim_is_stale_when_sp58_is_done(tmp_path):
    setup = GOOD_SETUP.replace("Open the instance.", "Open the instance. No holiday schedule is configured on this instance.")
    stale = ic.run(make_root(tmp_path / "a", setup=setup), jira_path=jira(tmp_path / "a", "Done"))[0]
    fresh = ic.run(make_root(tmp_path / "b", setup=setup), jira_path=jira(tmp_path / "b", "To Do"))[0]
    assert "cross-ticket-stale" in cats(stale)
    assert "cross-ticket-stale" not in cats(fresh)


def test_repo_as_it_stands_reports_the_known_contradictions():
    """Pins the current state so a fix shows up as a change, not silently."""
    findings, _ = ic.run(ROOT, jira_path=ic.JIRA_SNAPSHOT)
    got = cats(findings)
    assert "claim-contradicted" in got
    assert "cross-ticket-stale" in got
    assert "track-missing" not in got
    assert "credential-literal" not in got
    assert "probe-order-drift" not in got
    assert "automated-set-drift" not in got


@pytest.mark.parametrize("name", ["testing/run-case.ps1", "testing/automation/run-case.mjs"])
def test_probe_and_runner_files_exist_in_repo(name):
    assert (ROOT / name).exists()
