# Pay run exceptions — what is flagged and how it is judged (SP-276)

An exception is a worker whose pay in a run does not look like their schedule. The tool then checks
the approved records behind it and says whether the exception is genuine or a data error.

| Exception | When |
| --- | --- |
| `ZERO_PAID` | Scheduled hours are above zero and paid hours are zero. A scheduled worker with no pay run row at all counts as paid zero. |
| `ABOVE_EXPECTED` | Paid hours exceed scheduled hours by **more than** `--above-hours`. Exactly at the threshold is within it. A worker paid but not scheduled has scheduled hours of zero. |

| Verdict | When |
| --- | --- |
| `GENUINE` | Zero pay with approved leave for the run, or with an approved timesheet of zero hours. Pay above schedule that an approved timesheet covers in full. |
| `DATA_ERROR` | No approved timesheet at all; an approved timesheet whose hours were not paid; or pay above what the approved timesheet holds. `reason` says which. |

Only records with status `approved` are read from the timesheet and leave extracts. A timesheet that
is submitted, rejected or draft is treated as if it did not exist, because it cannot support pay.

## What is not covered

`GENUINE` means the approved records support the pay, not that the pay is right: a timesheet that
was approved with the wrong hours is outside what this check can see. Workers paid below schedule
but above zero are not reported.
