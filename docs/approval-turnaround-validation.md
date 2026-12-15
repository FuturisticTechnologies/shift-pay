# Validation note — timesheet approval turnaround report (SP-269)

| | |
| --- | --- |
| Ticket | SP-269, timesheet approval turnaround time report |
| Tool | `tools/analyst/approval-turnaround.mjs` |
| Tests | `testing/unit/approval-turnaround.test.mjs` (36 cases, run with `node --test "testing/unit/*.test.mjs"`) |
| Sample run | `tools/analyst/samples/approval-turnaround/`, output in `expected/` |
| Status | Built and tested on sample data. **Not yet run on a real extract.** |

## Question

How long do managers take to approve a submitted timesheet, by manager and by week; which approvals
arrive after the cut-off for the export they were meant for, and how many hours do those affect; and
what can each manager be told before the next export date.

## Scope

In: turnaround by manager and submission week (average, median, longest); each timesheet's standing
against its export's cut-off; hours affected by late approvals and by timesheets still waiting past the
cut-off; one file per manager for sharing.
Out: sending anything to anyone; why an approval was late; submission lateness by the employee; pay value.

## Method

1. Read the timesheet extract and the export calendar (`export_id`, export date, cut-off). Refuse
   anything the tool cannot place: an unknown status, an unknown export, a timesheet actioned before it
   was submitted, an impossible date.
2. For each approved timesheet, take the elapsed hours from submission to approval and group them by
   manager and the week of submission.
3. Compare each timesheet with the cut-off of its own export: approved at or before is on time, after is
   late, still waiting is pending, and pending past the cut-off when `--as-of` is after it.
4. Total the hours on late and pending-past-cut-off timesheets per manager-week and per manager-export.
5. Write one file per manager containing only that manager's timesheets, needing action first.

## Findings on the sample run

The sample is invented: 15 timesheets, three managers, two exports, run as of 26 Sep 2026 09:00. It shows
the tool behaves as defined. It says nothing about real approval speed.

| Check | Result |
| --- | --- |
| Timesheets after the cut-off | 7 of 15: 4 late, 3 still waiting past it (as of 26 Sep 2026 09:00) |
| Hours affected | M01 74.00 + 40.00, M02 35.50 + 35.00, M03 41.25 + 42.00 |
| Boundary | TS-005 approved at exactly 17:00 on the cut-off is `ON_TIME`; TS-006, one minute later, is `LATE` by 0.02 h |
| Turnaround | TS-003: 8 Sep 11:00 to 12 Sep 09:00 is 94.00 h and 16.00 h after the 11 Sep 17:00 cut-off |
| Each export its own cut-off | TS-011 approved 28 Sep 08:00 is `LATE` against the 25 Sep cut-off of export B |
| Rejection | TS-007 is rejected, counted, never late, and left out of the turnaround |
| Hand check | M01's first week, three approvals of 25.00, 42.00 and 94.00 h: average 161 / 3 = 53.67, median 42.00; matches the output |
| Sharing | Three files, each holding one manager's rows only; a manager id that could climb out of the folder is refused |

Two defects were found in testing and fixed: the manager summary rows carried an internal total that is not
a column of the report, and one earlier test needed the two new columns. Neither reached a reported figure.

## Decisions

| Decision | Reason |
| --- | --- |
| The week is the week of **submission**. | The manager's wait starts then. Grouping by approval week would move a slow approval into a later, quieter week. |
| An approval exactly at the cut-off is on time. | "After the cut-off" in the ticket. |
| Only approved timesheets are measured. | A rejection is a different outcome and a waiting timesheet has no end time. Both are counted. |
| Waiting timesheets count as affected only with `--as-of` after the cut-off. | The tool is not told the time of the run unless asked, and must not assume it. Without it they stay `PENDING`. |
| Hours affected are the timesheet's hours, not the lateness. | The ticket asks how many hours the late approvals affect, which is the pay at stake. Lateness is on each row. |
| The tool writes the files and does not send them. | Who sends, and how, is a process decision for the ticket owner. |

## Before each export date

1. Pull the timesheet extract and confirm the export calendar has a row for the export.
2. Run the tool with `--as-of` set to the time of the run and `--export-id` set to the coming export.
3. Check `approval-manager-exports.csv`: every manager's `pending_past_cut_off` and `hours_affected`.
4. Send each manager their own `share/manager-<id>.csv`. Send no manager anyone else's.
5. Keep the run's output with the ticket.

## Open items

- **Real extract.** The timesheet extract and the export calendar are not in the repository. Run the tool
  on real data and record the result here before sign-off.
- **Cut-off times.** The sample's cut-offs are invented. Confirm the real cut-off for each export, and the
  time zone the extract is in.
- **Elapsed or working time.** Turnaround counts nights and weekends. If managers are to be judged on working
  hours, say so and the measure changes.
- **Resubmitted months.** Resubmission clears the earlier approval details, so a slow first review of a
  rejected month is not visible. Agree whether that history is needed.
- **Delivery.** Agree who sends the manager files and how long before the export date.

## Limits

See `tools/analyst/approval-turnaround-definitions.md`, section "What is not covered".

## Sign-off

| Role | Name | Date |
| --- | --- | --- |
| Analyst | | |
| Reviewer | | |
