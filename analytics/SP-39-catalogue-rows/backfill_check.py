#!/usr/bin/env python3
"""SP-39 data-analyst check: did the backfill put the right semantics on the right rows?

Reads the real One Time Scripts/backfill-shift-type-semantics.js (its header and MAP),
the README "Active shift types" table, and catalogue exports taken before and after a
run (and optionally after a second run). Standard library only.

    python backfill_check.py --before before.csv --after after.csv --rerun rerun.csv
    python backfill_check.py                      # script and README only

Exit code: 0 nothing flagged, 1 findings, 2 unreadable input.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCRIPT = ROOT / "One Time Scripts" / "backfill-shift-type-semantics.js"
DEFAULT_README = ROOT / "README.md"

ROLES = ("none", "grants_co", "consumes_co")
COLUMNS = ("sys_id", "name", "active", "oc_role", "allow_weekday",
           "allow_weekend_holiday", "day_category", "color_hex")
SEMANTIC = ("oc_role", "allow_weekday", "allow_weekend_holiday", "day_category")
BOOLEAN_FIELDS = ("allow_weekday", "allow_weekend_holiday")

# One MAP entry in the script: 'name': { oc_role, weekday, weekend, category, color }
MAP_ENTRY = re.compile(
    r"'([^']+)':\s*\{\s*oc_role:\s*'(\w+)',\s*weekday:\s*(true|false),\s*"
    r"weekend:\s*(true|false),\s*category:\s*'(\w+)',\s*color:\s*'(#[0-9A-Fa-f]{6})'")
MAP_ROLE_KEY = re.compile(r"oc_role:\s*'")  # counts MAP entries; gr.setValue('oc_role', ...) does not match
RUN_TYPE = re.compile(r"Run from ServiceNow Scripts - (Background|Fix Script)")
DRY_RUN = re.compile(r"dryRun:\s*(true|false)")
# README rows after ** and ⚠ are stripped: | name | role | weekday | weekend | category |
README_ROW = re.compile(r"^\|\s*(.+?)\s*\|\s*(\w+)\s*\|\s*(yes|no)\s*\|\s*(yes|no)\s*\|\s*(\w+)\s*\|$")


def flag(findings, category, sys_id, name, detail):
    findings.append({"category": category, "sys_id": sys_id, "name": name, "detail": detail})


def norm_text(value):
    return (value or "").strip()


def norm_bool(value):
    v = norm_text(value).lower()
    if v in ("true", "1", "yes"):
        return True
    if v in ("false", "0", "no"):
        return False
    return None  # blank or unreadable: reported as a mismatch, never guessed


def parse_map(text):
    entries = {}
    for m in MAP_ENTRY.finditer(text):
        name, role, weekday, weekend, category, color = m.groups()
        entries[name] = {
            "oc_role": role,
            "allow_weekday": weekday == "true",
            "allow_weekend_holiday": weekend == "true",
            "day_category": category,
            "color_hex": color,
        }
    return entries


def check_script(text, findings):
    """Header run type, dry-run default, and that every MAP entry parsed."""
    run_type = RUN_TYPE.search(text)
    if not run_type or run_type.group(1) != "Fix Script":
        found = run_type.group(1) if run_type else "no run type"
        flag(findings, "run-type", "", "",
             "header says '%s'; SP-39 requires a Fix Script run" % found)
    dry = DRY_RUN.search(text)
    if not dry or dry.group(1) != "true":
        flag(findings, "dry-run-default", "", "", "CONFIG.dryRun must default to true")
    entries = parse_map(text)
    if len(entries) != len(MAP_ROLE_KEY.findall(text)):
        flag(findings, "map-unparsed", "", "",
             "%d MAP entries in the source, %d parsed" % (len(MAP_ROLE_KEY.findall(text)), len(entries)))
    return entries


def readme_table(text):
    table = {}
    for raw in text.splitlines():
        line = raw.replace("**", "").replace("⚠", "").strip()
        m = README_ROW.match(line)
        if m and m.group(2) in ROLES:
            name, role, weekday, weekend, category = m.groups()
            table[name] = {
                "oc_role": role,
                "allow_weekday": weekday == "yes",
                "allow_weekend_holiday": weekend == "yes",
                "day_category": category,
            }
    return table


def check_readme(text, entries, findings):
    table = readme_table(text)
    if set(table) != set(entries):
        flag(findings, "readme-set-mismatch", "", "",
             "script names %s; README names %s" % (sorted(entries), sorted(table)))
    for name in sorted(set(table) & set(entries)):
        for field in SEMANTIC:
            if table[name][field] != entries[name][field]:
                flag(findings, "readme-mismatch", "", name,
                     "%s: README %r, script %r" % (field, table[name][field], entries[name][field]))


def load_rows(path):
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        fields = reader.fieldnames or []
        missing = [c for c in ("sys_id", "name") if c not in fields]
        if missing:
            raise ValueError("%s lacks columns %s" % (path, missing))
        return list(reader)


def by_id(rows, label):
    out = {}
    for row in rows:
        sid = norm_text(row.get("sys_id"))
        if not sid:
            raise ValueError("%s: a row has no sys_id" % label)
        if sid in out:
            raise ValueError("%s: duplicate sys_id %s" % (label, sid))
        out[sid] = row
    return out


def check_mapped(sid, name, after, before, spec, findings):
    for field in SEMANTIC:
        got = after.get(field)
        if field in BOOLEAN_FIELDS:
            ok = norm_bool(got) is spec[field]
        else:
            ok = norm_text(got) == spec[field]
        if not ok:
            flag(findings, "wrong-" + field, sid, name,
                 "expected %r, found %r" % (spec[field], norm_text(got)))
    before_colour = norm_text(before.get("color_hex"))
    after_colour = norm_text(after.get("color_hex"))
    if before_colour:
        if after_colour != before_colour:
            flag(findings, "colour-overwritten", sid, name,
                 "%s became %s; a set colour must be kept" % (before_colour, after_colour or "blank"))
    elif after_colour != spec["color_hex"]:
        flag(findings, "colour-not-seeded", sid, name,
             "blank colour should become %s, found %r" % (spec["color_hex"], after_colour))


def check_unmapped(sid, name, after, before, findings):
    for field in SEMANTIC + ("color_hex",):
        if norm_text(after.get(field)) != norm_text(before.get(field)):
            flag(findings, "unmapped-changed", sid, name,
                 "%s changed %r -> %r; unmapped rows must be left alone"
                 % (field, norm_text(before.get(field)), norm_text(after.get(field))))


def check_rows(before_rows, after_rows, entries, findings):
    before = by_id(before_rows, "before")
    after = by_id(after_rows, "after")
    for sid in sorted(set(before) - set(after)):
        flag(findings, "row-missing", sid, norm_text(before[sid].get("name")), "in before, not after")
    for sid in sorted(set(after) - set(before)):
        flag(findings, "row-added", sid, norm_text(after[sid].get("name")), "in after, not before")
    for sid in sorted(set(before) & set(after)):
        b, a = before[sid], after[sid]
        name = norm_text(b.get("name"))
        if norm_text(a.get("name")) != name:
            flag(findings, "renamed", sid, name, "name became %r" % norm_text(a.get("name")))
        if name in entries:
            check_mapped(sid, name, a, b, entries[name], findings)
        else:
            check_unmapped(sid, name, a, b, findings)


def check_rerun(after_rows, rerun_rows, findings):
    after = by_id(after_rows, "after")
    rerun = by_id(rerun_rows, "rerun")
    for sid in sorted(set(after) | set(rerun)):
        if sid not in after or sid not in rerun:
            flag(findings, "rerun-rowset", sid, "", "row present in only one of after and rerun")
            continue
        for field in COLUMNS:
            if norm_text(after[sid].get(field)) != norm_text(rerun[sid].get(field)):
                flag(findings, "rerun-changed", sid, norm_text(after[sid].get("name")),
                     "%s changed on re-run" % field)


def run(script, readme, before=None, after=None, rerun=None):
    findings = []
    script_text = Path(script).read_text(encoding="utf-8")
    entries = check_script(script_text, findings)
    check_readme(Path(readme).read_text(encoding="utf-8"), entries, findings)
    if (before is None) != (after is None):
        raise ValueError("--before and --after go together")
    after_rows = None
    if before is not None:
        after_rows = load_rows(after)
        check_rows(load_rows(before), after_rows, entries, findings)
    if rerun is not None:
        if after is None:
            raise ValueError("--rerun needs --after")
        check_rerun(after_rows, load_rows(rerun), findings)
    return findings, entries


def main(argv=None):
    p = argparse.ArgumentParser(description="SP-39 backfill check")
    p.add_argument("--script", default=str(DEFAULT_SCRIPT))
    p.add_argument("--readme", default=str(DEFAULT_README))
    p.add_argument("--before")
    p.add_argument("--after")
    p.add_argument("--rerun")
    p.add_argument("--json", action="store_true")
    args = p.parse_args(argv)
    try:
        findings, entries = run(args.script, args.readme, args.before, args.after, args.rerun)
    except (OSError, ValueError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps({"mapped": len(entries), "findings": findings}, indent=2))
    else:
        print("mapped names: %d" % len(entries))
        for f in findings:
            print("%-20s %-10s %-14s %s" % (f["category"], f["sys_id"], f["name"], f["detail"]))
        print("findings: %d" % len(findings))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
