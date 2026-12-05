# SP-39 — Backfill semantics onto existing catalogue rows: acceptance criteria

Jira SP-39 (subtask of SP-37, Done). Label `data`. The ticket requires the backfill to run as a
**Fix Script**, "so the scope it will run in is readable before anything executes".

Subject: `One Time Scripts/backfill-shift-type-semantics.js`. This pack checks the script, the
README table it must agree with, and catalogue exports taken before and after a run. It does
not write to any instance.

## Acceptance criteria

| ID | Criterion | Proven by |
|----|-----------|-----------|
| AC-1 | The script is a **dry run by default**; a dry run writes no row and logs what it would do. | `backfill-semantics.test.mjs` AC-1; checker `dry-run-default` |
| AC-2 | The script's MAP names the same nine shift types as the README "Active shift types" table, with the same four values each. The three ⚠ values in the README (L and Not Eligible weekend; CO day category) are reproduced as current data, not silently corrected. | `backfill-semantics.test.mjs` AC-2; checker `readme-mismatch`, `readme-set-mismatch`, `map-unparsed` |
| AC-3 | A live run sets `oc_role`, `allow_weekday`, `allow_weekend_holiday` and `day_category` on every mapped row. | `backfill-semantics.test.mjs` AC-3; checker `wrong-<field>` |
| AC-4 | `color_hex` is seeded **only where blank**. A colour already set is kept, even when it differs from the seed. | `backfill-semantics.test.mjs` AC-4; checker `colour-not-seeded`, `colour-overwritten` |
| AC-5 | An unmapped name is left **untouched** and reported as a warning. | `backfill-semantics.test.mjs` AC-5; checker `unmapped-changed` |
| AC-6 | Names match **exactly**. A near-miss spelling is unmapped, not guessed. | `backfill-semantics.test.mjs` AC-6 |
| AC-7 | A second run changes no value (idempotent). | `backfill-semantics.test.mjs` AC-7; checker `rerun-changed`, `rerun-rowset` |
| AC-8 | A later manual edit to a mapped row **is overwritten** by a re-run. This is recorded current behaviour, not a pass for the operator. | `backfill-semantics.test.mjs` AC-8 |
| AC-9 | Inactive rows are backfilled too (`onlyActive: false`). | `backfill-semantics.test.mjs` AC-9 |
| AC-10 | Row set is preserved: no row is added, removed or renamed. | checker `row-missing`, `row-added`, `renamed` |
| AC-11 | **The run type is a Fix Script**, as SP-39 requires. | checker `run-type` |

## What the checker enforces on the real script

`backfill_check.py` reads the header and MAP of the real script, so there is no second copy of
the map to drift. The header check (AC-11) reads `Run from ServiceNow Scripts - <type>`.

## Known findings (open)

1. **AC-11 fails on the current script.** Its header says `Run from ServiceNow Scripts - Background`.
   The ticket requires a Fix Script. The checker reports `run-type` on the real file. The fix is a
   header-and-doc change, and it is out of this pack's scope: this pack reports the defect rather
   than editing the script. `test_real_script_is_flagged_for_running_as_background_not_fix_script`
   pins this state and must be updated in the same change as the header.
2. **Map and SP-37 checker disagree in size.** SP-37's `catalogue_check.py` (on its own branch)
   carries an 8-entry `BACKFILL_INTENT`; this map has nine entries, the missing one being
   `OC + US + CO`. This pack does not touch SP-37. The gap is recorded for that branch.
3. **Re-run overwrites later manual edits** (AC-8). A mapped row edited by hand after a backfill
   is reset to the map value on the next run. Safe to run once; not a reconciliation tool.
4. **The three README ⚠ values are reproduced, not fixed.** `L` and `Not Eligible` allow weekend
   and holiday work and `CO` is a holiday category. They disagree with the stated business rules
   (TC-SP-005). Fixing them is a data change and is tracked separately.

## How to verify

```
node --test testing/unit/backfill-semantics.test.mjs
python -m pytest tests/test_backfill_check.py
python analytics/SP-39-catalogue-rows/backfill_check.py --before <before.csv> --after <after.csv> --rerun <rerun.csv>
```

Exit codes: 0 clean, 1 findings, 2 unreadable input.
