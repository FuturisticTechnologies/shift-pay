# Rounding and break check — what is compared (SP-270)

| Term | Meaning |
| --- | --- |
| span | Minutes from start to end. A shift that ends at or before its start runs past midnight. |
| break | `break_minutes` are deducted only when the span is **longer than** `break_after_minutes`. A span exactly on the threshold has no break. |
| paid | Span minus break, rounded to the rule's increment (`nearest` rounds a half up), then converted to hours at two places, half up. |
| expected | The hand-calculated value when the timesheet has one, otherwise the rule result. |
| difference | Exported hours minus expected hours. Positive means the export paid more. |

## Statuses

| Status | When |
| --- | --- |
| `OK` | Exported hours equal the expected hours. |
| `DIFFERENCE` | Exported hours differ from the expected hours. `cause` names the rule that was left out, or says no configured rule explains it. |
| `HAND_CALC_DISAGREES` | The export matches the hand value, but the hand value is not what the rule gives. Check the hand calculation or the rule configuration. |
| `MISSING_EXPORT` | The timesheet has no row in the export. It is never counted as zero hours. |
| `EXPORT_WITHOUT_TIMESHEET` | The export has a row for a timesheet that was not supplied. |

## What is not covered

Rounding applied to the clock-in and clock-out times separately, and breaks that depend on the
day of the week, are not modelled. The rule configuration is an input because it is not held in
this repository.
