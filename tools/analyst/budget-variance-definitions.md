# Labour cost variance — how it is split (SP-280)

Variance is **actual minus budget**. A positive variance is an overspend.

| Effect | Meaning |
| --- | --- |
| hours effect | (actual regular hours − budget regular hours) × the **budget** regular rate. What the extra or missing hours would have cost at the rate that was planned. |
| rate effect | The rest of the regular cost variance. About (actual rate − budget rate) × actual regular hours; the rounding of the two costings is left in it. |
| overtime effect | Actual overtime cost − budget overtime cost. Overtime hours and overtime rate are not separated: the effect is the whole change in overtime spend. |

The three always add up to the variance **exactly**, because the rate effect is what is left after
the hours and overtime effects. Costs are hours × rate to the minor unit, half away from zero;
regular and overtime are costed separately.

## Order of the volume and rate effects

The hours effect is priced at the budget rate and the rate effect at the actual hours. Pricing them
the other way round moves a small amount between the two (the cross term) but never changes the
total. The order used here is the usual one for budget reporting.

## One-sided rows

| Status | Treatment |
| --- | --- |
| `NO_BUDGET` | Actual cost with no budget row. Treated as zero budget hours at the actual rate, so the whole cost is the hours effect. `variance_pct` is blank. |
| `NO_ACTUAL` | Budget with no actual row. The whole budget is an underspend, all in the hours effect. |

## Ranking

`variance-by-site.csv` ranks the sites by the **size** of the variance over all their months, either
way. A site that spent far under budget is as much a finding as one that overspent; `direction`
says which. Equal sizes are ordered by site name.

## What is not covered

Budget and actuals must be in the same currency. A change in the mix of grades within a site shows
up in the rate effect; it is not split out.
