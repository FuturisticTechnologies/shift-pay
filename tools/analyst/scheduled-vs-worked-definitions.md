# Scheduled against worked hours — what the gap means (SP-283)

| Term | Meaning |
| --- | --- |
| variance | Hours worked minus hours scheduled, for one worker, site and week. |
| under-scheduled | The variance is positive: the worker worked more than the schedule gave them. |
| over-scheduled | The variance is negative: the schedule gave more hours than were worked. |
| average variance | The mean weekly variance, two places, half away from zero. Over- and under-runs cancel in it, so read it with the largest variance. |
| largest variance | The week with the greatest variance **in size**, either way. The earlier week wins a tie. The sign is kept so the direction is visible. |
| paid − worked | Paid hours minus worked hours over the weeks. Negative means hours were worked and not paid; positive means pay beyond the hours worked. |

## Main source

For each site and for `ALL`, `hours-gap-source.csv` totals the hours worked beyond schedule
(`under_scheduled_hours`) and the hours scheduled beyond what was worked (`over_scheduled_hours`).
The larger one is the main source: `UNDER_SCHEDULING`, `OVER_SCHEDULING`, or `BALANCED` when equal.
The totals are kept apart because netting them hides a site that is over-scheduled in some weeks and
under-scheduled in others; the two columns show both.

## What is not covered

The reason a worker worked a different number of hours (cover, sickness, a swap) is not in the
extract. A worker at two sites is two rows. Weeks are not required to be Mondays, but the same
worker, site and week must not appear twice.

SP-161's `hours-vs-roster.mjs` answers a different question: which employee-weeks are beyond an
agreed threshold, by manager. This report has no threshold; it describes the gap.
