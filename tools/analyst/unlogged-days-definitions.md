# Unlogged days report: definitions and limits (SP-159)

What `unlogged-days.mjs` counts, and what it deliberately does not. Share this with managers alongside the report so a number is never read as more than it is.

## What the report answers

For each manager, before a cut-off date: how many of their employees still have at least one unlogged working day, how that splits by week, and how it has changed since the last reminder.

## Definitions

| Term | Meaning in this report |
|---|---|
| Working day | Monday to Friday, and not listed in `holidays.csv`. |
| Logged day | Any row in `submissions.csv` for that employee and date. The shift type does not matter; a half day counts as logged. |
| Unlogged day | A working day from the period start to the last counted day with no logged row. |
| Last counted day | The earlier of the period end and the cut-off. Days after it are not yet due and are never counted. |
| Employee with unlogged days | An active employee with at least one unlogged day. Counted once per manager however many days are missing. |
| Week | ISO week, labelled by its Monday. A period that starts mid-week still labels that week by the Monday before the start. |
| Change since last reminder | This run's `employees_with_unlogged` minus the same manager's value in `previous.csv`. Blank when the manager is not in `previous.csv`. |

## Who is counted

- Employees with `active` set to anything other than `false`.
- An employee listed twice is counted once; the first row wins.
- An employee with no manager is reported under `UNASSIGNED`, not dropped, so that nobody falls out of the report.

## Output columns

`managers.csv`: `manager_id`, `manager_name`, `employees`, `employees_with_unlogged`, `unlogged_days`, `previous_employees_with_unlogged`, `change_since_last_reminder`.

`weeks.csv`: `manager_id`, `week_start`, `employees_with_unlogged`. An employee appears in every week in which they have an unlogged day, so the weekly counts can add up to more than the manager's total.

## Limits

1. **Leave is not modelled.** The repository holds no leave source. An employee on approved leave with no submission shows as unlogged until the leave is supplied some other way.
2. **Holidays are an input.** `holidays.csv` is a plain list of dates. It is not read from the instance's holiday schedule, so it can drift from the schedule the calendar widget uses.
3. **No reminder history exists in the repository.** "Since the last reminder" only works if the previous run's `managers.csv` is kept and passed back in with `--previous`.
4. **Submission, not approval.** A day counts as logged once it exists, whatever the state of the month's timesheet.
5. **Part-time and rostered patterns are not modelled.** Every employee is expected to log every working day. Rostered hours are the subject of SP-161.
