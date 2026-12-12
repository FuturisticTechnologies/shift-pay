# Data quality scorecard — the checks and how they are scored (SP-285)

| Check | Table | Fails a row when |
| --- | --- | --- |
| S1 | shifts | `shift_id`, `worker_id`, `site`, `start_date` or `hours` is blank |
| S2 | shifts | `shift_id` is shared with another row (every row sharing it fails) |
| S3 | shifts | `start_date` is not a real calendar date |
| S4 | shifts | `hours` is not above 0 and at most 24 |
| T1 | timesheets | `timesheet_id`, `shift_id`, `worker_id`, `hours_worked` or `status` is blank |
| T2 | timesheets | `timesheet_id` is shared with another row |
| T3 | timesheets | `hours_worked` is not from 0 to 24 (zero is allowed: a shift can be worked for no hours) |
| T4 | timesheets | `shift_id` is not in the shift table |
| T5 | timesheets | `worker_id` differs from the worker on its shift |
| P1 | pay-runs | `pay_line_id`, `timesheet_id`, `worker_id`, `paid_hours` or `amount` is blank |
| P2 | pay-runs | `pay_line_id` is shared with another row |
| P3 | pay-runs | `paid_hours` is not from 0 to 24 |
| P4 | pay-runs | `timesheet_id` is not in the timesheet table |
| P5 | pay-runs | `amount` is negative |

## Scoring

Each check tests every row of its table; a row passes or fails. **Pass rate** is passed rows over
rows checked, two places, half up. A check on a value that is blank does not test it: the blank is
already the failure of the required-fields check (S1, T1, P1), and counting it again would charge one
fault to several checks. Such a row is **not counted as checked** by the other checks, so those
checks measure the values that exist. A check that could test nothing is `NOT_RUN`, not 100%.

Status is `PASS` at or above `--target-pass-pct`, otherwise `FAIL`. The target has no default.

## Outputs

`quality-scorecard.csv` has one row per check. `quality-failures.csv` has every failing row with its
key (or `row N` when the key is blank) and the reason. `quality-worst-offenders.csv` lists, for each
check that failed, the workers with the most failing rows, largest first, up to `--offenders`
(default 3); a blank worker is shown as `(blank)`.

## What is not covered

Whether a value is *right* rather than *plausible* is outside any of these checks. The hours limits
are per shift and per timesheet line; a pay run line that holds a whole week would need a different
limit. Checks do not span more than the two links shown.
