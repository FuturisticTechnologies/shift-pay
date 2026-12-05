"""SP-42: the Table API query checker (analytics/SP-42-table-api-queries/query_check.py).

The checker is loaded by path because its folder name has hyphens. Each rule is proven
on a small synthetic .pbit written to tmp_path, and the shipped template is checked for
the defects it is known to have. The template's findings are asserted by name, so a fix
to the template changes a test on purpose rather than passing silently.
"""
import importlib.util
import json
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "analytics" / "SP-42-table-api-queries"
TEMPLATE = ROOT / "Power BI" / "ShiftPay-Reports.pbit"
README = ROOT / "Power BI" / "README.md"

_spec = importlib.util.spec_from_file_location("query_check", PACK / "query_check.py")
qc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(qc)

SCOPE = "x_1995110_shift_0_"

FN_OK = (
    'fnNow = (table as text, fields as text) as table => let '
    'GetPage = Json.Document(Web.Contents(Instance, [RelativePath = "api/now/table/" & table, '
    'Query = [sysparm_fields = fields, sysparm_exclude_reference_link = "true", sysparm_limit = "1000"]])), '
    'Pages = List.Generate(() => 0, each true, each _ + 1000, each GetPage), '
    'AsTable = if List.IsEmpty(Pages) then #table(Columns, {}) else Table.FromRecords(Pages), '
    'Blanked = Table.ReplaceValue(AsTable, "", null, Replacer.ReplaceValue, {}) in Blanked'
)


def query_table(name, source, fields):
    return {
        "name": name,
        "columns": [{"name": f} for f in fields],
        "partitions": [{"name": name, "source": {"type": "m", "expression": [
            "let\n  Source = fnNow(\"%s\", \"%s\")\nin\n  Source" % (source, ",".join(fields))]}}],
    }


def build_pbit(path, tables, measures=(), relationships=(), visuals=(), fn=FN_OK):
    if measures:
        tables[0].setdefault("measures", []).extend(measures)
    model = {"tables": tables, "relationships": list(relationships),
             "expressions": [{"name": "fnNow", "expression": [fn]}]}
    layout = {"sections": [{"visualContainers": [{"config": {"singleVisual": {"prototypeQuery": v}}}
                                                for v in visuals]}]}
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("DataModelSchema", json.dumps({"model": model}).encode("utf-16"))
        zf.writestr("Report/Layout", json.dumps(layout).encode("utf-16"))
    return path


def readme(path, rows, rebuild_claim="six", extra=""):
    lines = ["# Power BI", "", "## Fastest rebuild", "",
             "The template carries the %s queries, the type coercions." % rebuild_claim, "",
             "**`Corrections` is not in the template** — it is legitimately empty.", "", "---", "",
             "## Rebuilding", "", "| Query | Table | Fields |", "|---|---|---|"]
    lines += ["| `%s` | `%s` | `%s` |" % (n, t, ",".join(f)) for n, t, f in rows]
    lines += ["", extra]
    return write(path, "\n".join(lines) + "\n")


def write(path, text):
    path.write_text(text, encoding="utf-8")
    return path


def cats(findings):
    return sorted(f["category"] for f in findings)


def check(tmp_path, tables, rows, measures=(), relationships=(), visuals=(), fn=FN_OK,
          rebuild_claim="one", extra=""):
    template = build_pbit(tmp_path / "t.pbit", tables, measures, relationships, visuals, fn)
    rd = readme(tmp_path / "README.md", rows, rebuild_claim, extra)
    findings, queries, _ = qc.run(template, rd)
    return findings


def simple_pair():
    fields = ["sys_id", "u_user", "u_amount"]
    tables = [query_table("FactPay", SCOPE + "summary", fields)]
    rows = [("FactPay", SCOPE + "summary", fields)]
    measure = {"name": "Total", "expression": "SUM(FactPay[u_amount])"}
    return tables, rows, [measure], [{"fromTable": "FactPay", "fromColumn": "u_user",
                                      "toTable": "FactPay", "toColumn": "u_user"}]


# ---- the shipped template and README -------------------------------------------------

@pytest.fixture(scope="module")
def real():
    return qc.run(TEMPLATE, README)


def test_template_has_six_fetch_queries_and_readme_lists_seven(real):
    findings, queries, rows = real
    assert len(queries) == 6
    assert len(rows) == 7


