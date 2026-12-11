#!/usr/bin/env python3
"""SP-143 data-analyst reference: the rules a historical-month import must follow (BRD 5.2, NFR-7).

The ticket's data comment of 1 December sets the rules. This module states them as code so they can be
tested, and it does not import anything into the app. The rules:

  * months are replayed oldest first; a month earlier than one already loaded is refused;
  * re-loading a month replaces that month's rows, it never adds to them (safe to re-run);
  * every imported row is tagged source = 'historical_import' with the import date;
  * a row is priced at the rate in force on its shift date, not one rate for the whole month;
  * once a month is loaded its amounts are stored, so a later rate change cannot restate it;
  * the load is refused on a bad row: unknown employee, date outside the month, duplicate shift, no rate;
  * reconciliation compares hours and pay by month, by employee and by cost centre, against a tolerance.

Money is Decimal, never float. No currency is assumed (PC-2): every amount carries the rate's currency.

    python analytics/SP-143-historical-import/historical_contract.py   (self-check on the sample)
"""
from __future__ import annotations

import copy
import datetime as dt
import json
import re
import sys
from decimal import Decimal
from pathlib import Path

PACK = Path(__file__).resolve().parent
SAMPLE = PACK / "sample" / "import-sample.json"
SOURCE = "historical_import"
MONTH_RX = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class OutOfOrder(ValueError):
    """Raised when a month is loaded before a later month that is already loaded."""


def rate_for(shift_type, on_date, history):
    """The rate in force for a shift type on a date: the latest effective_from on or before it.

    effective_from is inclusive. Returns (rate, currency) or None if no rate is in force yet."""
    best = None
    for h in history:
        if h["shift_type"] != shift_type or on_date.isoformat() < h["effective_from"]:
            continue
        if best is None or h["effective_from"] > best["effective_from"]:
            best = h
    return (Decimal(best["rate"]), best["currency"]) if best else None


def validate_rows(rows, month, master, history):
    """Issues with a month's rows, as (category, detail). Empty list means the rows may be loaded."""
    issues = []
    if not MONTH_RX.match(month):
        return [("month-format", "month must be YYYY-MM")]
    seen = set()
    for i, r in enumerate(rows):
        where = "row %d" % i
        if r["employee_id"] not in master:
            issues.append(("unknown-employee", "%s: %s is not in the master data" % (where, r["employee_id"])))
        try:
            d = dt.date.fromisoformat(r["date"])
        except (ValueError, KeyError):
            issues.append(("bad-date", "%s: date %r is not YYYY-MM-DD" % (where, r.get("date"))))
            continue
        if d.strftime("%Y-%m") != month:
            issues.append(("date-outside-month", "%s: %s is not in %s" % (where, r["date"], month)))
        key = (r["employee_id"], r["date"], r["shift_type"])
        if key in seen:
            issues.append(("duplicate-shift", "%s: %s / %s / %s appears twice" % (where, *key)))
        seen.add(key)
        if rate_for(r["shift_type"], d, history) is None:
            issues.append(("no-rate", "%s: no rate for %s on %s" % (where, r["shift_type"], r["date"])))
    return issues


def price_rows(rows, history, import_date):
    """Copies of the rows, each with its rate, currency and amount from its shift date, tagged as imported."""
    out = []
    for r in rows:
        d = dt.date.fromisoformat(r["date"])
        rate, currency = rate_for(r["shift_type"], d, history)
        hours = Decimal(str(r.get("hours", "0")))
        priced = copy.deepcopy(r)
        priced.update({
            "rate": str(rate), "currency": currency, "amount": str(rate),
            "hours": str(hours), "source": SOURCE, "import_date": import_date,
        })
        out.append(priced)
    return out


def totals(priced, key):
    """{key_value: {'hours', 'pay', 'headcount'}} over priced rows, grouped by a row field or a master lookup."""
    out = {}
    for r in priced:
        k = r[key]
        t = out.setdefault(k, {"hours": Decimal(0), "pay": Decimal(0), "employees": set()})
        t["hours"] += Decimal(str(r["hours"]))
        t["pay"] += Decimal(str(r["amount"]))
        t["employees"].add(r["employee_id"])
    return {k: {"hours": v["hours"], "pay": v["pay"], "headcount": len(v["employees"])} for k, v in out.items()}


