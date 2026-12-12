#!/usr/bin/env python3
"""SP-42 data-analyst check: one query per table, only the columns the report uses,
and refresh notes that match the model.

Reads the Power BI template (Power BI/ShiftPay-Reports.pbit) and Power BI/README.md.
Standard library only.

    python query_check.py                       # the shipped template and README
    python query_check.py --csv usage.csv       # also write the column-usage table
    python query_check.py --json

Column usage is taken from the model (measures, relationships, sort-by columns) and
from the report (visual Column fields and filters). A Measure field in a visual is a
model measure, so its columns are counted through the measure's DAX, not as a column.

Exit code: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TEMPLATE = ROOT / "Power BI" / "ShiftPay-Reports.pbit"
DEFAULT_README = ROOT / "Power BI" / "README.md"

SCOPE_PREFIX = "x_1995110_shift_0_"
UNSCOPED_TABLES = {"sys_user"}
# Key field kept for refresh identity, not for the report. Exempt from the unused check.
KEY_FIELDS = {"sys_id"}
# Load-bearing parts of the shared fnNow function (README §3). Their loss breaks refresh quietly.
FNNOW_GUARDS = {
    "RelativePath": "RelativePath request (URL must not be concatenated)",
    "List.Generate": "pagination loop",
    "sysparm_limit": "page size",
    "sysparm_exclude_reference_link": "reference-link suppression",
    "Table.ReplaceValue": "empty-string to null step",
    "#table(Columns, {})": "empty-table branch (zero-column table guard)",
}
FNNOW_CALL = re.compile(r'fnNow\("([^"]+)",\s*"([^"]+)"\)')
DAX_REF = re.compile(r"'?(\w+)'?\[([^\]]+)\]")
NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
                "seven": 7, "eight": 8, "nine": 9, "ten": 10}
QUERY_CLAIM = re.compile(r"\b(" + "|".join(NUMBER_WORDS) + r")\s+(?:REST\s+)?queries\b", re.IGNORECASE)
# e.g. "**`Corrections` is not in the template**" — a declared, deliberate omission.
DECLARED_OMISSION = re.compile(r"`(\w+)` is not in the template")
README_QUERY_ROW = re.compile(r"^\|\s*`(\w+)`\s*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|\s*$")


def flag(findings, category, where, detail):
    findings.append({"category": category, "where": where, "detail": detail})


def text_of(value):
    """DAX and M expressions are stored as a string or as a list of lines."""
    if isinstance(value, list):
        return "".join(value)
    return value or ""


def read_pbit(path):
    with zipfile.ZipFile(path) as zf:
        model = json.loads(zf.read("DataModelSchema").decode("utf-16"))["model"]
        layout = json.loads(zf.read("Report/Layout").decode("utf-16"))
    return model, expand_nested(layout)


def expand_nested(obj):
    """Power BI stores visual configs as JSON strings inside the layout. Decode them."""
    if isinstance(obj, str) and obj[:1] in ("{", "["):
        try:
            return expand_nested(json.loads(obj))
        except ValueError:
            return obj
    if isinstance(obj, dict):
        return {k: expand_nested(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [expand_nested(v) for v in obj]
    return obj


def fetch_queries(model):
    """(query name, source table, [fields]) for every fnNow query in the model."""
    out = []
    for table in model["tables"]:
        for part in table.get("partitions", []):
            match = FNNOW_CALL.search(text_of(part.get("source", {}).get("expression")))
            if match:
                out.append((table["name"], match.group(1), [f.strip() for f in match.group(2).split(",")]))
    return out


def collect_usage(model, layout, mismatches=None):
    """(table, column) -> set of reasons the report uses it.

    A visual's Select item carries a label such as 'DimShiftType.name'. When that label
    names a different table from the query the visual is built on, the label is the
    column the author meant, so it is counted under that table, and the mismatch is
    appended to `mismatches` for the caller to report.
    """
    used = {}

    def add(table, column, reason):
        used.setdefault((table, column), set()).add(reason)

    for table in model["tables"]:
        for measure in table.get("measures", []):
            for ref_table, ref_col in DAX_REF.findall(text_of(measure.get("expression"))):
                add(ref_table, ref_col, "measure " + measure["name"])
        for column in table.get("columns", []):
            if column.get("sortByColumn"):
                add(table["name"], column["name"], "sort-by")
    for rel in model.get("relationships", []):
        add(rel["fromTable"], rel["fromColumn"], "relationship")
        add(rel["toTable"], rel["toColumn"], "relationship")
    for entity, prop, where in report_columns(layout, mismatches if mismatches is not None else []):
        add(entity, prop, where)
    return used


def report_columns(obj, mismatches, aliases=None):
    """Yield (entity, property, where) for every Column reference in the report layout.

    Visual queries name their source by alias (From: [{Name: 's', Entity: 'FactPay'}]) and
    filters refer to the same alias, so the alias map is inherited down the tree.
    """
    aliases = dict(aliases or {})
    if isinstance(obj, dict):
        if isinstance(obj.get("From"), list):
            for src in obj["From"]:
                aliases[src.get("Name")] = src.get("Entity")
        if isinstance(obj.get("prototypeQuery"), dict):
            for src in obj["prototypeQuery"].get("From", []):
                aliases[src.get("Name")] = src.get("Entity")
        if "Column" in obj and isinstance(obj["Column"], dict):
            col = obj["Column"]
            ref = (col.get("Expression") or {}).get("SourceRef", {})
            source_entity = ref.get("Entity") or aliases.get(ref.get("Source"))
            label = obj.get("Name") if isinstance(obj.get("Name"), str) else ""
            label_entity = label.split(".")[0] if "." in label else None
            entity = label_entity or source_entity
            if label_entity and source_entity and label_entity != source_entity:
                mismatches.append({"label": label, "source": source_entity, "property": col.get("Property")})
            if entity and col.get("Property"):
                yield entity, col["Property"], "visual or filter"
        for value in obj.values():
            yield from report_columns(value, mismatches, aliases)
    elif isinstance(obj, list):
        for value in obj:
            yield from report_columns(value, mismatches, aliases)


def readme_query_rows(text):
    rows = {}
    for line in text.splitlines():
        match = README_QUERY_ROW.match(line.strip())
        if match:
            name, table, fields = match.groups()
            rows[name] = (table, [f.strip() for f in fields.split(",")])
    return rows


def readme_fastest_rebuild(text):
    """The 'Fastest rebuild' section: where the README talks about the template."""
    start = text.find("## Fastest rebuild")
    if start < 0:
        return ""
    end = text.find("\n---", start)
    return text[start:end if end > 0 else len(text)]


def check_queries(model, layout, readme_text, findings, usage_rows):
    queries = fetch_queries(model)
    template = {}
    for query_name, source, fields in queries:
        if query_name in template:
            flag(findings, "duplicate-query", query_name, "more than one fetch query for this table")
        template[query_name] = (source, fields)
        if not source.startswith(SCOPE_PREFIX) and source not in UNSCOPED_TABLES:
            flag(findings, "table-name", query_name, "source %r is outside the scope prefix" % source)

    mismatches = []
    used = collect_usage(model, layout, mismatches)
    for item in mismatches:
        flag(findings, "visual-source-mismatch", item["label"],
             "visual query is built on %s but its column label says %s; the column is read from the wrong table"
             % (item["source"], item["label"]))
    for query_name, (source, fields) in template.items():
        for column in fields:
            reasons = sorted(used.get((query_name, column), []))
            if column in KEY_FIELDS:
                status = "key (kept for refresh)"
            elif reasons:
                status = "used"
            else:
                status = "unused"
                flag(findings, "unused-field", query_name + "." + column,
                     "fetched but no measure, relationship, sort or visual uses it")
            usage_rows.append([query_name, source, column, status, "; ".join(reasons)])
        for (table, column), reasons in used.items():
            if table == query_name and column not in fields:
                flag(findings, "used-not-fetched", query_name + "." + column,
                     "the report uses this column but the query does not fetch it (%s)" % ", ".join(sorted(reasons)))

    readme_rows = readme_query_rows(readme_text)
    for name in sorted(set(template) - set(readme_rows)):
        flag(findings, "readme-missing-query", name, "in the template, not in the README query table")
    declared_omissions = set(DECLARED_OMISSION.findall(readme_text))
    for name in sorted(set(readme_rows) - set(template)):
        if name in declared_omissions:
            continue  # the README says on purpose it is not in the template
        flag(findings, "template-missing-query", name,
             "in the README query table, not in the template, and the README does not say why")
    for name in sorted(set(template) & set(readme_rows)):
        source, fields = template[name]
        r_source, r_fields = readme_rows[name]
        if source != r_source:
            flag(findings, "readme-source-mismatch", name,
                 "template %r, README %r" % (source, r_source))
        if fields != r_fields:
            flag(findings, "readme-fields-mismatch", name,
                 "template fields %s; README fields %s" % (",".join(fields), ",".join(r_fields)))
    return template, readme_rows


def check_fnnow(model, findings):
    for table in model["tables"]:
        for part in table.get("partitions", []):
            expr = text_of(part.get("source", {}).get("expression"))
            if "fnNow" in expr and "let" in expr and "Source = fnNow(" in expr:
                continue
            if "fnNow(" in expr:
                flag(findings, "fnnow-call-shape", table["name"], "unexpected fnNow call shape")
    for expression in model.get("expressions", []):
        if expression.get("name") == "fnNow":
            body = text_of(expression.get("expression"))
            for needle, what in FNNOW_GUARDS.items():
                if needle not in body:
                    flag(findings, "fnnow-guard-missing", "fnNow",
                         "%s is missing (%s)" % (what, needle))
            return
    flag(findings, "fnnow-missing", "fnNow", "the shared fnNow function is not in the model")


def check_refresh_notes(readme_text, template_count, readme_count, findings):
    """Every 'N queries' claim must match the set it describes.

    Inside the 'Fastest rebuild' section the claim is about the template. Elsewhere it is
    about the full model, which README §3 lists as the table of fetch queries.
    """
    rebuild = readme_fastest_rebuild(readme_text)
    body = readme_text.replace(rebuild, "")
    for claim_text, expected, where in ((rebuild, template_count, "Fastest rebuild"),
                                        (body, readme_count, "rest of README")):
        for match in QUERY_CLAIM.finditer(claim_text):
            said = NUMBER_WORDS[match.group(1).lower()]
            if said != expected:
                flag(findings, "refresh-note-count", where,
                     "says '%s' (%d); the %s has %d"
                     % (match.group(0), said, "template" if where == "Fastest rebuild" else "model table", expected))


def run(template, readme, usage_rows=None):
    findings = []
    usage_rows = [] if usage_rows is None else usage_rows
    model, layout = read_pbit(template)
    readme_text = Path(readme).read_text(encoding="utf-8")
    template_queries, readme_rows = check_queries(model, layout, readme_text, findings, usage_rows)
    check_fnnow(model, findings)
    check_refresh_notes(readme_text, len(template_queries), len(readme_rows), findings)
    return findings, template_queries, readme_rows


def main(argv=None):
    p = argparse.ArgumentParser(description="SP-42 Table API query check")
    p.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    p.add_argument("--readme", default=str(DEFAULT_README))
    p.add_argument("--csv", help="write the column-usage table to this file")
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    usage_rows = []
    try:
        findings, template_queries, readme_rows = run(args.template, args.readme, usage_rows)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as fh:
            writer = csv.writer(fh)
            writer.writerow(["query", "source_table", "field", "status", "used_by"])
            writer.writerows(usage_rows)
    if args.json:
        print(json.dumps({"queries": len(template_queries), "findings": findings}, indent=2))
    else:
        print("fetch queries in template: %d; in README table: %d" % (len(template_queries), len(readme_rows)))
        for f in findings:
            print("%-24s %-32s %s" % (f["category"], f["where"], f["detail"]))
        print("findings: %d" % len(findings))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
