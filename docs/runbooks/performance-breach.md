# Runbook: performance threshold breached (P3)

**Trigger.** A page or export ran past its agreed time. Nothing in this repo raises this
alert yet, so the runbook is here for the day it does.

1. Compare the run's timing against the previous week's runs.
2. Check whether the volume changed: a larger month, a bulk approval, or a new report.
3. Look for a recent deploy. The CI job summaries (SP-223) show stage timings.
4. Add a note with the cause, or a plan, and close the incident when the timing is back in range.
