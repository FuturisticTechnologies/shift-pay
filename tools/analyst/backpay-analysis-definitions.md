# Back-pay analysis — what is a retroactive adjustment (SP-282)

| Term | Meaning |
| --- | --- |
| retroactive | `adjusted_on` is **after** `closed_on`. An adjustment dated on or before the day the run closed is part of that run, not a correction to it, and is left out. The count left out is printed so nothing disappears silently. |
| back pay | A positive amount: money owed to the worker. |
| clawback | A negative amount: money taken back. |
| workers | **Distinct** workers. One worker adjusted three times is one worker; the adjustments column shows the three. |
| month | The month of `adjusted_on` — when the correction was made, not the month it corrects. |
| days after close | Calendar days from `closed_on` to `adjusted_on`. `avg_days_after_close` is the mean to two places, half up. |

## Ranking

Causes are ranked by the money they moved, back pay plus clawbacks taken as positive. A cause that
mostly takes money back is as large a problem as one that pays it out; `net_amount` alone would let
the two cancel and hide both. A blank cause is `unspecified`.

## Is the volume falling?

`trend` compares the number of adjustments in the last half of the months with the first half. The
months run unbroken from the first to the last in the data, so a month with none counts as zero
rather than being skipped. An odd middle month is left out. `FALLING`, `RISING`, `FLAT`, or
`NOT_ENOUGH_MONTHS` for fewer than two months. It is given for each cause and for the total. The
counts are of adjustments, not of money, so one large correction does not read as a rise.

## What is not covered

The extract must say which run an adjustment corrects; the tool does not infer it. Adjustments made
in the same month as the run closed are included if they are after the close, which is by design.
