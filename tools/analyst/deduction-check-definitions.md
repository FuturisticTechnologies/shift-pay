# Deduction check — how each deduction is recalculated (SP-275)

The grace period and the late basis are chosen by whoever runs the check. Neither has a default,
because getting either wrong turns every late arrival into a false difference.

| Term | Meaning |
| --- | --- |
| late minutes | `actual_start` minus `scheduled_start`, when positive. Early arrival is zero. |
| grace | Lateness up to **and including** the grace is not deducted. |
| `full` basis | Once the grace is exceeded, every minute late is deducted. |
| `excess` basis | Once the grace is exceeded, only the minutes beyond it are deducted. |
| late deduction | Hourly rate × deductible minutes ÷ 60, rounded half up to the minor unit. |
| unpaid leave deduction | Hourly rate × daily hours for the worker. |
| difference | Applied minus expected. Positive means too much was deducted. |

Applied rows for the same worker, date and type are **added together**, so a deduction taken twice
appears as one amount twice the expected value rather than as two matching rows.

## Statuses and causes

| Status | When |
| --- | --- |
| `OK` | Applied equals expected. |
| `MISSING_DEDUCTION` | A deduction was expected and none was applied. |
| `UNEXPECTED_DEDUCTION` | A deduction was applied where none was expected. |
| `AMOUNT_DIFFERS` | Both exist and differ. |

`cause` is one of: `deducted twice`, `grace period not applied`, `late basis "…" used`,
`late within the grace period`, `no attendance record for that day`,
`no unpaid leave recorded for that day`, or `not explained by the configured rules`.
It is a hypothesis from the arithmetic, not proof of what the payroll run did.

## What is not covered

Part-day unpaid leave, lateness after a break, and deductions in a currency other than the one the
rates are held in are not modelled.
