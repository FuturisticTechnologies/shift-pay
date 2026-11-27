# Runbook: payroll export failed (P1)

**Trigger.** A scheduled export run ended in failure or exceptions (BRD NF-6). The
administrator is notified by the export notifier.

1. Open the export run record and read the outcome and exception list.
2. Confirm no file was published to the payroll or HR target. A run with no file is
   never a success (see `ShiftPayExportNotifier`).
3. Fix the cause the exceptions name: a missing rate, a shift type without a
   semantic, or an employee without a cost centre. Do not edit amounts by hand.
4. Re-run the export. It is safe to re-run (NFR-4).
5. Close this incident with the run id and the fix in the resolution notes.