def test_corrections_is_a_declared_omission_not_a_finding(real):
    findings, _, _ = real
    assert not [f for f in findings if f["where"] == "Corrections"]


def test_real_template_has_no_used_but_unfetched_column(real):
    findings, _, _ = real
    assert "used-not-fetched" not in cats(findings)


def test_real_template_visuals_read_columns_from_the_wrong_table(real):
    findings, _, _ = real
    mismatches = sorted(f["where"] for f in findings if f["category"] == "visual-source-mismatch")
    assert mismatches == ["DimShiftType.name", "DimUser.name", "DimUser.name"]


def test_real_template_seven_queries_claim_is_wrong_for_the_template(real):
    findings, _, _ = real
    counts = [f for f in findings if f["category"] == "refresh-note-count"]
    assert len(counts) == 1
    assert counts[0]["where"] == "Fastest rebuild"
    assert "'seven queries' (7); the template has 6" in counts[0]["detail"]


def test_real_template_fnnow_keeps_every_guard(real):
    findings, _, _ = real
    assert "fnnow-guard-missing" not in cats(findings)
    assert "fnnow-missing" not in cats(findings)


def test_real_template_reports_unused_fetched_fields(real):
    findings, _, _ = real
    unused = {f["where"] for f in findings if f["category"] == "unused-field"}
    assert "Timesheets.status" in unused
    assert "DimUser.email" in unused
    assert "FactPay.u_month" in unused             # fetched, and no measure, visual or relationship uses it
    assert not any(w.endswith(".sys_id") for w in unused)   # key fields are exempt


# ---- the rules, one synthetic template each ------------------------------------------

def test_clean_pair_has_no_findings(tmp_path):
    tables, rows, measures, rels = simple_pair()
    assert check(tmp_path, tables, rows, measures, rels) == []


def test_measure_reading_an_unfetched_column_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    measures.append({"name": "Bad", "expression": "SUM(FactPay[u_missing])"})
    findings = check(tmp_path, tables, rows, measures, rels)
    assert cats(findings) == ["used-not-fetched"]
    assert findings[0]["where"] == "FactPay.u_missing"


def test_fetched_but_unused_field_is_flagged_and_key_field_is_not(tmp_path):
    tables, rows, measures, rels = simple_pair()
    tables[0]["columns"].append({"name": "u_spare"})
    rows[0] = ("FactPay", SCOPE + "summary", ["sys_id", "u_user", "u_amount", "u_spare"])
    tables[0]["partitions"][0]["source"]["expression"] = [
        'let Source = fnNow("%s", "sys_id,u_user,u_amount,u_spare") in Source' % (SCOPE + "summary")]
    findings = check(tmp_path, tables, rows, measures, rels)
    assert [f["where"] for f in findings if f["category"] == "unused-field"] == ["FactPay.u_spare"]


def test_relationship_counts_as_a_use(tmp_path):
    tables, rows, measures, rels = simple_pair()
    measures = []   # u_user is now used only by the relationship; u_amount is used by nothing
    findings = check(tmp_path, tables, rows, measures, rels)
    unused = [f["where"] for f in findings if f["category"] == "unused-field"]
    assert unused == ["FactPay.u_amount"]


def test_visual_filter_on_an_alias_counts_as_a_use(tmp_path):
    tables, rows, measures, rels = simple_pair()
    visual = {"From": [{"Name": "s", "Entity": "FactPay"}],
              "Where": [{"Column": {"Expression": {"SourceRef": {"Source": "s"}}, "Property": "u_user"}}],
              "Select": [{"Measure": {"Expression": {"SourceRef": {"Source": "s"}}, "Property": "Total"}}]}
    findings = check(tmp_path, tables, rows, measures, rels, visuals=[visual])
    assert "unused-field" not in cats(findings)


def test_table_outside_the_scope_prefix_is_flagged(tmp_path):
    fields = ["sys_id", "u_amount"]
    tables = [query_table("Stray", "some_other_table", fields)]
    rows = [("Stray", "some_other_table", fields)]
    findings = check(tmp_path, tables, rows, [{"name": "T", "expression": "SUM(Stray[u_amount])"}])
    assert "table-name" in cats(findings)


