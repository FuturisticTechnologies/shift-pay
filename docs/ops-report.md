# Monthly operations report

The report goes to stakeholders after each export day. It covers:

- the export result, duration and exception count;
- approved, excluded and submitted timesheet counts;
- alerts and incidents raised;
- uptime for the month, or "no runs" when nothing was measured;
- releases, with each one's rehearsal status;
- pipeline runs and failures.

## Pay is never in the report

`guard.mjs` refuses any input key that names a pay amount, such as `amount`, `salary`, `rate` or
`currency`. The report is built only after that check passes.

## Facts file

`month-facts.json` is assembled from the export run log, the timesheet counts, the alert and
incident records, the uptime runs, the release records and the pipeline runs. Assembling it on the
instance is not built yet, so the scheduled run has no facts until it is.