def reconcile(priced, master, source, pay_tolerance=Decimal("0.5")):
    """Compare what the import would load with the customer's totals, at three levels.

    source: {'by_employee': [{employee_id, hours, pay}], }. Returns a list of differences beyond tolerance.
    Hours must match exactly. Pay may differ by up to pay_tolerance. Month totals alone can hide errors
    that cancel out, so employee and cost-centre levels are always checked too."""
    diffs = []
    ours = totals(priced, "employee_id")
    theirs = {s["employee_id"]: s for s in source["by_employee"]}
    for emp in sorted(set(ours) | set(theirs)):
        o = ours.get(emp, {"hours": Decimal(0), "pay": Decimal(0)})
        s = theirs.get(emp, {"hours": "0", "pay": "0"})
        if o["hours"] != Decimal(str(s["hours"])):
            diffs.append(("employee-hours", emp, "ours %s, source %s" % (o["hours"], s["hours"])))
        if abs(o["pay"] - Decimal(str(s["pay"]))) > pay_tolerance:
            diffs.append(("employee-pay", emp, "ours %s, source %s" % (o["pay"], s["pay"])))

    month_ours = sum((o["pay"] for o in ours.values()), Decimal(0))
    month_src = sum((Decimal(str(s["pay"])) for s in source["by_employee"]), Decimal(0))
    if abs(month_ours - month_src) > pay_tolerance:
        diffs.append(("month-pay", "month", "ours %s, source %s" % (month_ours, month_src)))

    cc_src = {}
    for s in source["by_employee"]:
        cc = master[s["employee_id"]]["cost_centre"]
        cc_src[cc] = cc_src.get(cc, Decimal(0)) + Decimal(str(s["pay"]))
    cc_ours = {}
    for emp, o in ours.items():
        cc = master[emp]["cost_centre"]
        cc_ours[cc] = cc_ours.get(cc, Decimal(0)) + o["pay"]
    for cc in sorted(set(cc_ours) | set(cc_src)):
        if abs(cc_ours.get(cc, Decimal(0)) - cc_src.get(cc, Decimal(0))) > pay_tolerance:
            diffs.append(("cost-centre-pay", cc, "ours %s, source %s" % (
                cc_ours.get(cc, Decimal(0)), cc_src.get(cc, Decimal(0)))))

    if len(ours) != len(source["by_employee"]):
        diffs.append(("month-headcount", "month", "ours %d, source %d" % (len(ours), len(source["by_employee"]))))
    hc_src, hc_ours = {}, {}
    for s in source["by_employee"]:
        cc = master[s["employee_id"]]["cost_centre"]
        hc_src[cc] = hc_src.get(cc, 0) + 1
    for emp in ours:
        cc = master[emp]["cost_centre"]
        hc_ours[cc] = hc_ours.get(cc, 0) + 1
    for cc in sorted(set(hc_ours) | set(hc_src)):
        if hc_ours.get(cc, 0) != hc_src.get(cc, 0):
            diffs.append(("cost-centre-headcount", cc, "ours %d, source %d" % (
                hc_ours.get(cc, 0), hc_src.get(cc, 0))))
    return diffs


class HistoricalStore:
    """Months loaded so far. Stores copies, so later edits to the rate history cannot restate a loaded month."""

    def __init__(self):
        self.months = {}
        self.latest = None

    def load(self, month, priced):
        if not MONTH_RX.match(month):
            raise ValueError("month must be YYYY-MM")
        if self.latest is not None and month < self.latest and month not in self.months:
            raise OutOfOrder("%s is earlier than %s, already loaded; replay oldest first" % (month, self.latest))
        self.months[month] = copy.deepcopy(priced)
        if self.latest is None or month > self.latest:
            self.latest = month
        return len(priced)

    def pay(self, month):
        return sum((Decimal(str(r["amount"])) for r in self.months.get(month, [])), Decimal(0))

    def year_to_date(self, month):
        """Pay for each loaded month of the same year, up to and including `month`."""
        year = month[:4]
        return sum((self.pay(m) for m in self.months if m[:4] == year and m <= month), Decimal(0))


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    sample = json.loads(SAMPLE.read_text(encoding="utf-8"))
    master, history = sample["master"], sample["rate_history"]
    store, problems = HistoricalStore(), 0
    for month in sorted(sample["months"]):
        rows = sample["months"][month]["rows"]
        issues = validate_rows(rows, month, master, history)
        problems += len(issues)
        for cat, detail in issues:
            print("%s %s: %s" % (month, cat, detail))
        if issues:
            continue
        priced = price_rows(rows, history, sample["import_date"])
        store.load(month, priced)
        diffs = reconcile(priced, master, sample["months"][month]["source"])
        print("%s loaded %d rows; pay %s; reconciliation differences: %d" % (
            month, len(priced), store.pay(month), len(diffs)))
        for d in diffs:
            print("   %s %s: %s" % d)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
