"""SP-134 analyst check: recompute the month-on-month payroll variance from the
summary snapshot, and optionally compare it with a report export.

The report is read-only over u_shift_submission_summary. The analyst does not
trust the report: this script recomputes every variance from the raw summary
export, independently of ShiftPayVariance.js, using Decimal money. If a report
export is given, each row is compared with the recomputation.

Usage:

    python analytics/SP-134-variance-report/variance_check.py summary.csv
    python analytics/SP-134-variance-report/variance_check.py summary.csv --report report.csv
    python analytics/SP-134-variance-report/variance_check.py summary.csv --threshold 0.25 --baseline-months 3

Summary export columns (field names as in the table; the u_ prefix is kept
because these are pre-existing fields): u_user, u_period_type, u_year, u_month,
u_currency, u_amount. Extra columns are ignored.

Report export columns: userId, year, month, currency, current, baseline, status.

Exit status is 0 when the recomputation has no findings and the report (if given)
matches it; 1 otherwise. Standard library only.

The two money rules are enforced here as well, not only in the Script Include:
  - only u_period_type = 'month' rows are money; week rows are counted and skipped
  - amounts are never added or converted across currencies; no currency is assumed
"""
import argparse
import csv
import sys
from collections import Counter, defaultdict
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

DEFAULT_THRESHOLD = Decimal("0.25")
DEFAULT_BASELINE_MONTHS = 3
DEFAULT_MIN_BASELINE_MONTHS = 1

NON_MONTH_SKIPPED = "non-month-skipped"
NO_CURRENCY = "no-currency"
NEGATIVE_AMOUNT = "negative-amount"
BAD_AMOUNT = "bad-amount"
BAD_PERIOD = "bad-period"
REPORT_MISMATCH = "report-mismatch"
MISSING_IN_REPORT = "missing-in-report"
EXTRA_IN_REPORT = "extra-in-report"


def to_decimal(value):
    try:
        return Decimal((value or "").strip())
    except (InvalidOperation, AttributeError):
        return None


def money2(value):
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def pct4(value):
    return value.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def period_index(year, month):
    """Calendar months as one ordered number. month is 1-indexed, as stored."""
    return year * 12 + (month - 1)


def read_summary(rows):
    """Keep month money only. Returns (per-(user, currency, period) totals, findings, skipped)."""
    totals = defaultdict(Decimal)
    findings = []
    skipped = 0

    for line, row in enumerate(rows, start=1):
        if (row.get("u_period_type") or "").strip() != "month":
            skipped += 1
            continue

        user = (row.get("u_user") or "").strip()
        currency = (row.get("u_currency") or "").strip()
        try:
            year = int((row.get("u_year") or "").strip())
            month = int((row.get("u_month") or "").strip())
            if not 1 <= month <= 12:
                raise ValueError
        except ValueError:
            findings.append({"line": line, "code": BAD_PERIOD,
                             "detail": "u_year=%r u_month=%r" % (row.get("u_year"), row.get("u_month"))})
            continue

        amount = to_decimal(row.get("u_amount"))
        if amount is None:
            findings.append({"line": line, "code": BAD_AMOUNT, "detail": repr(row.get("u_amount"))})
            continue
        if amount < 0:
            findings.append({"line": line, "code": NEGATIVE_AMOUNT, "detail": str(amount)})
        if not currency:
            findings.append({"line": line, "code": NO_CURRENCY,
                             "detail": "%s %d-%02d amount kept apart under an empty currency" % (user, year, month)})

        totals[(user, currency, period_index(year, month))] += amount

    if skipped:
        findings.append({"line": 0, "code": NON_MONTH_SKIPPED,
                         "detail": "%d week row(s) ignored, as they are not money" % skipped})
    return totals, findings, skipped


def classify(current, baseline_values, threshold, min_months):
    """Return (baseline or None, variance or None, pct or None, status)."""
    count = len(baseline_values)
    if count < min_months:
        return None, None, None, "no-baseline"

    baseline = sum(baseline_values, Decimal(0)) / count
    variance = current - baseline
    if baseline == 0:
        return baseline, variance, None, ("within" if current == 0 else "increase")

    pct = variance / baseline
    if pct >= threshold:
        status = "increase"
    elif pct <= -threshold:
        status = "decrease"
    else:
        status = "within"
    return baseline, variance, pct, status


