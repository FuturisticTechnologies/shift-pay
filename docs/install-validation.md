# Post-install validation

After an install, `tools/install/validate.mjs` checks a snapshot of the new instance. Each failed
check prints a hint that says how to fix it.

| Check | Passes when |
|---|---|
| `active_shift_types_with_rates` | at least one active shift type has a rate |
| `holiday_calendar` | the holiday calendar has rows |
| `export_target` | the target is file transfer or HR Case |
| `assignment_group` | an assignment group is set |
| `hrsd_for_hr_case` | HR Case is not chosen, or the HRSD plugin is installed |
| `managers_set` | every active user has a manager |
| `export_settings` | the file name pattern and delimiter are filled in |

Run it with `node tools/install/validate.mjs <snapshot.json>`, or the **install-validate** workflow
on a snapshot in the repo. `deploy/install/example-snapshot.json` shows a snapshot that passes.

Status: the snapshot is assembled by hand from the instance until an export of these fields is built.
