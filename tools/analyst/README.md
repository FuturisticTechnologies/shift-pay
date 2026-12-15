# Analyst tools

Read-only CSV tools for the analyst tickets SP-158 to SP-163 and SP-270 onwards. Each one reads CSV extracts and writes CSV; none calls the instance. The export generator (SP-124/125/130) and the ledger, roster and reminder sources are not in the repository, so each tool states the CSV it expects at the top of its source file.

Run the unit tests with `node --test "testing/unit/*.test.mjs"`. Sample inputs are in `samples/`.

## Unlogged days by manager (SP-159)

`unlogged-days.mjs` counts, for each manager, the employees who still have unlogged working days up to the cut-off, by week, and the change since the last reminder. A working day is Monday to Friday and not a holiday.

```
node tools/analyst/unlogged-days.mjs \
  --employees tools/analyst/samples/unlogged-days/employees.csv \
  --submissions tools/analyst/samples/unlogged-days/submissions.csv \
  --holidays tools/analyst/samples/unlogged-days/holidays.csv \
  --previous tools/analyst/samples/unlogged-days/previous.csv \
  --period-start 2026-01-05 --period-end 2026-01-16 --cut-off 2026-01-14 --out-dir out
```

Writes `managers.csv` and `weeks.csv`. Pass the last run's `managers.csv` as `--previous` to get the change since the last reminder. The output for this sample run is in `samples/unlogged-days/expected/`, and `unlogged-days-definitions.md` states what is counted and what is not.

## Export reconciliation (SP-158)

`export-reconcile.mjs` compares each pay period's consolidated export total with the ledger total, checks that split files add up to the consolidated file, and states the cause of any difference. Money is held in integer minor units.

```
node tools/analyst/export-reconcile.mjs \
  --export-files tools/analyst/samples/export-reconcile/export-files.csv \
  --ledger tools/analyst/samples/export-reconcile/ledger.csv --out-dir out
```

Writes `reconciliation.csv`. Statuses: `OK`, `DOUBLE_COUNT`, `DIFFERENCE`, `SPLIT_MISMATCH`, `MISSING_EXPORT`, `MISSING_LEDGER`. The ledger source is not yet defined; `ledger.csv` is the agreed input shape until it is.

## Export run audit log (SP-160)

`export-run-audit.mjs` lists every export run in time order with who ran it, when, the file name and the row count, and flags failed runs, a second successful run for the same period, a missing file name and zero rows.

```
node tools/analyst/export-run-audit.mjs \
  --runs tools/analyst/samples/export-run-audit/export-runs.csv --out-dir out
```

Writes `export-run-audit.csv`. Keep it with the source run log, which remains the record.

## Hours logged against rostered hours (SP-161)

`hours-vs-roster.mjs` compares logged hours with rostered hours per employee per week, flags weeks above or below the agreed threshold, and summarises by manager. The hours each shift type represents and the threshold are required inputs; there are no defaults.

```
node tools/analyst/hours-vs-roster.mjs \
  --roster tools/analyst/samples/hours-vs-roster/roster.csv \
  --submissions tools/analyst/samples/hours-vs-roster/submissions.csv \
  --shift-hours tools/analyst/samples/hours-vs-roster/shift-hours.csv \
  --threshold-hours 4 --out-dir out
```

Writes `hours-vs-roster.csv` and `hours-by-manager.csv`. A shift type with no hours stops the run.

## Export data dictionary (SP-162)

`export-data-dictionary.md` lists every payroll export field with its type, source and format, the default and configurable settings, and the fields whose meaning is still open.

## Currency and locale checks (SP-163)

`find-hardcoded-defaults.mjs` records every hard-coded currency or locale default in the code at a git ref. `check-export-format.mjs` checks an export file against its configured currency, locale and date format.

```
node tools/analyst/find-hardcoded-defaults.mjs --ref origin/main --out-dir out
node tools/analyst/check-export-format.mjs \
  --config tools/analyst/samples/export-format/config-inr.json \
  --file tools/analyst/samples/export-format/export-inr.csv
```

The records for `origin/main` and `development` are in `record/`. The checker exits 1 when it finds a violation.

## Rounding and unpaid break check (SP-270)

`rounding-break-check.mjs` runs each timesheet through its configured rounding and unpaid break rule and compares the paid hours with the exported hours, using a hand-calculated value where one is given. A difference is traced to the rule that was left out.

