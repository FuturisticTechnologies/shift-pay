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
| 7 | Rate | `rate` | Decimal | `u_rate_snapshot` where `u_period_type = 'month'` | **OPEN**: decimal places | Partly |
| 8 | Currency | `currency` | Text | `u_currency` on the summary row | **OPEN**: ISO code (`INR`) or symbol (`₹`). The BRD example is `INR`. | Partly |
| 9 | Shift subtotal | `shift_subtotal` | Decimal | `u_amount` where `u_period_type = 'month'` | Same decimal places as `rate`. SP-131 sums in integer minor units, so the total never drifts. | Yes |
| 10 | Total monthly pay | `total_monthly_pay` | Decimal | Sum of `u_amount` for the employee and month, `u_period_type = 'month'` only | As field 9. Repeated on each of the employee's rows. | Yes |
| 11 | Approval date | `approval_date` | Date | `actioned_on` on the monthly timesheet row | **OPEN**: date only, or date-time; timezone | Partly |

**Money rule.** Fields 7, 9 and 10 come from the summary table's snapshot, never from live catalogue rates. Any sum over `u_amount` must filter `u_period_type = 'month'`, or the clipped week rows double-count.

## 2. Extra fields the split reads (SP-131, `ShiftPayExportSplit.js`)

These are not in the BRD minimum but the split needs them. They are carried through to the writer untouched.

| Field | Used for | Source | Status |
|---|---|---|---|
| `userId` (or `employeeId`) | Keeps one employee in one file | `u_user` | Documented in the split |
| `managerId`, `managerName` | Per-manager split and the `Unassigned` file | **OPEN** (see field 3) | Documented in the split |
| `currency` | Per-currency totals in the reconciliation | `u_currency` | Documented in the split |
| `subtotal` | Reconciliation total | `u_amount` | Documented in the split |
| `costCentreId`, `costCentreName` | Per-cost-centre split | `sys_user.cost_center` (read only when the row does not carry it) | Documented in the split. Source field name on `sys_user` is **OPEN** to confirm on the instance. |

## 3. Configuration

| Setting | Default | Where it lives | Status |
|---|---|---|---|
| Header names | Column names in section 1 | Not built | **OPEN**: BRD says headers are a design detail to confirm with payroll and must be adjustable without code changes |
| Delimiter | **OPEN** | Not built | **OPEN**. The BRD does not name one. |
| Encoding | UTF-8 | BRD recommends it | **OPEN**: whether the writer will emit a byte-order mark for Excel users |
| Split mode | `none` | `x_1995110_shift_0.export_split_by` | Built (SP-131). Values `none`, `manager`, `cost_centre`. |
| Export timing (working day) | 3rd working day | BRD FR-X1 | **OPEN**: no system property exists for it |
| Export target (RITM or HR Case) | **OPEN** | BRD DD-4 | **OPEN** |

No property named `x_shiftpay.*` exists (see `testing/TEST-CASES-SHIFTPAY.md`, TC-SP-030). The export settings above need their own property names before they can be configured.

## 4. Fields with no documented meaning (open)

1. **Employee ID**: which identifier, and whether it is the same across HR systems (field 2).
2. **Manager**: approver at approval time, or the current manager (field 3). This matters for the per-manager split.
3. **Period format** (field 4).
4. **Rate and subtotal decimal places**, and rounding (fields 7 and 9).
5. **Currency code format** (field 8).
6. **Approval date** precision and timezone (field 11).
7. **Delimiter, header language and byte-order mark** (section 3).
8. **Mixed-currency employees**: the BRD does not say how an employee paid in two currencies appears in `total_monthly_pay`. SP-131 reconciles totals per currency, so the writer must choose a form.
9. **Employees with no approved timesheet**: excluded by BR-M3 and FR-X8, but the BRD does not say whether they appear in the run log with a reason.

## 5. Sources

- `BRD-ShiftPay.md` §9.2 (FR-X1 to FR-X9), §9.4 (CSV content), §9.5 (BR-X2, BR-X6, BR-X9)
- `README.md`, "Shift Submission Summary" and "Monthly Timesheet" tables
- `Script Includes/ShiftPayExportSplit.js` (on the SP-131 branch, `feature/SP-131-export-split-by-manager-or-cost-centre`; not yet on `development`)
