# Audit forwarding to the SIEM

ShiftPay sends its audit events to the security log platform (SIEM) so that
approvals, rejections, exports and admin rate or configuration changes are visible
outside the instance, and so that unusual activity raises an alert.

## What is sent

Only the fields in `ShiftPayAuditEvents.FIELDS`: `type`, `actor`, `subject`,
`period`, `occurred_on` (ISO 8601, UTC) and `detail`.

Event types: `approval`, `rejection`, `export`, `rate_change`, `config_change`.

**No pay amounts, rates, subtotals or currency values are ever sent.** A rate change
is recorded as "rate changed for shift type X", not as the old or new value. Any
`detail` text that looks like money (a rupee sign, `INR`, `$`, `£`, `€`, or a decimal
number with two places) is replaced with `[redacted: looks like an amount]`.

## How it is sent

- `ShiftPayAuditForwarder.forward(events)` shapes each event, then posts them in
  batches of 100 to the endpoint in the system property
  `x_1995110_shift_0.siem_endpoint`. Each environment sets its own collector.
- It returns `{ sent, failed }`. A rejected batch counts as failed and is not retried
  inside the call. The next scheduled run picks it up again.
- The 5-minute cadence is a scheduled job that calls `forward` with the events since
  its last run. **The scheduled job record is not in this repository yet.** It has to
  be created in the instance before the 5-minute target can be met.

## Alert rules

Defined in `deploy/siem/alert-rules.json` and evaluated by `tools/siem/alerts.mjs`.
The SIEM applies the same rules.

| Rule | Condition | Severity |
|---|---|---|
| Bulk rate change | 5 or more `rate_change` events by one actor within 60 minutes | high |
| Export outside schedule | An `export` on a day outside the scheduled working day, plus or minus 2 working days | medium |

The export rule follows BRD FR-X1: the default scheduled day is the 3rd working day
of the following month. The offline check does not know the holiday calendar, so the
tolerance absorbs a holiday that moves a run by a day or two.

## Severity and incidents

Alert severity feeds the incident rules in SP-229. Export failures are P1 and portal
outages are P2. The severities above are not yet mapped there.

## Checking it

```
node --test testing/unit/siem-audit.test.mjs
```

These tests cover the field whitelist, redaction, batching, the endpoint property and
both alert rules. They do not contact a SIEM.