```
node tools/analyst/rounding-break-check.mjs \
  --rules tools/analyst/samples/rounding-break/rules.csv \
  --timesheets tools/analyst/samples/rounding-break/timesheets.csv \
  --exported tools/analyst/samples/rounding-break/exported.csv --out-dir out
```

Writes `rounding-break-check.csv` and `rounding-break-by-rule.csv`. Statuses: `OK`, `DIFFERENCE`, `HAND_CALC_DISAGREES`, `MISSING_EXPORT`, `EXPORT_WITHOUT_TIMESHEET`. `rounding-break-definitions.md` states the order the rules apply in.

## Missed clock events (SP-271)

`missed-punches.mjs` counts missed and corrected clock-in and clock-out events by site, shift and week, ranks the sites by rate, lists the recorded causes and says whether the overall rate is rising or falling.

```
node tools/analyst/missed-punches.mjs \
  --punches tools/analyst/samples/missed-punches/punches.csv --min-punches 6 --out-dir out
```

Writes `punch-weekly.csv`, `punch-site-ranking.csv`, `punch-causes.csv` and `punch-trend.csv`. `--min-punches` is required: a site below it is listed as `LOW_VOLUME` and not ranked. `missed-punches-definitions.md` states what is counted.

## Pay rate change audit (SP-272)

`rate-change-audit.mjs` compares each rate change with the approved rate card for the same grade and effective date, flags a rate that differs, a change applied late and a change never applied, and reports the pay impact of each.

```
node tools/analyst/rate-change-audit.mjs \
  --rate-cards tools/analyst/samples/rate-change-audit/rate-cards.csv \
  --changes tools/analyst/samples/rate-change-audit/rate-changes.csv --out-dir out
```

Writes `rate-audit.csv` and `rate-audit-by-grade.csv`. Flags: `RATE_DIFFERS`, `APPLIED_LATE`, `NOT_APPLIED`, `NO_CARD`. A negative impact is an underpayment. `rate-change-audit-definitions.md` states how each impact is worked out.

## Duplicate shift and timesheet entries (SP-273)

`duplicate-entries.mjs` finds shifts or timesheet entries recorded twice for the same worker, site and start, totals the hours and pay the duplicates add, and reports which source created each one.

```
node tools/analyst/duplicate-entries.mjs \
  --records tools/analyst/samples/duplicate-entries/records.csv --out-dir out
```

Writes `duplicate-entries.csv`, `duplicate-by-source.csv` and `duplicate-totals.csv`. Only the duplicates count towards the totals, not the original. `duplicate-entries-definitions.md` states what counts as a duplicate.

## Swap and cover requests (SP-274)

`swap-requests.mjs` counts the swap and cover requests raised, approved, rejected and pending by site and week, reports the time to decision, and shows how many approved requests changed the paid hours.

```
node tools/analyst/swap-requests.mjs \
  --requests tools/analyst/samples/swap-requests/requests.csv --out-dir out
```

Writes `swap-weekly.csv`, `swap-decision-time.csv` and `swap-paid-hours.csv`. Pending requests are counted but have no decision time. `swap-requests-definitions.md` states what is measured.

## Late and unpaid-leave deduction check (SP-275)

`deduction-check.mjs` recalculates late-arrival and unpaid-leave deductions from the raw attendance records and compares them with the deductions that were applied, naming the likeliest cause of each difference.

```
node tools/analyst/deduction-check.mjs \
  --attendance tools/analyst/samples/deduction-check/attendance.csv \
  --rates tools/analyst/samples/deduction-check/rates.csv \
  --applied tools/analyst/samples/deduction-check/applied.csv \
  --grace-minutes 5 --late-basis full --out-dir out
```

Writes `deduction-check.csv` and `deduction-summary.csv`. `--grace-minutes` and `--late-basis` (`full` or `excess`) are required. `deduction-check-definitions.md` states each rule.

## Pay run exceptions (SP-276)

`payrun-exceptions.mjs` lists, for each pay run, the workers paid zero hours or well above their scheduled hours, checks the approved timesheet and leave behind each, and judges every exception `GENUINE` or `DATA_ERROR`.

