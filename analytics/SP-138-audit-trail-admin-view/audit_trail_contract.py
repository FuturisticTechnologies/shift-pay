#!/usr/bin/env python3
"""SP-138 data-analyst reference: the read-only audit trail, as a contract (AC-8, OBJ-4).

The administrator view shows approvals, rejections, day corrections and exports from one place. Each source
has its own shape. This module gives them one event shape, checks each event, and merges them in time order.
It is read-only by construction: it copies its inputs and returns new lists, and never writes.

Event shape (one dict):
    kind     'approval' | 'rejection' | 'correction' | 'export'
    when     'YYYY-MM-DD HH:MM:SS'          when it happened
    who      the actor (approver, changer, or the export's run owner)
    id       the source row's id, so a reader can find the original
    user     the employee (approvals, rejections, corrections); absent for exports
    month    'YYYY-MM' the period concerned (approvals, rejections, exports; corrections derive it from date)
    ...      kind-specific fields, listed in REQUIRED

Rules come from the code and the BRD: a correction needs a reason (the manager widget refuses one without);
a rejection needs the manager's comment (NF-3); an export names its outcome from the notifier's list.

    python analytics/SP-138-audit-trail-admin-view/audit_trail_contract.py   (self-check on the sample)
"""
from __future__ import annotations

import copy
import datetime as dt
import json
import re
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parent
SAMPLE = PACK / "sample" / "events-sample.json"

KINDS = ("approval", "rejection", "correction", "export")
EXPORT_OUTCOMES = ("completed", "completed_with_exclusions", "no_approved_timesheets", "no_target_record", "failed")
WHEN_RX = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")
MONTH_RX = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")

REQUIRED = {
    "approval": ("user", "month", "approver"),
    "rejection": ("user", "month", "approver", "comment"),
    # previous_shift and new_shift may be blank: a day can be cleared, or logged from empty. Only the reason
    # is mandatory (the manager widget refuses a correction without one).
    "correction": ("user", "date", "reason"),
    "export": ("month", "outcome"),
}


def problems(event):
    """Problems with one event. Empty list means it is well formed."""
    out = []
    kind = event.get("kind")
    if kind not in KINDS:
        return ["unknown kind %r" % (kind,)]
    if not event.get("id"):
        out.append("no source id")
    if not WHEN_RX.match(str(event.get("when", ""))):
        out.append("when must be 'YYYY-MM-DD HH:MM:SS'")
    if not str(event.get("who", "")).strip():
        out.append("no actor (who)")
    for field in REQUIRED[kind]:
        if not str(event.get(field, "")).strip():
            out.append("%s needs %s" % (kind, field))
    if kind == "export" and event.get("outcome") and event["outcome"] not in EXPORT_OUTCOMES:
        out.append("outcome %r is not one of the notifier's outcomes" % (event["outcome"],))
    if "month" in event and event.get("month") and not MONTH_RX.match(str(event["month"])):
        out.append("month must be YYYY-MM")
    if kind == "correction":
        try:
            dt.date.fromisoformat(str(event.get("date", "")))
        except ValueError:
            out.append("correction date must be YYYY-MM-DD")
    return out


def merge(sources):
    """Merge {source_name: [events]} into one time-ordered list. Returns (events, rejected).

    Inputs are not changed. Rejected events come back with their problems, so a bad row never goes missing
    silently. Ties on time sort by kind, then id, so the order is the same on every run."""
    events, rejected = [], []
    for name, rows in sources.items():
        for row in rows:
            e = copy.deepcopy(row)
            e.setdefault("source", name)
            found = problems(e)
            if found:
                rejected.append({"event": e, "problems": found})
            else:
                events.append(e)
    events.sort(key=lambda e: (e["when"], e["kind"], str(e["id"])))
    return events, rejected


def filter_events(events, user=None, month=None, kind=None):
    """The view's filters. An export has no user, so a user filter leaves exports out, by design."""
    out = []
    for e in events:
        if kind and e["kind"] != kind:
            continue
        if month:
            m = e.get("month") or (e.get("date", "")[:7] if e["kind"] == "correction" else "")
            if m != month:
                continue
        if user is not None and e.get("user") != user:
            continue
        out.append(copy.deepcopy(e))
    return out


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    sample = json.loads(SAMPLE.read_text(encoding="utf-8"))
    events, rejected = merge(sample)
    print("events: %d; rejected: %d" % (len(events), len(rejected)))
    for r in rejected:
        print("  rejected %s: %s" % (r["event"].get("id"), "; ".join(r["problems"])))
    return 1 if rejected else 0


if __name__ == "__main__":
    sys.exit(main())
