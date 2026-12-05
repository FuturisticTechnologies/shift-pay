# ShiftPay admin guide

## Comp-Off (CO) module switch

The Comp-Off module is the compensatory-off entitlement: an on-call (`grants_co`)
shift creates a right to a weekday off, and a `consumes_co` shift uses one up. The
module can be switched off per environment (BRD DD-3). Switching it off does not
change any data.

### Where it is set

- **System property** `x_1995110_shift_0.co_module_enabled`, value `true` or `false`.
  Create it once in the application scope with type string. The value for each
  environment is recorded in `deploy/config/<environment>.json`.
- **Widget option** `enable_co_entitlement` on the Employee Calendar and Manager
  Approval widgets. It can only turn CO off further.

### Precedence

| System property | Widget option | CO state |
|---|---|---|
| `true`, blank or unset | `true` or unset | On |
| `false` | any | Off |
| `true`, blank or unset | `false` | Off |
| any other value | any | Treated as on |

The property is read on every server call, so a change takes effect on the next
page load or save. No restart is needed.

### What changes when it is off

- A `grants_co` shift is logged as an ordinary shift, using its `allow_*` flags.
- No entitlement row is created, consumed or released.
- Existing entitlement rows are left in place.
- The manager correction screen applies the same rules.

### Caution when switching back on

Shifts logged while the module was off have no entitlement rows. Turning CO back
on does not create them. Review any `consumes_co` shift logged during the off
period before relying on the entitlement balance.

### Verifying it

The nightly ATF run (`.github/workflows/atf-nightly.yml`) runs the full suite with
the switch on and then off, and restores it to on afterwards. To set it by hand:

```
node tools/co-toggle/set-co-toggle.mjs off
node tools/co-toggle/set-co-toggle.mjs on
```

These need `SHIFTPAY_BASE_URL`, `SHIFTPAY_USER` and `SHIFTPAY_PASSWORD`. The
account needs write access to `sys_properties`.
