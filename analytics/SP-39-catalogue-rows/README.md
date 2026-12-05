# SP-39 analyst pack — backfill semantics onto existing catalogue rows

Checks that `One Time Scripts/backfill-shift-type-semantics.js` puts the right shift semantics on
the right catalogue rows, and that it is safe to run. The criteria and the open findings are in
[ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## Files

| Path | What it is |
|------|------------|
| `ACCEPTANCE-CRITERIA.md` | AC-1 to AC-11, what proves each, and the open findings |
| `backfill_check.py` | Stdlib checker: script header and MAP, README agreement, before/after/re-run rows |
| `sample/catalogue-before.csv` | Catalogue before the backfill (nine mapped names, one unmapped, one inactive) |
| `sample/catalogue-after.csv` | Output of the real script over the before sample |
| `sample/catalogue-rerun.csv` | Output of a second run; identical to `catalogue-after.csv` |
| `sample/catalogue-bad.csv` | Deliberately wrong output with seven defects, for the checker to catch |
| `sample/generate-samples.mjs` | Regenerates after and re-run from the real script, so the samples are reproducible |
| `../../testing/unit/backfill-semantics.test.mjs` | 15 offline tests that run the real script in a `vm` against an in-memory GlideRecord |
| `../../tests/test_backfill_check.py` | 27 pytest tests: every finding category, the samples, and exit codes |

## Run it

```
node --test testing/unit/backfill-semantics.test.mjs
python -m pytest tests/test_backfill_check.py

# Script and README only
python analytics/SP-39-catalogue-rows/backfill_check.py

# A real before/after export from an instance
python analytics/SP-39-catalogue-rows/backfill_check.py --before before.csv --after after.csv --rerun rerun.csv
```

Export the catalogue with these columns: `sys_id, name, active, oc_role, allow_weekday,
allow_weekend_holiday, day_category, color_hex`. Take one export before the run and one after, and
a third after a second run if you want the re-run check. Exit 0 is clean, 1 is findings, 2 is
unreadable input.

## What the samples show

- **Good:** the real script backfills all nine mapped rows, seeds eight blank colours, keeps the
  existing colour on `US`, leaves `Retired shift` untouched, and a re-run changes nothing. The
  checker reports one finding on this sample: the run type (see below).
- **Bad:** seven defects, one per category: a wrong weekend flag, a wrong day category, an
  overwritten colour, a blank colour that was not seeded, an unmapped row changed, a removed row,
  and an added row.

## Open findings this pack reports

- **Run type.** The script header says `Background`. SP-39 requires a Fix Script. The checker
  reports `run-type` on the real file, and the test pins that state until the header is changed.
- **Map size.** This map has nine entries. SP-37's checker has eight, missing `OC + US + CO`.
- **Re-run overwrites manual edits** to mapped rows.
- **Three README ⚠ values** are reproduced as current data, not corrected.

## Regenerating the samples

```
node analytics/SP-39-catalogue-rows/sample/generate-samples.mjs
```

It writes `catalogue-after.csv` and `catalogue-rerun.csv` from `catalogue-before.csv`. The script
file is not changed; `dryRun` is switched off in memory only.
