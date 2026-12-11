"""Tests for the SP-130 analyst pack: the format contract, round trips and the readiness check.

Run from the repo root:
    python -m pytest analytics/SP-130-configurable-csv-format/tests -q
"""
import copy
import json
import sys
from pathlib import Path

import pytest

PACK = Path(__file__).resolve().parents[1]
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACK))

import format_contract as F  # noqa: E402
import format_readiness as R  # noqa: E402

SAMPLE = PACK / "sample"
DEFAULT = json.loads((SAMPLE / "default-config.json").read_text(encoding="utf-8"))
CUSTOMER = json.loads((SAMPLE / "customer-config-example.json").read_text(encoding="utf-8"))
ROWS = json.loads((SAMPLE / "rows-sample.json").read_text(encoding="utf-8"))


def cfg_with(base, **changes):
    c = copy.deepcopy(base)
    c.update(changes)
    return c


def row(**over):
    base = {k: "x" for k in F.ROLES}
    base.update(over)
    return base


# ---- the configs themselves -------------------------------------------------------------------

def test_default_config_is_valid():
    assert F.validate_config(DEFAULT) == []


def test_default_config_uses_the_brd_labels_in_brd_order():
    assert [(c["role"], c["label"]) for c in DEFAULT["columns"]] == [(r, F.BRD_LABELS[r]) for r in F.ROLES]


def test_default_is_utf8_comma_and_no_bom():
    assert DEFAULT["encoding"] == "utf-8" and DEFAULT["delimiter"] == ","


def test_customer_example_is_valid_and_relabelled():
    assert F.validate_config(CUSTOMER) == []
    assert CUSTOMER["encoding"] == "cp1252" and CUSTOMER["delimiter"] == ";"


# ---- config validation ------------------------------------------------------------------------

def test_missing_role_is_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"] = [x for x in c["columns"] if x["role"] != "total"]
    assert any("role total must appear exactly once" in p for p in F.validate_config(c))


def test_duplicate_role_is_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"].append({"role": "rate", "label": "Rate again"})
    assert any("role rate must appear exactly once" in p for p in F.validate_config(c))


def test_unknown_role_is_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"].append({"role": "bonus", "label": "Bonus"})
    assert any("unknown role" in p for p in F.validate_config(c))


def test_label_containing_the_delimiter_is_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"][0]["label"] = "Employee, name"
    assert any("contains the delimiter" in p for p in F.validate_config(c))


def test_labels_that_differ_only_by_case_are_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"][1]["label"] = "EMPLOYEE NAME"
    assert any("share the label" in p for p in F.validate_config(c))


def test_blank_label_is_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"][2]["label"] = "   "
    assert any("blank" in p for p in F.validate_config(c))


def test_label_with_a_line_break_is_a_problem():
    c = copy.deepcopy(DEFAULT)
    c["columns"][2]["label"] = "Line\nmanager"
    assert any("line break" in p for p in F.validate_config(c))


@pytest.mark.parametrize("field,value", [("encoding", "utf-16"), ("delimiter", ":"), ("line_ending", "\r")])
def test_unsupported_format_choice_is_a_problem(field, value):
    assert F.validate_config(cfg_with(DEFAULT, **{field: value}))


def test_render_refuses_an_invalid_config():
    with pytest.raises(ValueError):
        F.render(ROWS, cfg_with(DEFAULT, delimiter=":"))


# ---- rows -------------------------------------------------------------------------------------

def test_row_missing_a_role_is_refused():
    r = row()
    del r["rate"]
    with pytest.raises(ValueError, match="missing"):
        F.render([r], DEFAULT)


def test_row_with_an_extra_key_is_refused_rather_than_dropped():
    r = row(bonus="10")
    with pytest.raises(ValueError, match="unexpected"):
        F.render([r], DEFAULT)


def test_non_string_value_is_refused():
    with pytest.raises(ValueError, match="must be a string"):
        F.render([row(rate=500)], DEFAULT)


# ---- round trips -------------------------------------------------------------------------------

def test_default_round_trip_is_exact():
    assert F.read_back(F.render(ROWS, DEFAULT), DEFAULT) == ROWS


def test_customer_round_trip_is_exact_in_cp1252():
    data = F.render(ROWS, CUSTOMER)
    assert F.read_back(data, CUSTOMER) == ROWS


def test_value_containing_the_delimiter_is_quoted_and_survives():
    data = F.render(ROWS, CUSTOMER).decode("cp1252")
    assert '"Dev ""DJ"" Kumar; jr"' in data
    assert F.read_back(F.render(ROWS, CUSTOMER), CUSTOMER)[2]["employee_name"] == 'Dev "DJ" Kumar; jr'


def test_comma_in_a_value_is_safe_under_a_semicolon_delimiter():
    data = F.render(ROWS, CUSTOMER).decode("cp1252")
    assert "Rao, Asha" in data and '"' not in data.split("\r\n")[1]


