#!/usr/bin/env python3
"""SP-44 data-analyst check: every money measure filters u_period_type = "month".

The summary table holds clipped week rows alongside month rows, so a money figure that
does not filter to month double-counts. This checker reads the Power BI template model
(Power BI/ShiftPay-Reports.pbit) and the report layout, and optionally a summary export,
and reports every place that rule is broken. Standard library only.

    python money_filter_check.py                              # template and README
    python money_filter_check.py --summary sample/summary.csv # also reconcile an export
    python money_filter_check.py --csv measures.csv --json

Measures are checked with their DAX, transitively: a measure that only combines other
money measures inherits their filter. A visual that places a raw money column is an
implicit, unfiltered SUM, so it is reported separately.

Exit code: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import zipfile
from decimal import Decimal, InvalidOperation
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TEMPLATE = ROOT / "Power BI" / "ShiftPay-Reports.pbit"
DEFAULT_README = ROOT / "Power BI" / "README.md"

# Columns of the summary table that feed a money figure. u_amount and u_rate_snapshot are
# money; u_count is volume, but it doubles on the same week rows, so it is checked too.
MONEY_OR_VOLUME = {"u_amount": "money", "u_rate_snapshot": "money", "u_count": "volume"}
PERIOD_FILTER = re.compile(r'FactPay\[u_period_type\]\s*=\s*"month"')
PERIOD_MENTION = re.compile(r"u_period_type")
FACT_REF = re.compile(r"'?FactPay'?\[(\w+)\]")
# A bracketed name not preceded by a table name is a measure reference: [Total Pay].
MEASURE_REF = re.compile(r"(?<![\w'\]])\[([^\[\]]+)\]")
LIVE_RATE = "DimShiftType[rate]"
# Measures that read the live catalogue rate on purpose. Each is a documented exception to
# CLAUDE.md's rule that money never comes from live catalogue rates.
LIVE_RATE_EXCEPTIONS = {
    "Value At Current Rates": "by design: the 'what would it be at today's rate' comparison",
    "Rate Drift Rows": "by design: counts rows whose snapshot differs from today's rate",
}
RULE_TEXT = 'Every money measure filters `u_period_type = "month"`'
SUMMARY_COLUMNS = ("u_user", "u_period_type", "u_period_start", "u_year", "u_month", "u_shift_type",
                   "u_count", "u_rate_snapshot", "u_amount", "u_currency")


def flag(findings, category, where, detail):
    findings.append({"category": category, "where": where, "detail": detail})


def dax(value):
    return "".join(value) if isinstance(value, list) else (value or "")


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


def load_template(path):
    with zipfile.ZipFile(path) as zf:
        model = json.loads(zf.read("DataModelSchema").decode("utf-16"))["model"]
        layout = expand_nested(json.loads(zf.read("Report/Layout").decode("utf-16")))
    return model, layout


def model_measures(model, findings):
    measures = {}
    for table in model["tables"]:
        for measure in table.get("measures", []):
            name = measure["name"]
            if name in measures:
                flag(findings, "duplicate-measure", name, "defined more than once in the model")
            measures[name] = {"table": table["name"], "expr": dax(measure.get("expression"))}
    return measures


def report_refs(obj, out, aliases=None):
    """Collect (entity, property, label) for every Column reference, and visual Measure names.

    Visual queries name their source by alias and filters refer to the same alias, so the
    alias map is inherited down the tree. A Select label such as 'DimUser.name' names the
    column the author meant; it is used in preference to the query's own source.
    """
    aliases = dict(aliases or {})
    if isinstance(obj, dict):
        if isinstance(obj.get("From"), list):
            for src in obj["From"]:
                aliases[src.get("Name")] = src.get("Entity")
        if isinstance(obj.get("prototypeQuery"), dict):
            for src in obj["prototypeQuery"].get("From", []):
                aliases[src.get("Name")] = src.get("Entity")
        if isinstance(obj.get("Column"), dict):
            col = obj["Column"]
            ref = (col.get("Expression") or {}).get("SourceRef", {})
            source = ref.get("Entity") or aliases.get(ref.get("Source"))
            label = obj.get("Name") if isinstance(obj.get("Name"), str) else ""
            entity = label.split(".")[0] if "." in label else source
            if entity and col.get("Property"):
                out["columns"].append((entity, col["Property"], label or "visual or filter"))
        if isinstance(obj.get("Measure"), dict) and obj["Measure"].get("Property"):
            out["measures"].append(obj["Measure"]["Property"])
        for value in obj.values():
            report_refs(value, out, aliases)
    elif isinstance(obj, list):
        for value in obj:
            report_refs(value, out, aliases)


def analyse_measures(measures, findings):
    """Per measure: the raw money columns it reads, the measures it uses, and whether it filters."""
    info = {}
    for name, m in measures.items():
        expr = m["expr"]
        has_filter = bool(PERIOD_FILTER.search(expr))
        mentions = len(PERIOD_MENTION.findall(expr))
        if mentions > len(PERIOD_FILTER.findall(expr)):
            flag(findings, "period-filter-form", name,
                 "mentions u_period_type in a form other than FactPay[u_period_type] = \"month\"")
        if LIVE_RATE in expr and name not in LIVE_RATE_EXCEPTIONS:
            flag(findings, "live-rate-read", name,
                 "reads the live catalogue rate; money must come from u_rate_snapshot")
        info[name] = {
            "raw": sorted({c for c in FACT_REF.findall(expr) if c in MONEY_OR_VOLUME}),
            "deps": sorted({d for d in MEASURE_REF.findall(expr) if d in measures and d != name}),
            "filter": has_filter,
        }

    memo = {}

    def is_money(name, seen=()):
        if name in memo:
            return memo[name]
        if name in seen:
            return False
        result = bool(info[name]["raw"]) or any(is_money(d, seen + (name,)) for d in info[name]["deps"])
        memo[name] = result
        return result

    ok_memo = {}

    def ok(name, seen=()):
        """True when the measure's money is filtered to month, on its own or through its inputs."""
        if name in ok_memo:
            return ok_memo[name]
        if name in seen or not is_money(name):
            return True
        if info[name]["filter"]:
            result = True
        elif info[name]["raw"]:
            result = False
        else:
            result = all(ok(d, seen + (name,)) for d in info[name]["deps"] if is_money(d))
        ok_memo[name] = result
        return result

    rows = []
    for name in sorted(measures):
        row = dict(info[name])
        row["money"] = is_money(name)
        row["ok"] = ok(name)
        if not row["money"]:
            row["status"] = "not money"
        elif info[name]["filter"]:
            row["status"] = "filtered"
        elif info[name]["raw"]:
            row["status"] = "UNFILTERED"
            flag(findings, "unfiltered-money-measure", name,
                 "reads %s with no u_period_type = \"month\" filter; week rows double-count"
                 % ", ".join("FactPay." + c for c in info[name]["raw"]))
        elif row["ok"]:
            row["status"] = "derived, inherits filter"
        else:
            row["status"] = "derived from an unfiltered measure"
        rows.append((name, row))
    return rows


