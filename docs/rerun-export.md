# Guarded re-run of a month's export

Only an admin can re-run a month's export, from the admin action in the portal.

Before the re-run runs, the action shows:

- the approved timesheets for the month and the lines they would write;
- any line that already exists in the payroll file, which is refused (`tools/export/decision.mjs`).

The action needs a written reason. It logs the totals before and after with the reason and the admin (`tools/export/log.mjs`), and notifies payroll and HR.

A re-run never creates a duplicate pay line. A line is identified by employee and shift type, so a second shift type for the same employee is a new line.