```
node tools/analyst/payrun-exceptions.mjs \
  --pay-runs tools/analyst/samples/payrun-exceptions/pay-runs.csv \
  --schedule tools/analyst/samples/payrun-exceptions/schedule.csv \
  --timesheets tools/analyst/samples/payrun-exceptions/timesheets.csv \
  --leave tools/analyst/samples/payrun-exceptions/leave.csv --above-hours 4 --out-dir out
```

Writes `payrun-exceptions.csv` and `payrun-exceptions-by-run.csv`. `--above-hours` is required; `--leave` is optional. `payrun-exceptions-definitions.md` states how each verdict is reached.

## Public holiday and weekend premium check (SP-277)

`premium-check.mjs` identifies the shifts worked on public holidays and weekends, works out the pay the premium multiplier should give, and reports the underpaid and overpaid shifts with the total value of each.

```
node tools/analyst/premium-check.mjs \
  --shifts tools/analyst/samples/premium-check/shifts.csv \
  --holidays tools/analyst/samples/premium-check/holidays.csv \
  --weekend-multiplier 1.5 --holiday-multiplier 2 --out-dir out
```

Writes `premium-check.csv` and `premium-summary.csv`. Both multipliers are required; `--tolerance` is optional. `premium-check-definitions.md` states how the expected pay is worked out.

## Payment file against bank confirmations (SP-278)

`payment-reconcile.mjs` matches every line of a payment file with the bank confirmation for the same pay date and reference, reports missing, failed and duplicated payments, and checks that the file total equals the confirmed total, breaking any difference into its causes.

```
node tools/analyst/payment-reconcile.mjs \
  --payment-file tools/analyst/samples/payment-reconcile/payment-file.csv \
  --bank tools/analyst/samples/payment-reconcile/bank-confirmations.csv --out-dir out
```

Writes `payment-lines.csv` and `payment-totals.csv`. `unexplained` in the totals should be `0.00`. `payment-reconcile-definitions.md` states how lines and totals are matched.

## Worker onboarding data quality (SP-279)

`onboarding-quality.mjs` checks new worker records for missing or invalid fields, reports the completeness rate by field and by month, and lists the fields that caused the most payment delays.

```
node tools/analyst/onboarding-quality.mjs \
  --workers tools/analyst/samples/onboarding-quality/workers.csv \
  --rules tools/analyst/samples/onboarding-quality/rules.json \
  --delays tools/analyst/samples/onboarding-quality/delays.csv --out-dir out
```

Writes `onboarding-completeness.csv`, `onboarding-errors.csv` and `onboarding-delay-causes.csv`. `--rules` is required; `--delays` is optional. The error list never contains the values themselves. `onboarding-quality-definitions.md` states what is checked.

## Labour cost against budget (SP-280)

`budget-variance.mjs` compares the actual labour cost from the pay runs with the budgeted cost for each site and month, splits the variance into hours, rate and overtime effects, and ranks the sites by the size of the variance.

```
node tools/analyst/budget-variance.mjs \
  --actuals tools/analyst/samples/budget-variance/actuals.csv \
  --budget tools/analyst/samples/budget-variance/budget.csv --out-dir out
```

Writes `variance-by-site-month.csv` and `variance-by-site.csv`. A positive variance is an overspend; the three effects add up to it exactly. `budget-variance-definitions.md` states how the effects are worked out.

## Absence and sickness patterns (SP-281)

`absence-patterns.mjs` analyses absence and sickness by site, day of week and month, flags sites and workers with repeated Monday or Friday sickness, and totals the cost of paid sickness.

```
node tools/analyst/absence-patterns.mjs \
  --absences tools/analyst/samples/absence-patterns/absences.csv \
  --flag-share-pct 55 --min-days 3 --out-dir out
```

Writes `absence-by-weekday.csv`, `absence-by-month.csv` and `absence-flags.csv`. `--flag-share-pct` and `--min-days` are required. A flag is a pattern, not a finding about a person. `absence-patterns-definitions.md` states what is counted.

## Retroactive pay adjustments (SP-282)

`backpay-analysis.mjs` lists the back-pay and retroactive adjustments made after a pay run closed, groups them by cause, reports how many workers and how much money each cause affected, and shows whether the volume is falling.

```
node tools/analyst/backpay-analysis.mjs \
  --adjustments tools/analyst/samples/backpay-analysis/adjustments.csv --out-dir out
```

