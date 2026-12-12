# Premium pay check — what the expected pay is (SP-277)

| Term | Meaning |
| --- | --- |
| premium day | `HOLIDAY` when the date is in the holiday calendar; otherwise `WEEKEND` for a Saturday or Sunday; otherwise `WEEKDAY`. The holiday is tested first. |
| multiplier | `--holiday-multiplier` for a holiday, `--weekend-multiplier` for a weekend, 1.00 for a weekday. Never below 1.00. |
| expected pay | Base rate × hours × multiplier, to the minor unit, half up. |
| difference | Amount paid minus expected pay. Negative is underpaid. |
| tolerance | `--tolerance`, default `0.00`. A difference no larger than this is treated as correct. |

A holiday that falls on a Saturday or Sunday takes the holiday multiplier **only**. The two
premiums are not added or multiplied together. If the agreement pays the higher of the two, set the
holiday multiplier to the higher figure; if it stacks them, this tool does not model that.

## Summary rows

One row each for `HOLIDAY`, `WEEKEND`, `WEEKDAY` and `ALL`. `underpaid_value` and `overpaid_value`
are positive amounts: the total the shifts were short by, and the total they were over by. A
weekday shift appears in the summary so a premium paid on an ordinary day shows up as overpaid.

## What is not covered

Premiums that depend on the hour of the day (night rates) and a base rate that changed part-way
through a shift are not modelled. The holiday calendar is an input, not read from the instance.
