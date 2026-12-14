# Validation note — overtime and premium hours by manager and week (SP-268)

| | |
| --- | --- |
| Ticket | SP-268, overtime and premium hours analysis by manager and week |
| Tool | `tools/analyst/overtime-premium.mjs` |
| Tests | `testing/unit/overtime-premium.test.mjs` (25 cases, run with `node --test "testing/unit/*.test.mjs"`) |
| Sample run | `tools/analyst/samples/overtime-premium/`, output in `expected/` |
| Status | Built and tested on sample data. **Not yet run on a real extract.** |

## Question

For each manager and week, how many overtime and premium hours were worked; which employees and
weeks are above the agreed threshold; and are the hours rising or falling over the last pay periods.

## Scope

In: overtime and premium hours per manager per week, flagged employee-weeks and manager-weeks,
extra hours per manager per pay period for the last periods, and a direction for each manager and
for all managers together.
Out: pay value of the hours, and which shift types are premium (decided upstream of the extract).

## Method

1. Read the hours extract and the pay period calendar. Refuse anything the tool cannot place:
   an unknown hours type, negative hours, an impossible date, overlapping periods.
2. Sum overtime and premium hours in hundredths per manager, week and employee.
3. Flag an employee-week when extra hours are **above** the threshold; flag the manager-week
   when any of its employees is.
4. Place each overtime or premium row in the pay period its date falls in; total per manager per
   period; compare the last half of the periods with the first half for the direction.

## Findings on the sample run

The sample is invented, four pay periods and three managers. It shows the tool behaves as defined.
It says nothing about real overtime.

| Check | Result |
| --- | --- |
| Manager-weeks reported | 11, of which 2 flagged (M01 weeks of 7 Sep and 21 Sep) |
| Flagged employee-weeks | E101 at 9.50 h (1.50 over) and 9.00 h (1.00 over) against a threshold of 8 |
| Boundary | M02's E103 is exactly 8.00 h in the week of 21 Sep and is **not** flagged, as defined |
| Threshold per employee | M02's week of 21 Sep has 11.50 h across two employees and is not flagged: neither is above 8 |
| Direction | RISING for M01, M02, M03 and ALL |
| Hand check | M01 week of 7 Sep recalculated by hand from the input rows: overtime 4.5 + 3.0 = 7.5, premium 2.0 + 4.0 = 6.0, E101 extra 9.5; matches the output |

One defect was found and fixed while testing: the date check accepted `2026-02-30`. It now
round-trips the date and refuses a day that exists in no month.

## Decisions

| Decision | Reason |
| --- | --- |
| The threshold is required and has no default. | The value is to be agreed with the business; a default in the tool would look like an agreement. |
| Above the threshold, not at or above. | "Above an agreed threshold" in the ticket. A week exactly on the limit is within it. |
| The threshold is per employee per week, under one manager. | The ticket flags employees and weeks. A manager total would hide one person working far over the limit. |
| An unknown hours type stops the run. | An unrecognised type counted as regular would lose hours from the report without a sign. |

## Open items

- **Threshold value.** Needs agreeing with the ticket owner. The sample uses 8 hours only so the run has something to show.
- **Real extract.** The hours source and pay period calendar are not in the repository. Run the tool on a real extract and record the result here before sign-off.
- **Mid-week manager changes.** An employee who changes manager within a week is checked under each manager. State whether that is acceptable or whether the check should be on the employee's weekly total.

## Limits

See `tools/analyst/overtime-premium-definitions.md`, section "What is not covered".

## Sign-off

| Role | Name | Date |
| --- | --- | --- |
| Analyst | | |
| Reviewer | | |