Writes `backpay-by-cause.csv`, `backpay-by-month.csv` and `backpay-cause-by-month.csv`. Adjustments made on or before the day the run closed are left out and counted. `backpay-analysis-definitions.md` states how causes are ranked and the trend is read.

## Scheduled against worked hours (SP-283)

`scheduled-vs-worked.mjs` compares scheduled hours with the hours actually worked and paid for each worker and site, reports the average and largest weekly variance, and shows whether over-scheduling or under-scheduling is the main source of the gap.

```
node tools/analyst/scheduled-vs-worked.mjs \
  --weekly-hours tools/analyst/samples/scheduled-vs-worked/weekly-hours.csv --out-dir out
```

Writes `hours-gap-by-worker.csv`, `hours-gap-by-site.csv` and `hours-gap-source.csv`. For the threshold-based weekly flags by manager see `hours-vs-roster.mjs` (SP-161). `scheduled-vs-worked-definitions.md` states how the gap is read.

## Pay queries by cause (SP-284)

`pay-queries.mjs` categorises worker pay queries by cause, reports the volume and average resolution time for each, and identifies the top causes that a data or process fix could remove.

```
node tools/analyst/pay-queries.mjs \
  --queries tools/analyst/samples/pay-queries/pay-queries.csv --out-dir out
```

Writes `pay-queries-by-cause.csv` and `pay-queries-removable.csv`. `--top` is optional (default 3). Open tickets are counted but have no resolution time. `pay-queries-definitions.md` states what is removable.

## Data quality scorecard (SP-285)

`data-quality-scorecard.mjs` runs checks for nulls, duplicates, out-of-range values and broken links across the shift, timesheet and pay run tables, and publishes the pass rate for each check and the workers with the most failures.

```
node tools/analyst/data-quality-scorecard.mjs \
  --shifts tools/analyst/samples/data-quality-scorecard/shifts.csv \
  --timesheets tools/analyst/samples/data-quality-scorecard/timesheets.csv \
  --pay-runs tools/analyst/samples/data-quality-scorecard/pay-runs.csv \
  --target-pass-pct 90 --out-dir out
```

Writes `quality-scorecard.csv`, `quality-failures.csv` and `quality-worst-offenders.csv`. `--target-pass-pct` is required; `--offenders` is optional (default 3). `data-quality-scorecard-definitions.md` lists the checks and how they are scored.

## Overtime and premium hours by manager and week (SP-268)

`overtime-premium.mjs` totals the overtime and premium hours for each manager by week, flags the employees and manager-weeks whose extra hours are above the agreed threshold, and shows the trend over the last pay periods with its direction.

```
node tools/analyst/overtime-premium.mjs \
  --hours tools/analyst/samples/overtime-premium/hours.csv \
  --periods tools/analyst/samples/overtime-premium/periods.csv \
  --threshold 8 --out-dir out
```

Writes `overtime-manager-weeks.csv`, `overtime-flagged-employees.csv`, `overtime-period-trend.csv` and `overtime-direction.csv`. `--threshold` is required and is per employee per week; `--last-periods` is optional (default 6). The output for this sample run is in `samples/overtime-premium/expected/`, and `overtime-premium-definitions.md` states what is counted and what is not.

## Timesheet approval turnaround (SP-269)

`approval-turnaround.mjs` measures the time from timesheet submission to manager approval by manager and week, flags approvals that arrive after the export cut-off with the hours they affect, and writes a file per manager to share before each export date.

```
node tools/analyst/approval-turnaround.mjs \
  --timesheets tools/analyst/samples/approval-turnaround/timesheets.csv \
  --cut-offs tools/analyst/samples/approval-turnaround/cut-offs.csv \
  --as-of "2026-09-26 09:00" --out-dir out
```

Writes `approval-turnaround-weeks.csv`, `approval-timesheets.csv`, `approval-manager-exports.csv` and `share/manager-<id>.csv`. `--as-of` is optional: without it a timesheet still waiting is `PENDING`, never `PENDING_PAST_CUT_OFF`. `--export-id` limits the manager files to one export. Standings: `ON_TIME`, `LATE`, `PENDING`, `PENDING_PAST_CUT_OFF`, `REJECTED`. The tool writes the files and sends nothing. The output for this sample run is in `samples/approval-turnaround/expected/`, and `approval-turnaround-definitions.md` states what is counted and what is not.
