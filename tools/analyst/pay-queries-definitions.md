# Pay queries — causes, resolution time and what can be removed (SP-284)

The **cause** and the **fix type** come from the ticket as the person who resolved it recorded
them. The tool groups and counts; it does not infer a cause from free text.

| Fix type | What would stop the query being raised again |
| --- | --- |
| `data` | Correct the data at source: a rate, bank details, a tax code. |
| `process` | Change how the work is done: chase timesheets earlier, change a run cut-off. |
| `worker` | Explain it to the worker. The query was a misunderstanding; the data and process were right. |
| `none` | Nothing to remove. A genuine one-off. |

**Removable** means the fix type is `data` or `process`. Explaining a payslip better is worth doing
but it is not a fix to the pay data or process, so a `worker` ticket is not removable.

## Resolution time

Calendar days from `opened_on` to `resolved_on`, for resolved tickets only. An open ticket has no
resolution time: it is counted in `tickets` and `open`, and left out of the average, median and
longest, never averaged as zero. The median of an even number of tickets is the mean of the middle
two. A ticket resolved before it was opened stops the run.

## Top causes

`pay-queries-removable.csv` ranks the causes by their removable tickets, then by the resolution
days those tickets took, then by name. `--top` sets how many (default 3). `removable_share_pct` is
the share of the cause's own tickets that are removable; `fix_types` shows the mix, for example
`data:2 process:1`. A cause with no removable ticket is not listed.

## What is not covered

The cost of a fix is not weighed against the number of tickets it would remove. Ticket volume says
where the pain is; whether a data or process fix is practical is a separate decision.
