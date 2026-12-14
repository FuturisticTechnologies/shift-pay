# Overtime and premium hours — what is counted (SP-268)

| Term | Meaning |
| --- | --- |
| extra hours | Overtime hours plus premium hours. Regular hours may be in the extract but are not reported. |
| week | Monday to Sunday; `week_start` is the Monday. |
| threshold | The agreed limit, in hours, on one employee's extra hours in one week. It is required (`--threshold`) and has no default. |
| flagged employee-week | An employee whose extra hours under one manager in one week are **above** the threshold. Equal to the threshold is not flagged. `over_threshold_by` is the excess. |
| flagged manager-week | A manager-week with at least one flagged employee. Status `FLAGGED`, otherwise `OK`. |
| pay period | A row of `periods.csv`, inclusive of both dates. Periods may not overlap. |
| trend | Extra hours per manager per pay period for the last `--last-periods` periods (default 6), with the change from the period before. |
| direction | Extra hours over the last half of the periods against the first half; an odd middle period is left out. `RISING`, `FALLING`, `FLAT`, or `NOT_ENOUGH_PERIODS` for fewer than two. `ALL` is every manager together. |

Hours are held in hundredths, so a total of many small values does not drift.

## Stops the run

An `hours_type` other than regular, overtime or premium; negative hours; a date that is not a real
`YYYY-MM-DD` date; a blank manager or employee; overlapping or reversed pay periods; a missing,
negative or non-numeric threshold. An unknown type is never counted as regular.

## What is not covered

- The threshold applies to the hours worked under one manager. An employee who changes manager
  part-way through a week is checked under each manager separately, so a week split across two
  managers can be under the threshold on both and above it in total.
- Weekly rows follow calendar weeks; the trend follows pay periods by date. A week that straddles
  two periods is split between them in the trend. Overtime or premium hours outside every period
  are in the weekly rows, left out of the trend, and counted on the console.
- Pay periods are taken to be the same length when comparing halves for the direction.
- Hours are not priced. The report is of hours, not cost.
- Which shift types count as premium, and how overtime is derived, is decided upstream of the
  extract. The tool reports `hours_type` as given.