def test_default_writes_the_brd_header_line():
    first = F.render(ROWS, DEFAULT).decode("utf-8").split("\n")[0]
    assert first == "Employee name,Employee ID,Manager,Period,Shift type,Days worked,Rate,Currency," \
                    "Shift subtotal,Total monthly pay,Approval date"


def test_no_byte_order_mark_is_written():
    assert not F.render(ROWS, DEFAULT).startswith(b"\xef\xbb\xbf")


def test_crlf_line_ending_is_used_for_every_line():
    data = F.render(ROWS, CUSTOMER)
    assert data.count(b"\r\n") == len(ROWS) + 1
    assert data.count(b"\n") == data.count(b"\r\n")


def test_accented_name_is_written_as_cp1252_bytes_not_utf8():
    data = F.render(ROWS, CUSTOMER)
    assert "José Müller".encode("cp1252") in data
    assert "José".encode("utf-8") not in data


def test_a_config_change_needs_no_code_change():
    other = {
        "encoding": "utf-8", "delimiter": "|", "line_ending": "\n",
        "columns": [{"role": r, "label": "H" + str(i)} for i, r in enumerate(F.ROLES)],
    }
    assert F.read_back(F.render(ROWS, other), other) == ROWS


def test_reading_a_file_with_the_wrong_config_is_refused():
    with pytest.raises(ValueError, match="does not match"):
        F.read_back(F.render(ROWS, DEFAULT), CUSTOMER)


# ---- encoding is never silently lossy ---------------------------------------------------------

def test_unencodable_character_stops_the_run_rather_than_becoming_a_question_mark():
    rows = copy.deepcopy(ROWS)
    rows[0]["employee_name"] = "李 Wei"
    with pytest.raises(UnicodeEncodeError):
        F.render(rows, CUSTOMER)


def test_the_same_name_is_fine_in_utf8():
    rows = copy.deepcopy(ROWS)
    rows[0]["employee_name"] = "李 Wei"
    assert F.read_back(F.render(rows, DEFAULT), DEFAULT)[0]["employee_name"] == "李 Wei"


# ---- command line -----------------------------------------------------------------------------

def test_cli_renders_the_default_file(tmp_path):
    out = tmp_path / "out.csv"
    assert F.main(["--config", str(SAMPLE / "default-config.json"),
                   "--rows", str(SAMPLE / "rows-sample.json"), "--out", str(out)]) == 0
    assert F.read_back(out.read_bytes(), DEFAULT) == ROWS


def test_cli_reports_an_unencodable_name_and_writes_nothing(tmp_path):
    rows = copy.deepcopy(ROWS)
    rows[1]["employee_name"] = "李"
    rows_path = tmp_path / "rows.json"
    rows_path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    out = tmp_path / "out.csv"
    assert F.main(["--config", str(SAMPLE / "customer-config-example.json"),
                   "--rows", str(rows_path), "--out", str(out)]) == 1
    assert not out.exists()


def test_cli_bad_config_exits_1(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps(cfg_with(DEFAULT, delimiter=":")), encoding="utf-8")
    assert F.main(["--config", str(bad), "--rows", str(SAMPLE / "rows-sample.json")]) == 1


def test_cli_missing_input_exits_2(tmp_path):
    assert F.main(["--config", str(tmp_path / "nope.json"), "--rows", str(SAMPLE / "rows-sample.json")]) == 2


# ---- the app's readiness, on the real repo and on fixtures ------------------------------------

def test_repo_has_no_format_option_and_no_writer():
    findings, states = R.run(root=ROOT)
    by = {s["id"]: s["state"] for s in states}
    assert by["config option"] == "absent"
    assert by["export writer"] == "absent"
    cats = {f["category"] for f in findings}
    assert {"config-absent", "writer-absent"} <= cats


def test_merged_pr_on_a_to_do_ticket_is_flagged_as_inconsistent():
    findings, _ = R.run(root=ROOT)
    assert "status-vs-development" in {f["category"] for f in findings}


def test_merged_pr_with_no_ticket_commit_is_flagged_as_untraceable():
    findings, _ = R.run(root=ROOT)
    assert "merged-pr-not-traceable" in {f["category"] for f in findings}


def test_writer_in_app_code_is_detected(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ShiftPayExportWriter.js").write_text("var w = new ShiftPayExportWriter();\n", encoding="utf-8")
    findings, states = R.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "export writer")["state"] == "present"
    assert "writer-absent" not in {f["category"] for f in findings}


def test_config_option_in_a_widget_schema_is_detected(tmp_path):
    w = tmp_path / "Employee Calendar UI Widget"
    w.mkdir()
    (w / "option-schema.json").write_text('{"csv_delimiter": ","}', encoding="utf-8")
    _, states = R.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "config option")["state"] == "present"


def test_comments_about_the_csv_do_not_count_as_a_writer(tmp_path):
    sc = tmp_path / "Script Includes"
    sc.mkdir()
    (sc / "ShiftPayExportNotifier.js").write_text("// ... build the CSV and attach it ...\n", encoding="utf-8")
    _, states = R.run(root=tmp_path, jira_path=None)
    assert next(s for s in states if s["id"] == "export writer")["state"] == "absent"
