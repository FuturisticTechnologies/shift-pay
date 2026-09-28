# Rate change audit — what is flagged (SP-272)

Impact is **paid minus what the approved card says should have been paid**. A negative impact is an
underpayment; a positive one is an overpayment.

| Flag | Meaning | Impact |
| --- | --- | --- |
| `RATE_DIFFERS` | The new rate is not the card rate for the grade on the effective date. | (new rate − card rate) × hours paid at the new rate |
| `APPLIED_LATE` | The new rate was first paid after the effective date. | (old rate − card rate) × hours paid at the old rate in the gap |
| `NOT_APPLIED` | The new rate was never paid. | As `APPLIED_LATE`; `days_late` is blank because the end of the delay is not known |
| `NO_CARD` | No card entry for the grade on or before the effective date. | None worked out; the change cannot be audited |

A change can carry more than one flag; `total_impact` adds the two impacts.

## Rules

- The card in force on a date is the **latest** entry for the grade on or before it.
- Money is held in minor units and hours in hundredths. A product is rounded half away from zero to the minor unit.
- `days_late` counts calendar days from the effective date to `applied_from`.

## What is not covered

`hours_late` and `hours_at_new_rate` are inputs because the hours behind each rate are not held in
this repository. Rate changes that were later back-paid are shown as late here; whether the back
pay arrived is a question for SP-282.
