# SP-37 acceptance criteria — data analyst view

Source: Jira **SP-37** *Shift semantics are data-driven and keyed by sys_id* (task,
status Done, label `data`, parent SP-3 *Shared business rule layer*). The Jira
description: *Display name and description become cosmetic; meaning moves into catalogue
columns so renaming a shift type changes no behaviour.* The comment on SP-37 names the
property to protect: *renaming a shift type in production changes no behaviour.*

Subtasks: SP-38 *Add the semantic catalogue columns*; SP-39 *Backfill semantics onto
existing catalogue rows*; SP-40 *validateCatalogue raises a configError banner*.

Each criterion is checked two ways: an offline test proves the rules code does it, and
the analyst checker proves it on the catalogue data.

| ID | Criterion | Offline test (`shift-semantics.test.mjs`) | Analyst check (`catalogue_check.py`) |
|---|---|---|---|
| AC-1 | Renaming or re-describing a shift type changes no allowed shift (SP-37) | `renaming every shift type leaves the allowed shifts unchanged…`; `swapping the names of two shift types…`; `changing the description…`; `renaming changes no validation outcome` | `--before`: `semantics-changed` is raised when the semantic columns of a sys_id change; names are ignored |
| AC-2 | Meaning comes from the columns, never the name (SP-37, SP-38) | `a shift named "OC" with no role is an ordinary weekday shift`; `a shift named "Day shift" that carries the consumes_co role is governed as CO`; `a shift named "Comp day" with no role is not CO`; `the allow flags alone decide…` | `bad-oc-role`, `bad-boolean`, `bad-day-category` judge the columns |
| AC-3 | Validation is name-blind; configError catches a missing day category, a missing or doubled CO role, and a paid shift with no currency (SP-40, SP-118) | `two consumes_co rows are flagged in either name order`; `a missing day category is flagged whatever the shift is called`; `a paid shift with no currency is flagged, not assumed` | `co-role-count` (zero or two consumes_co when CO is enabled); `no-currency`; `bad-day-category` |
| AC-4 | configError sees active rows only, through the real catalogue query (SP-40) | `an inactive row missing its day category is not flagged`; `an active row missing its day category is flagged through the same query` | the checker reads active rows only; inactive rows are never judged (`test_an_inactive_row_is_never_checked`) |
| AC-5 | The backfill wrote the intended semantics for the names it knew (SP-39) | — | `--backfill-check`: `backfill-mismatch` for a known name whose columns differ from the intent; an unknown name is reported, not failed |

## Notes

- **The backfill is the one place a name is used on purpose.** SP-39 matched rows by name
  once, to write the columns. `--backfill-check` repeats that comparison for the eight names
  the script knew. Nothing else may key on a name; the other checks never do.
- **Order is presentation, not behaviour.** The allowed list follows the catalogue's name
  sort, so a rename can reorder the dropdown. The tests compare sets keyed by sys_id, so this
  is not a behaviour change, but it is a visible one.
- **Duplicate consumes_co rows are resolved by name order.** `_deriveSemantics` keeps the last
  row read, and rows are read in name order, so duplicates would make the chosen CO depend on
  names. This is why configError refuses duplicates outright, and why the checker flags
  `co-role-count` before anything else.

## Known gap, recorded not hidden

**The checker cannot see behaviour, only data.** It proves the semantic columns are valid and
unchanged. It does not prove the rules code reads them correctly; that is what the offline
tests are for. The two together are the evidence; neither alone is.

## Definition of done for the analyst

1. `node --test testing/unit/shift-semantics.test.mjs` passes (13 tests).
2. `python -m pytest tests/test_catalogue_check.py` passes (24 tests).
3. The live catalogue export runs with **0 findings** (`catalogue_check.py export.csv`).
4. Before any rename or re-description in production, export the catalogue, make the change,
   export again, and run `--before` on the two. It must report **0 `semantics-changed`**.
5. Any finding is fixed at source, or written down with its `sys_id` before sign-off.

## Out of scope here

- Changing any catalogue row. The checker only reads.
- The rules themselves beyond what the tests cover (CO entitlement windows are SP-34; the
  allowed-shift composition is covered by `calendar-rules.test.mjs`).
- Table ACLs (POC, run as `admin`; CLAUDE.md, Scope).