def recompute(totals, threshold, baseline_months, min_months):
    """Recompute every employee x currency x month. Returns a dict keyed by (user, currency, year, month)."""
    keys_by_series = defaultdict(set)
    for (user, currency, idx) in totals:
        keys_by_series[(user, currency)].add(idx)

    result = {}
    for (user, currency), idxs in keys_by_series.items():
        for idx in sorted(idxs):
            current = totals[(user, currency, idx)]
            prior = [totals[(user, currency, idx - back)]
                     for back in range(1, baseline_months + 1)
                     if (user, currency, idx - back) in totals]
            baseline, variance, pct, status = classify(current, prior, threshold, min_months)
            result[(user, currency, idx // 12, idx % 12 + 1)] = {
                "current": money2(current),
                "baselineMonths": len(prior),
                "baseline": None if baseline is None else money2(baseline),
                "variance": None if variance is None else money2(variance),
                "variancePct": None if pct is None else pct4(pct),
                "status": status,
            }
    return result


def read_report(rows):
    out = {}
    for row in rows:
        key = ((row.get("userId") or "").strip(), (row.get("currency") or "").strip(),
               int((row.get("year") or "0").strip() or 0), int((row.get("month") or "0").strip() or 0))
        out[key] = {
            "current": to_decimal(row.get("current")),
            "baseline": to_decimal(row.get("baseline")),
            "status": (row.get("status") or "").strip(),
        }
    return out


def compare(expected, report):
    findings = []
    for key in sorted(set(expected) | set(report)):
        user, currency, year, month = key
        label = "%s %s %d-%02d" % (user, currency or "(no currency)", year, month)
        if key not in report:
            findings.append({"line": 0, "code": MISSING_IN_REPORT, "detail": label})
            continue
        if key not in expected:
            findings.append({"line": 0, "code": EXTRA_IN_REPORT, "detail": label})
            continue

        exp, got = expected[key], report[key]
        problems = []
        if got["status"] != exp["status"]:
            problems.append("status %s, recomputed %s" % (got["status"], exp["status"]))
        if got["current"] is None or got["current"] != exp["current"]:
            problems.append("current %s, recomputed %s" % (got["current"], exp["current"]))
        if exp["baseline"] is not None and (got["baseline"] is None or got["baseline"] != exp["baseline"]):
            problems.append("baseline %s, recomputed %s" % (got["baseline"], exp["baseline"]))
        if problems:
            findings.append({"line": 0, "code": REPORT_MISMATCH, "detail": "%s: %s" % (label, "; ".join(problems))})
    return findings


def summarise(expected):
    statuses = Counter(v["status"] for v in expected.values())
    movers = sorted(
        ((v["variancePct"], k) for k, v in expected.items() if v["variancePct"] is not None),
        key=lambda item: abs(item[0]), reverse=True,
    )[:5]
    return {"rows": len(expected), "statuses": dict(statuses), "largest_moves": movers}


def format_report(findings, summary, report_checked):
    lines = ["Variance rows recomputed: %d" % summary["rows"]]
    for status in ("increase", "decrease", "within", "no-baseline"):
        lines.append("  %-12s %d" % (status, summary["statuses"].get(status, 0)))
    if report_checked:
        lines.append("Report compared: yes")

    if findings:
        lines.append("")
        lines.append("Findings:")
        for f in findings:
            where = "line %d" % f["line"] if f["line"] else "-"
            lines.append("  %-8s %-18s %s" % (where, f["code"], f["detail"]))

    if summary["largest_moves"]:
        lines.append("")
        lines.append("Largest moves (variance %):")
        for pct, (user, currency, year, month) in summary["largest_moves"]:
            lines.append("  %+8.2f%%  %s %s %d-%02d" % (float(pct) * 100, user, currency or "(no currency)", year, month))
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Recompute SP-134 payroll variance from the summary snapshot.")
    parser.add_argument("summary", help="CSV export of x_1995110_shift_0_shift_submission_summary")
    parser.add_argument("--report", help="optional CSV export of the variance report to compare")
    parser.add_argument("--threshold", default=str(DEFAULT_THRESHOLD), help="flag at or beyond this fraction")
    parser.add_argument("--baseline-months", type=int, default=DEFAULT_BASELINE_MONTHS)
    parser.add_argument("--min-baseline-months", type=int, default=DEFAULT_MIN_BASELINE_MONTHS)
    args = parser.parse_args(argv)

    with open(args.summary, newline="", encoding="utf-8-sig") as handle:
        totals, findings, _ = read_summary(list(csv.DictReader(handle)))

    expected = recompute(totals, Decimal(args.threshold), args.baseline_months, args.min_baseline_months)

    if args.report:
        with open(args.report, newline="", encoding="utf-8-sig") as handle:
            findings += compare(expected, read_report(list(csv.DictReader(handle))))

    # Non-month skipping is informational, not a defect.
    blocking = [f for f in findings if f["code"] != NON_MONTH_SKIPPED]
    print(format_report(findings, summarise(expected), bool(args.report)))
    return 1 if blocking else 0


if __name__ == "__main__":
    sys.exit(main())
