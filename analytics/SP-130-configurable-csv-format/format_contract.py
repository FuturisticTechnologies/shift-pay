#!/usr/bin/env python3
"""SP-130 data-analyst reference: the export file format contract (FR-X9, BRD section 9.4).

The ticket says labels and format are settled with each customer's payroll team and must change without
code. This module states that contract as data and checks it:

  * a format config names the encoding, delimiter, line ending, and the label and order of each column;
  * the eleven BRD 9.4 roles must each appear exactly once, and the default config uses the BRD labels;
  * render() writes a file from rows keyed by role; read_back() reads it again. Round trip must be exact.
  * an encoding error stops the run. Text is never replaced with '?' to make it fit (no silent loss).

This is the contract the export writer must meet. It is not the writer in the app: no writer exists in the
repo yet (see SP-131's commit message), and this file is what the writer's tests should be checked against.

    python analytics/SP-130-configurable-csv-format/format_contract.py --config sample/customer-config-example.json \\
        --rows sample/rows-sample.json --out out.csv
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parent

# The eleven BRD 9.4 minimum columns, by role. Order here is the BRD order.
ROLES = (
    "employee_name", "employee_id", "manager", "period", "shift_type", "days",
    "rate", "currency", "subtotal", "total", "approval_date",
)
BRD_LABELS = {
    "employee_name": "Employee name", "employee_id": "Employee ID", "manager": "Manager",
    "period": "Period", "shift_type": "Shift type", "days": "Days worked", "rate": "Rate",
    "currency": "Currency", "subtotal": "Shift subtotal", "total": "Total monthly pay",
    "approval_date": "Approval date",
}
ENCODINGS = ("utf-8", "cp1252")
DELIMITERS = (",", ";", "\t", "|")
LINE_ENDINGS = ("\n", "\r\n")


def validate_config(cfg):
    """Problems with a config, as a list of strings. Empty list means the config is usable."""
    problems = []
    if cfg.get("encoding") not in ENCODINGS:
        problems.append("encoding must be one of %s, got %r" % (", ".join(ENCODINGS), cfg.get("encoding")))
    if cfg.get("delimiter") not in DELIMITERS:
        problems.append("delimiter must be one of %s, got %r" % (
            ", ".join(repr(d) for d in DELIMITERS), cfg.get("delimiter")))
    if cfg.get("line_ending") not in LINE_ENDINGS:
        problems.append("line_ending must be \\n or \\r\\n")

    columns = cfg.get("columns") or []
    roles = [c.get("role") for c in columns]
    for role in ROLES:
        n = roles.count(role)
        if n != 1:
            problems.append("role %s must appear exactly once, found %d" % (role, n))
    for role in roles:
        if role not in ROLES:
            problems.append("unknown role %r" % (role,))

    labels = [str(c.get("label", "")) for c in columns]
    for label in labels:
        if not label.strip():
            problems.append("a column label is blank")
        if "\n" in label or "\r" in label:
            problems.append("label %r contains a line break" % (label,))
        if cfg.get("delimiter") and cfg.get("delimiter") in label:
            problems.append("label %r contains the delimiter %r" % (label, cfg.get("delimiter")))
    folded = [l.strip().lower() for l in labels]
    for label in set(folded):
        if label and folded.count(label) > 1:
            problems.append("two columns share the label %r (case-insensitive)" % (label,))
    return problems


def column_labels(cfg):
    """role -> label, in the config's column order (the order of cfg['columns'])."""
    return [(c["role"], c["label"]) for c in cfg["columns"]]


def render(rows, cfg):
    """Bytes of the export file. Raises ValueError on a bad config or row, UnicodeEncodeError on an
    unencodable character. Never substitutes."""
    problems = validate_config(cfg)
    if problems:
        raise ValueError("config: " + "; ".join(problems))
    order = [role for role, _ in column_labels(cfg)]
    for i, row in enumerate(rows):
        keys = set(row)
        if keys != set(ROLES):
            missing = sorted(set(ROLES) - keys)
            extra = sorted(keys - set(ROLES))
            raise ValueError("row %d: missing %s, unexpected %s" % (i, missing, extra))
        for role in ROLES:
            if not isinstance(row[role], str):
                raise ValueError("row %d: %s must be a string, got %s" % (i, role, type(row[role]).__name__))

    buf = io.StringIO(newline="")
    writer = csv.writer(buf, delimiter=cfg["delimiter"], lineterminator=cfg["line_ending"])
    writer.writerow([label for _, label in column_labels(cfg)])
    for row in rows:
        writer.writerow([row[role] for role in order])
    return buf.getvalue().encode(cfg["encoding"], errors="strict")


def read_back(data, cfg):
    """Rows keyed by role, read back from bytes written with cfg. Raises ValueError if the header does not
    match the config, so a file written with one config is never read as another."""
    text = data.decode(cfg["encoding"], errors="strict")
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=cfg["delimiter"])
    header = next(reader)
    expected = [label for _, label in column_labels(cfg)]
    if header != expected:
        raise ValueError("header %r does not match the config %r" % (header, expected))
    order = [role for role, _ in column_labels(cfg)]
    out = []
    for line in reader:
        if not line:
            continue
        out.append(dict(zip(order, line)))
    return out


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    p = argparse.ArgumentParser(description="SP-130 format contract: validate a config and render rows")
    p.add_argument("--config", required=True)
    p.add_argument("--rows", required=True)
    p.add_argument("--out", help="write the rendered file here (bytes as configured)")
    args = p.parse_args(argv)
    try:
        cfg = load_json(args.config)
        problems = validate_config(cfg)
        if problems:
            for msg in problems:
                print("config: " + msg)
            return 1
        data = render(load_json(args.rows), cfg)
    except UnicodeEncodeError as exc:
        # Must come before ValueError: UnicodeEncodeError is a subclass of it.
        print("encoding error, nothing written: %s" % exc, file=sys.stderr)
        return 1
    except (OSError, ValueError, KeyError) as exc:
        print("input error: %s" % exc, file=sys.stderr)
        return 2
    if args.out:
        Path(args.out).write_bytes(data)
        print("wrote %d bytes to %s" % (len(data), args.out))
    else:
        sys.stdout.write(data.decode(cfg["encoding"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
