"""SP-38 analyst check: the semantic catalogue columns exist, have the right types and
choices, and carry no u_-prefixed copies. Pre-existing u_ fields are unchanged.

Two exports from the instance are read:

  - sys_dictionary, for the element names and internal types of each table
  - sys_choice, for the choice values of the choice columns

The checks follow the SP-38 ticket and the README's Shift Type table:

  1. The five columns exist on the shift-type table, unprefixed: oc_role,
     allow_weekday, allow_weekend_holiday, day_category, color_hex.
  2. Each has the right internal type: oc_role and day_category are choices,
     the two allow flags are booleans, color_hex is a string.
  3. oc_role's choices are exactly none, grants_co, consumes_co; day_category's
     are exactly regular, off, holiday.
  4. No u_-prefixed copy of any of the five exists (u_oc_role, u_day_category, ...).
     The rules would not read one, so the banner would fire for a missing category.
  5. Pre-existing u_ fields the code depends on are still on the submission table
     (u_user, u_date, u_shift_type, u_comment).

Usage:

    python analytics/SP-38-semantic-catalogue/schema_check.py sys_dictionary.csv --choices sys_choice.csv

sys_dictionary columns: name (table), element, internal_type.
sys_choice columns: name (table), element, value, inactive.

Exit status is 0 when there are no findings and 1 otherwise. Standard library only.
"""
import argparse
import csv
import sys

SHIFT_TABLE = "x_1995110_shift_0_shift_type"
SUBMISSION_TABLE = "x_1995110_shift_0_u_shift_submission"

REQUIRED = {
    "oc_role": "choice",
    "allow_weekday": "boolean",
    "allow_weekend_holiday": "boolean",
    "day_category": "choice",
    "color_hex": "string",
}

EXPECTED_CHOICES = {
    "oc_role": {"none", "grants_co", "consumes_co"},
    "day_category": {"regular", "off", "holiday"},
}

PRESERVED_ON_SUBMISSION = ("u_user", "u_date", "u_shift_type", "u_comment")

MISSING_COLUMN = "missing-column"
WRONG_TYPE = "wrong-type"
PREFIXED_COPY = "prefixed-copy"
CHOICE_MISMATCH = "choice-mismatch"
PRESERVED_MISSING = "preserved-missing"


def load(path):
    with open(path, newline="", encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def elements(dictionary_rows, table):
    """element -> internal_type for one table."""
    out = {}
    for r in dictionary_rows:
        if (r.get("name") or "").strip() == table:
            element = (r.get("element") or "").strip()
            if element:
                out[element] = (r.get("internal_type") or "").strip().lower()
    return out


def active_choices(choice_rows, table, element):
    """The active choice values for one element of one table."""
    values = set()
    for r in choice_rows:
        if (r.get("name") or "").strip() != table or (r.get("element") or "").strip() != element:
            continue
        if (r.get("inactive") or "").strip().lower() in ("true", "1", "yes"):
            continue
        value = (r.get("value") or "").strip()
        if value:
            values.add(value)
    return values


def check_schema(dictionary_rows, choice_rows):
    findings = []
    shift = elements(dictionary_rows, SHIFT_TABLE)

    for name, wanted in REQUIRED.items():
        if name not in shift:
            findings.append({"code": MISSING_COLUMN, "detail": "%s is not on %s" % (name, SHIFT_TABLE)})
            continue
        if shift[name] != wanted:
            findings.append({"code": WRONG_TYPE,
                             "detail": "%s is %r, expected %r" % (name, shift[name], wanted)})

    for name in REQUIRED:
        copy = "u_" + name
        if copy in shift:
            findings.append({"code": PREFIXED_COPY,
                             "detail": "%s exists; the rules read %s, so this copy is ignored" % (copy, name)})

    for element, expected in EXPECTED_CHOICES.items():
        if element not in shift:
            continue    # already reported as missing
        found = active_choices(choice_rows, SHIFT_TABLE, element)
        if found != expected:
            findings.append({"code": CHOICE_MISMATCH,
                             "detail": "%s choices are %s, expected %s"
                                       % (element, sorted(found), sorted(expected))})

    submission = elements(dictionary_rows, SUBMISSION_TABLE)
    for name in PRESERVED_ON_SUBMISSION:
        if name not in submission:
            findings.append({"code": PRESERVED_MISSING,
                             "detail": "%s is not on %s; the code still depends on it" % (name, SUBMISSION_TABLE)})

    summary = {
        "shift_columns_found": sorted(n for n in REQUIRED if n in shift),
        "shift_columns_expected": len(REQUIRED),
    }
    return findings, summary


def format_report(findings, summary):
    lines = ["Semantic columns found on %s: %d of %d"
             % (SHIFT_TABLE, len(summary["shift_columns_found"]), summary["shift_columns_expected"])]
    if findings:
        lines.append("")
        lines.append("Findings:")
        for f in findings:
            lines.append("  %-18s %s" % (f["code"], f["detail"]))
    else:
        lines.append("No findings.")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check SP-38 semantic catalogue columns.")
    parser.add_argument("dictionary", help="CSV export of sys_dictionary for the two tables")
    parser.add_argument("--choices", required=True, help="CSV export of sys_choice for the choice columns")
    args = parser.parse_args(argv)

    findings, summary = check_schema(load(args.dictionary), load(args.choices))
    print(format_report(findings, summary))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
