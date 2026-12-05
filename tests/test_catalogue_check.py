"""SP-37 analyst checks: the catalogue checker must catch every defect it names, and a
rename must be provably semantic-free.

The checker lives in analytics/SP-37-shift-semantics/, a folder name the import
system cannot address, so it is loaded by path.
"""
import importlib.util
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
ANALYTICS = ROOT / "analytics" / "SP-37-shift-semantics"
SAMPLES = ANALYTICS / "sample"
BEFORE = SAMPLES / "catalogue-before.csv"
AFTER = SAMPLES / "catalogue-after-rename.csv"
BAD = SAMPLES / "catalogue-bad.csv"

_spec = importlib.util.spec_from_file_location("catalogue_check", ANALYTICS / "catalogue_check.py")
cc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cc)

HEADER = "sys_id,name,active,oc_role,allow_weekday,allow_weekend_holiday,day_category,rate,currency"


def row(sys_id="s1", name="Day shift", active="true", oc_role="none", weekday="true",
        weekend="false", category="regular", rate="0", currency=""):
    return {"sys_id": sys_id, "name": name, "active": active, "oc_role": oc_role,
            "allow_weekday": weekday, "allow_weekend_holiday": weekend,
            "day_category": category, "rate": rate, "currency": currency}


def co_row(sys_id="co", name="Comp day"):
    return row(sys_id=sys_id, name=name, oc_role="consumes_co", category="holiday")


def write_csv(path, rows):
    lines = [HEADER]
    for r in rows:
        lines.append(",".join(r[k] for k in HEADER.split(",")))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def codes(findings):
    return [f["code"] for f in findings]


# ---- the samples: the rename is semantic-free, and the backfill matches intent ----

def test_a_rename_with_identical_semantics_is_clean(capsys):
    assert cc.main([str(AFTER), "--before", str(BEFORE)]) == 0


def test_the_before_export_matches_the_backfill_intent(capsys):
    assert cc.main([str(BEFORE), "--backfill-check"]) == 0


def test_the_bad_sample_is_caught(capsys):
    assert cc.main([str(BAD), "--before", str(BEFORE)]) == 1
    out = capsys.readouterr().out
    assert cc.SEMANTICS_CHANGED in out
    assert cc.BAD_DAY_CATEGORY in out
    assert cc.CO_ROLE_COUNT in out
    assert cc.NO_CURRENCY in out


# ---- AC-1: a rename that changes semantics is caught; one that does not, is not ----

def test_swapping_names_of_two_shift_types_is_not_a_semantic_change():
    before = [row("a", "OC", weekday="false", weekend="true", category="holiday"), co_row()]
    after = [row("a", "Day shift", weekday="false", weekend="true", category="holiday"), co_row()]
    assert cc.compare_before(before, after) == []


def test_a_changed_allow_flag_is_a_semantic_change_even_with_the_same_name():
    before = [row("a", "UK", weekday="true")]
    after = [row("a", "UK", weekday="false", weekend="true", category="holiday")]
    findings = cc.compare_before(before, after)
    assert cc.SEMANTICS_CHANGED in codes(findings)
    assert "(UK)" in findings[0]["detail"]


def test_a_changed_oc_role_is_a_semantic_change():
    before = [row("a", "UK")]
    after = [row("a", "UK", oc_role="grants_co", category="holiday")]
    assert cc.SEMANTICS_CHANGED in codes(cc.compare_before(before, after))


def test_a_removed_or_added_shift_type_is_reported_as_membership_change():
    before = [row("a", "UK"), row("b", "US")]
    after = [row("a", "UK"), row("c", "New")]
    found = codes(cc.compare_before(before, after))
    assert cc.ROW_REMOVED in found
    assert cc.ROW_ADDED in found


def test_description_is_not_part_of_the_comparison():
    before = [dict(row("a", "UK"), description="old text")]
    after = [dict(row("a", "UK"), description="a completely different text")]
    assert cc.compare_before(before, after) == []