def check_report(refs, measures, findings):
    for entity, prop, label in refs["columns"]:
        if entity == "FactPay" and prop in MONEY_OR_VOLUME:
            flag(findings, "implicit-aggregation", label,
                 "a visual places FactPay.%s directly; Power BI sums it with no period filter. Use the measure."
                 % prop)
    for name in refs["measures"]:
        if name not in measures:
            flag(findings, "visual-unknown-measure", name, "a visual uses a measure the model does not define")


def check_readme(readme_text, findings):
    if RULE_TEXT not in readme_text:
        flag(findings, "rule-not-documented", "Power BI/README.md",
             "the period-filter rule is not stated where a maintainer will look")


def load_summary(path):
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        missing = [c for c in SUMMARY_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError("%s lacks columns %s" % (path, missing))
        return list(reader)


def money(value, where):
    try:
        return Decimal((value or "0").strip() or "0")
    except InvalidOperation:
        raise ValueError("%s: not a number: %r" % (where, value))


def reconcile(rows, findings):
    """Month totals against the unfiltered total, per currency, plus the states that make a total untrustworthy."""
    totals = {}
    by_user_type = {}
    week_groups = {}
    month_groups = {}
    currencies = set()
    for i, r in enumerate(rows, start=2):
        where = "line %d" % i
        cur = (r.get("u_currency") or "").strip()
        currencies.add(cur or "(blank)")
        if not cur:
            flag(findings, "blank-currency", where, "a summary row has no currency; it cannot be totalled")
        amount = money(r.get("u_amount"), where)
        rate = money(r.get("u_rate_snapshot"), where)
        count = money(r.get("u_count"), where)
        ptype = (r.get("u_period_type") or "").strip()
        user = (r.get("u_user") or "").strip()
        key = (user, r.get("u_year"), r.get("u_month"), r.get("u_shift_type"), cur)
        if ptype == "month":
            t = totals.setdefault(cur or "(blank)", {"month": Decimal(0), "week": Decimal(0)})
            t["month"] += amount
            by_user_type.setdefault(user, set()).add("month")
            month_groups[key] = month_groups.get(key, Decimal(0)) + amount
            if amount > 0 and rate == 0:
                flag(findings, "amount-without-rate", where, "%s: amount %s with a zero rate snapshot"
                     % (user, amount))
            if count > 0 and rate == 0:
                flag(findings, "zero-rate-snapshot", where, "%s: %s shifts at a zero rate snapshot "
                     "(expected only for unpaid shift types)" % (user, count))
        elif ptype == "week":
            t = totals.setdefault(cur or "(blank)", {"month": Decimal(0), "week": Decimal(0)})
            t["week"] += amount
            by_user_type.setdefault(user, set()).add("week")
            week_groups[key] = week_groups.get(key, Decimal(0)) + amount
        else:
            flag(findings, "unknown-period-type", where,
                 "u_period_type %r is neither month nor week; a month filter silently drops it" % ptype)

    for user, kinds in sorted(by_user_type.items()):
        if "week" in kinds and "month" not in kinds:
            flag(findings, "week-only-user", user or "(blank)",
                 "has week rows and no month row; the report shows nothing for them")
    for key, month_amount in sorted(month_groups.items()):
        if key in week_groups and week_groups[key] != month_amount:
            flag(findings, "week-month-mismatch", "%s %s-%s %s" % (key[0], key[1], key[2], key[3]),
                 "weeks sum to %s, month row is %s; clipped weeks should partition the month"
                 % (week_groups[key], month_amount))
    if len(currencies) > 1:
        flag(findings, "multi-currency-sum", ", ".join(sorted(currencies)),
             "rows span more than one currency; a single Total Pay adds them, and the total must be shown per currency")
    result = {}
    for cur, t in sorted(totals.items()):
        unfiltered = t["month"] + t["week"]
        factor = (unfiltered / t["month"]) if t["month"] else None
        result[cur] = {"month": t["month"], "week": t["week"], "unfiltered": unfiltered, "factor": factor}
    return result


def run(template, readme, summary=None):
    findings = []
    model, layout = load_template(template)
    measures = model_measures(model, findings)
    rows = analyse_measures(measures, findings)
    refs = {"columns": [], "measures": []}
    report_refs(layout, refs)
    check_report(refs, measures, findings)
    check_readme(Path(readme).read_text(encoding="utf-8"), findings)
    totals = None
    if summary is not None:
        totals = reconcile(load_summary(summary), findings)
    return findings, rows, totals


def main(argv=None):
    p = argparse.ArgumentParser(description="SP-44 period-filter check")
    p.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    p.add_argument("--readme", default=str(DEFAULT_README))
    p.add_argument("--summary", help="a summary export to reconcile (see sample/)")
    p.add_argument("--csv", help="write the per-measure table to this file")
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, rows, totals = run(args.template, args.readme, args.summary)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as fh:
            writer = csv.writer(fh)
            writer.writerow(["measure", "status", "money", "period_filter", "raw_fact_columns", "uses_measures"])
            for name, r in rows:
                writer.writerow([name, r["status"], r["money"], r["filter"], " ".join(r["raw"]),
                                 " ".join(r["deps"])])
    if args.json:
        out = {"measures": {n: r["status"] for n, r in rows}, "findings": findings}
        if totals is not None:
            out["totals"] = {c: {k: (str(v) if v is not None else None) for k, v in t.items()}
                             for c, t in totals.items()}
        print(json.dumps(out, indent=2))
    else:
        money_rows = [n for n, r in rows if r["money"]]
        print("measures: %d, reading money or volume: %d, filtered to month or inheriting it: %d"
              % (len(rows), len(money_rows), sum(1 for n, r in rows if r["money"] and r["ok"])))
        if totals is not None:
            for cur, t in totals.items():
                factor = ("%.2fx" % t["factor"]) if t["factor"] else "n/a"
                print("currency %s: month %s, week %s, unfiltered %s (%s)"
                      % (cur, t["month"], t["week"], t["unfiltered"], factor))
        for f in findings:
            print("%-26s %-34s %s" % (f["category"], f["where"], f["detail"]))
        print("findings: %d" % len(findings))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