def test_sys_user_is_the_one_unscoped_table_allowed(tmp_path):
    fields = ["sys_id", "name"]
    tables = [query_table("DimUser", "sys_user", fields)]
    rows = [("DimUser", "sys_user", fields)]
    findings = check(tmp_path, tables, rows, [{"name": "N", "expression": "COUNTROWS(DimUser)"}])
    assert "table-name" not in cats(findings)


def test_duplicate_query_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    tables.append(query_table("FactPay", SCOPE + "summary", ["sys_id"]))
    findings = check(tmp_path, tables, rows, measures, rels)
    assert "duplicate-query" in cats(findings)


def test_missing_fnnow_guard_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    findings = check(tmp_path, tables, rows, measures, rels,
                     fn=FN_OK.replace("Table.ReplaceValue", "Table.Other"))
    assert cats(findings) == ["fnnow-guard-missing"]
    assert "empty-string to null" in findings[0]["detail"]


def test_missing_fnnow_function_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    template = build_pbit(tmp_path / "t.pbit", tables, measures, rels)
    with zipfile.ZipFile(template) as zf:
        model = json.loads(zf.read("DataModelSchema").decode("utf-16"))
    model["model"]["expressions"] = []
    with zipfile.ZipFile(template, "w") as zf:
        zf.writestr("DataModelSchema", json.dumps(model).encode("utf-16"))
        zf.writestr("Report/Layout", json.dumps({"sections": []}).encode("utf-16"))
    rd = readme(tmp_path / "README.md", rows)
    findings, _, _ = qc.run(template, rd)
    assert "fnnow-missing" in cats(findings)


def test_readme_field_list_drift_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    rows[0] = ("FactPay", SCOPE + "summary", ["sys_id", "u_user"])
    findings = check(tmp_path, tables, rows, measures, rels)
    assert "readme-fields-mismatch" in cats(findings)


def test_readme_source_drift_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    rows[0] = ("FactPay", SCOPE + "renamed", rows[0][2])
    findings = check(tmp_path, tables, rows, measures, rels)
    assert "readme-source-mismatch" in cats(findings)


def test_template_query_missing_from_readme_is_flagged(tmp_path):
    tables, rows, measures, rels = simple_pair()
    findings = check(tmp_path, tables, [], measures, rels)
    assert "readme-missing-query" in cats(findings)


def test_readme_query_not_in_template_is_flagged_unless_declared(tmp_path):
    tables, rows, measures, rels = simple_pair()
    extra = [("Ghost", SCOPE + "ghost", ["sys_id"])]
    findings = check(tmp_path, tables, rows + extra, measures, rels)
    assert "template-missing-query" in cats(findings)


def test_refresh_claim_matching_the_template_passes(tmp_path):
    tables, rows, measures, rels = simple_pair()
    findings = check(tmp_path, tables, rows, measures, rels, rebuild_claim="one")
    assert "refresh-note-count" not in cats(findings)


def test_refresh_claim_outside_the_rebuild_section_is_checked_against_the_readme_table(tmp_path):
    tables, rows, measures, rels = simple_pair()
    findings = check(tmp_path, tables, rows, measures, rels, rebuild_claim="one",
                     extra="Re-runs all seven queries.")
    # one row in the README table, so 'seven' is wrong outside the rebuild section
    assert [f["where"] for f in findings if f["category"] == "refresh-note-count"] == ["rest of README"]


# ---- inputs, outputs and exit codes ------------------------------------------------

def test_main_exit_codes_and_csv(tmp_path):
    csv_out = tmp_path / "usage.csv"
    assert qc.main(["--template", str(TEMPLATE), "--readme", str(README), "--csv", str(csv_out)]) == 1
    lines = csv_out.read_text(encoding="utf-8").splitlines()
    assert lines[0] == "query,source_table,field,status,used_by"
    assert any(line.startswith("FactPay,") for line in lines)
    assert qc.main(["--template", str(tmp_path / "missing.pbit"), "--readme", str(README)]) == 2


def test_clean_synthetic_main_returns_zero(tmp_path):
    tables, rows, measures, rels = simple_pair()
    template = build_pbit(tmp_path / "t.pbit", tables, measures, rels)
    rd = readme(tmp_path / "README.md", rows, rebuild_claim="one")
    assert qc.main(["--template", str(template), "--readme", str(rd)]) == 0