# ---- AC-2 / AC-3: validation is on columns, and is name-blind ----

@pytest.mark.parametrize("category", ["", "weekend", "REGULAR-ISH"])
def test_a_bad_day_category_is_flagged(category):
    findings, _ = cc.check_catalogue([co_row(), row("a", "Zzz", category=category)])
    assert cc.BAD_DAY_CATEGORY in codes(findings)


def test_a_bad_oc_role_is_flagged():
    findings, _ = cc.check_catalogue([co_row(), row("a", "UK", oc_role="grant")])
    assert cc.BAD_OC_ROLE in codes(findings)


def test_a_non_boolean_allow_flag_is_flagged():
    findings, _ = cc.check_catalogue([co_row(), row("a", "UK", weekday="maybe")])
    assert cc.BAD_BOOLEAN in codes(findings)


def test_two_consumes_co_rows_are_flagged_and_both_are_named():
    findings, _ = cc.check_catalogue([co_row("c1", "CO"), co_row("c2", "Time in lieu")])
    msg = [f["detail"] for f in findings if f["code"] == cc.CO_ROLE_COUNT][0]
    assert "2 shift types" in msg and "CO" in msg and "Time in lieu" in msg


def test_no_consumes_co_row_is_flagged_when_co_is_enabled():
    findings, _ = cc.check_catalogue([row("a", "UK")])
    assert cc.CO_ROLE_COUNT in codes(findings)


def test_no_consumes_co_row_is_fine_when_co_is_disabled():
    findings, _ = cc.check_catalogue([row("a", "UK")], co_enabled=False)
    assert cc.CO_ROLE_COUNT not in codes(findings)


def test_a_paid_shift_with_no_currency_is_flagged_not_assumed():
    findings, _ = cc.check_catalogue([co_row(), row("a", "UK", rate="10", currency="")])
    assert cc.NO_CURRENCY in codes(findings)


def test_an_inactive_row_is_never_checked():
    findings, summary = cc.check_catalogue([co_row(), row("a", "Old", active="false", category="")])
    assert findings == []
    assert summary["active"] == 1


# ---- AC-3 optional: the backfill intent (the one place names are used) ----

def test_a_backfill_row_with_the_wrong_semantics_is_a_mismatch():
    findings, _ = cc.check_backfill([row("a", "UK", weekday="false", weekend="true", category="holiday")])
    assert cc.BACKFILL_MISMATCH in codes(findings)


def test_a_name_the_backfill_did_not_know_is_not_a_finding():
    findings, unknown = cc.check_backfill([row("a", "Brand new shift")])
    assert findings == []
    assert unknown == ["Brand new shift"]


# ---- summary and command line ----

def test_summary_counts_active_rows_by_role_and_category():
    rows = [co_row(), row("a", "UK"), row("b", "Leave", category="off")]
    _, summary = cc.check_catalogue(rows)
    assert summary["active"] == 3
    assert summary["by_oc_role"] == {"consumes_co": 1, "none": 2}
    assert summary["by_day_category"] == {"holiday": 1, "regular": 1, "off": 1}


def test_main_exits_zero_on_a_clean_export(tmp_path):
    path = write_csv(tmp_path / "clean.csv", [co_row(), row("a", "UK")])
    assert cc.main([str(path)]) == 0


def test_main_exits_one_on_a_finding(tmp_path):
    path = write_csv(tmp_path / "bad.csv", [co_row(), row("a", "UK", category="")])
    assert cc.main([str(path)]) == 1


def test_a_byte_order_mark_does_not_corrupt_the_first_column(tmp_path):
    path = tmp_path / "bom.csv"
    path.write_bytes(("﻿" + HEADER + "\n" + "co,Comp day,true,consumes_co,true,false,holiday,0,\n")
                     .encode("utf-8"))
    rows = cc.load(str(path))
    assert rows[0]["sys_id"] == "co"
