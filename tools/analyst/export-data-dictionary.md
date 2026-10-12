# Data dictionary: payroll export fields (SP-162)

**Status: designed, not yet produced.** The export generator (SP-124/125) and the CSV writer (SP-130) are not in the repository, so nothing here has been checked against a real export file. Each field's *source* is the design in `BRD-ShiftPay.md` §9.4 and the data model in `README.md`. Anything the design does not settle is marked **OPEN**.

Re-check this document when SP-130 lands: the header names, delimiter, encoding and formats below must match what the writer actually emits.

## 1. Columns (BRD §9.4, one row per employee × shift type)

| # | Field (BRD name) | Default header | Type | Source (designed) | Format | Meaning documented? |
|---|---|---|---|---|---|---|
| 1 | Employee name | `employee_name` | Text | `sys_user` display name of `u_user` on the summary row | As stored | Yes |
| 2 | Employee ID | `employee_id` | Text | **OPEN**: BRD says "employee number / user identifier". Not stated whether this is `sys_user.employee_number` or `sys_user.sys_id`. | **OPEN** | **No** |
| 3 | Manager | `manager_name` | Text | **OPEN**: BRD says "approving manager". Two candidates: the `approver` on the monthly timesheet row, or `sys_user.manager`. They differ when a reportee's manager changes after approval. | **OPEN** | Partly |
| 4 | Period | `period` | Text | `u_year` and `u_month` on the summary row (`u_month` is 1-indexed) | **OPEN**: e.g. `2026-10` or `Oct-2026` | Partly |
| 5 | Shift type | `shift_type` | Text | Name of the `shift_type` referenced by `u_shift_type` | As the catalogue name | Yes. The name is cosmetic; behaviour is keyed by `sys_id`, so renaming changes this column and nothing else. |
| 6 | Days worked | `days_worked` | Integer | `u_count` where `u_period_type = 'month'` | Whole number | Yes |
