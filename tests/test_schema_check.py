"""SP-38 analyst checks: the schema checker must catch every defect it names and pass a
correct schema.

The checker lives in analytics/SP-38-semantic-catalogue/, a folder name the import
system cannot address, so it is loaded by path.
"""
import importlib.util
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
ANALYTICS = ROOT / "analytics" / "SP-38-semantic-catalogue"
SAMPLES = ANALYTICS / "sample"
GOOD_DICT = SAMPLES / "sys_dictionary-sample.csv"
GOOD_CHOICES = SAMPLES / "sys_choice-sample.csv"
BAD_DICT = SAMPLES / "sys_dictionary-bad.csv"
BAD_CHOICES = SAMPLES / "sys_choice-bad.csv"

_spec = importlib.util.spec_from_file_location("schema_check", ANALYTICS / "schema_check.py")
sc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sc)

SHIFT = sc.SHIFT_TABLE
SUB = sc.SUBMISSION_TABLE


def dict_row(table, element, internal_type):
    return {"name": table, "element": element, "internal_type": internal_type}


def choice_row(element, value, inactive="false", table=SHIFT):
    return {"name": table, "element": element, "value": value, "label": value, "inactive": inactive}


def full_dictionary():
    """A dictionary with every SP-38 column correct and every preserved field present."""
    rows = [
        dict_row(SHIFT, "oc_role", "choice"),
        dict_row(SHIFT, "allow_weekday", "boolean"),
        dict_row(SHIFT, "allow_weekend_holiday", "boolean"),
        dict_row(SHIFT, "day_category", "choice"),
        dict_row(SHIFT, "color_hex", "string"),
        dict_row(SUB, "u_user", "reference"),
        dict_row(SUB, "u_date", "glide_date"),
        dict_row(SUB, "u_shift_type", "reference"),
        dict_row(SUB, "u_comment", "string"),
    ]
    return rows


def full_choices():
    return [
        choice_row("oc_role", "none"), choice_row("oc_role", "grants_co"),
        choice_row("oc_role", "consumes_co"),
        choice_row("day_category", "regular"), choice_row("day_category", "off"),
        choice_row("day_category", "holiday"),
    ]


def codes(findings):
    return [f["code"] for f in findings]


# ---- the samples ----

def test_the_good_sample_passes(capsys):
    assert sc.main([str(GOOD_DICT), "--choices", str(GOOD_CHOICES)]) == 0
    assert "No findings." in capsys.readouterr().out


def test_the_bad_sample_is_caught(capsys):
    assert sc.main([str(BAD_DICT), "--choices", str(BAD_CHOICES)]) == 1
    out = capsys.readouterr().out
    for code in (sc.WRONG_TYPE, sc.MISSING_COLUMN, sc.PREFIXED_COPY,
                 sc.CHOICE_MISMATCH, sc.PRESERVED_MISSING):
        assert code in out


# ---- AC-1 / AC-2: the five columns, with the right types ----

def test_a_complete_schema_has_no_findings():
    findings, summary = sc.check_schema(full_dictionary(), full_choices())
    assert findings == []
    assert len(summary["shift_columns_found"]) == 5


def test_a_missing_semantic_column_is_flagged():
    dictionary = [r for r in full_dictionary() if r["element"] != "day_category"]
    findings, _ = sc.check_schema(dictionary, full_choices())
    assert sc.MISSING_COLUMN in codes(findings)


def test_each_semantic_column_is_required():
    for element in sc.REQUIRED:
        dictionary = [r for r in full_dictionary() if r["element"] != element]
        findings, _ = sc.check_schema(dictionary, full_choices())
        assert any(element in f["detail"] for f in findings if f["code"] == sc.MISSING_COLUMN), element


def test_a_boolean_stored_as_a_string_is_a_wrong_type():
    dictionary = [dict_row(SHIFT, "allow_weekday", "string") if r["element"] == "allow_weekday" else r
                  for r in full_dictionary()]
    findings, _ = sc.check_schema(dictionary, full_choices())
    assert sc.WRONG_TYPE in codes(findings)


def test_a_choice_stored_as_a_string_is_a_wrong_type():
    dictionary = [dict_row(SHIFT, "oc_role", "string") if r["element"] == "oc_role" else r
                  for r in full_dictionary()]
    findings, _ = sc.check_schema(dictionary, full_choices())
    assert sc.WRONG_TYPE in codes(findings)


# ---- AC-3: the choice values ----

def test_a_missing_oc_role_choice_is_a_mismatch():
    choices = [c for c in full_choices() if c["value"] != "consumes_co"]
    findings, _ = sc.check_schema(full_dictionary(), choices)
    assert sc.CHOICE_MISMATCH in codes(findings)


def test_an_extra_active_choice_is_a_mismatch():
    choices = full_choices() + [choice_row("day_category", "weekend")]
    findings, _ = sc.check_schema(full_dictionary(), choices)
    assert sc.CHOICE_MISMATCH in codes(findings)


def test_an_inactive_choice_is_ignored():
    choices = full_choices() + [choice_row("oc_role", "legacy", inactive="true")]
    findings, _ = sc.check_schema(full_dictionary(), choices)
    assert findings == []


def test_choices_on_another_table_are_ignored():
    choices = full_choices() + [choice_row("oc_role", "other", table=SUB)]
    findings, _ = sc.check_schema(full_dictionary(), choices)
    assert findings == []


# ---- AC-4: no u_-prefixed copies ----

def test_a_prefixed_copy_of_any_semantic_column_is_flagged():
    for element in sc.REQUIRED:
        dictionary = full_dictionary() + [dict_row(SHIFT, "u_" + element, "string")]
        findings, _ = sc.check_schema(dictionary, full_choices())
        assert sc.PREFIXED_COPY in codes(findings), element


# ---- AC-5: the pre-existing u_ fields are still there ----

def test_a_removed_preserved_field_is_flagged():
    dictionary = [r for r in full_dictionary() if r["element"] != "u_shift_type"]
    findings, _ = sc.check_schema(dictionary, full_choices())
    assert sc.PRESERVED_MISSING in codes(findings)


def test_a_missing_shift_table_reports_every_column_missing():
    findings, summary = sc.check_schema([], full_choices())
    assert len(summary["shift_columns_found"]) == 0
    assert codes(findings).count(sc.MISSING_COLUMN) == 5


# ---- command line and file handling ----

def test_a_byte_order_mark_does_not_corrupt_the_first_column(tmp_path):
    path = tmp_path / "dict.csv"
    path.write_bytes(("﻿name,element,internal_type\n" + SHIFT + ",oc_role,choice\n").encode("utf-8"))
    rows = sc.load(str(path))
    assert rows[0]["name"] == SHIFT
