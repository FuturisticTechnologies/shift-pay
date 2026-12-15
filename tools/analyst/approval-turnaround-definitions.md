# Approval turnaround — what is counted (SP-269)

| Term | Meaning |
| --- | --- |
| turnaround | Hours from `submitted_on` to `actioned_on`, to two places, half up. Measured for **approved** timesheets only. |
| week | The ISO week the timesheet was **submitted** in, Monday to Sunday; `week_start` is the Monday. A timesheet approved in a later week stays in its submission week. |
| average, median, longest | Over the approved timesheets in the manager-week. Blank, not zero, where nothing was approved. With an even count the median is the mean of the middle two. |
| export | A row of `cut-offs.csv`. Each timesheet names the export it is meant to be paid in (`export_id`). |
| cut-off | The last moment an approval counts for that export. An approval at exactly the cut-off is **on time**; one minute later is late. It may not be after the export date. |

## Standing against the cut-off

| `standing` | When |
| --- | --- |
| `ON_TIME` | Approved at or before the cut-off. |
| `LATE` | Approved after the cut-off. `hours_after_cut_off` says by how much. |
| `PENDING` | Still submitted. Without `--as-of`, every waiting timesheet is `PENDING`. |
| `PENDING_PAST_CUT_OFF` | Still submitted, and `--as-of` is after the cut-off. It has missed that export unless the export is held. |
| `REJECTED` | Rejected. Never late, whenever it was actioned: a rejection is not an approval. |

## Hours affected

`hours_affected` is the sum of `timesheet_hours` on the `LATE` and `PENDING_PAST_CUT_OFF` timesheets.
It is the hours on the timesheets, not the hours of lateness. The number of hours late is
`hours_after_cut_off`, on each late row.

## Stops the run

A status other than submitted, approved or rejected; a timesheet actioned before it was submitted;
an approved or rejected timesheet with no `actioned_on`, or a submitted one with one; an
`export_id` not in `cut-offs.csv`; a cut-off after its export date; a repeated timesheet or export
id; a time that is not a real `YYYY-MM-DD HH:MM`; a manager id that cannot be used in a file name.
An unknown status is never counted as approved, and an unknown export is never treated as on time.

## Sharing

`share/manager-<id>.csv` holds one manager's own timesheets, needing action first
(`PENDING_PAST_CUT_OFF`, `PENDING`, `LATE`, `REJECTED`, `ON_TIME`). `--export-id` limits it to the
next export. The tool writes the files and sends nothing; who sends them, and when before the
export, is a process decision, not a tool one.

## What is not covered

- **Resubmission.** `submitMonth` clears the approver, the action time and the comment when an
  employee resubmits a rejected month, so the extract holds the latest submission only. The time a
  manager took on an earlier, rejected submission is gone.
- **Working time.** Turnaround is elapsed time, nights and weekends included. A timesheet submitted
  on Friday evening and approved on Monday morning shows about 60 hours.
- **Time zones.** Every time is taken to be in one zone. A mix of zones in the extract gives wrong lags.
- **Why a timesheet was late.** The tool reports that an approval was late and by how much, not whether
  the manager was away or the employee submitted late. Submission lateness is a separate question.
- **Pay.** Hours are not priced. The report is of hours.
