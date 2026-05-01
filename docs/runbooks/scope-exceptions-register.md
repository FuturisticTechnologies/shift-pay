# Scope exceptions register (SP-97)

Every exception to the scope rules is listed here. An exception is any of:

- a cross-scope table in `tools/scope/cross-scope-allowlist.json`
- an accepted AppCheck or Self-Test finding (see `appcheck-self-test.md`)
- a sys_id or variable-based table that the audit cannot see, with a reason

Each entry needs an owner and a review date. Review every entry at least
every six months, and remove it when the reason no longer applies.

## Register

| ID | Type | Item | Reason | Owner | Approved | Review by | Status |
|----|------|------|--------|-------|----------|-----------|--------|
| SE-001 | Allowlist | `sys_user` (read) | Names and first-name greeting. ShiftPay keeps no copy of user data. | | | | Active |
| SE-002 | Allowlist | `cmn_schedule` (read) | Holiday schedule, read by sys_id from `x_shiftpay.holiday_schedule`. | | | | Active |
| SE-003 | Allowlist | `cmn_schedule_span` (read) | Holiday dates for `cmn_schedule`. | | | | Active |
| SE-004 | Audit gap | Widget option table names | Options can point a table at another table at runtime. The audit reads only the code defaults. | | | | Open |

## Adding an entry

1. Give it the next ID.
2. Fill in every column. An entry with no owner or review date is not accepted.
3. Reference the pull request or the AppCheck report it came from.
4. Update `cross-scope-allowlist.json` in the same pull request, if it is an allowlist entry.

## Closing an entry

Set Status to `Closed` and add the date and the change that removed the exception.
Do not delete the row, so the history stays.