# SP-38 acceptance criteria — data analyst view

Source: Jira **SP-38** *Add the semantic catalogue columns* (subtask of SP-37, status Done,
label `data`). The Jira description: *oc_role, allow_weekday, allow_weekend_holiday,
day_category and color_hex. New columns on this application's tables are created without
the u_ prefix.* The comment: *Pre-existing u_ fields keep their names.*

The columns are the contract SP-37 depends on. This pack checks that they exist with the
right types and choices, that no u_-prefixed copy exists, and that the rules read the
unprefixed names.

| ID | Criterion | Offline test (`semantic-catalogue.test.mjs`) | Analyst check (`schema_check.py`) |
|---|---|---|---|
| AC-1 | The five columns exist on the shift-type table, unprefixed (SP-38) | `every semantic column is read into the catalogue row`; `an unprefixed allow_weekday is what decides a weekday` | `missing-column` for each of the five |
| AC-2 | Each has the right type: oc_role and day_category are choices, the allow flags are booleans, color_hex is a string | `an allow flag stored as … reads as …` (nine stored forms) | `wrong-type` for a column stored as the wrong kind |
| AC-3 | oc_role has exactly none, grants_co, consumes_co; day_category has exactly regular, off, holiday. Blank oc_role means none; blank allow flags mean not allowed | `a blank oc_role reads as none`; `a blank allow flag is not allowed anywhere`; `a blank day_category … names it rather than hiding it` | `choice-mismatch` for a missing or extra active choice; inactive choices are ignored |
| AC-4 | No u_-prefixed copy of any semantic column exists, and a copy is not read (the banner fires instead) | `u_oc_role, u_day_category and u_allow_weekday are ignored`; `a catalogue with only prefixed columns trips the configError banner` | `prefixed-copy` for any `u_` + semantic column |
| AC-5 | color_hex is read by its unprefixed name for the widget; pre-existing u_ fields are unchanged | `color_hex is read into the row the widget renders`; `a u_-prefixed colour is not used as the chip colour` | `preserved-missing` for u_user, u_date, u_shift_type, u_comment on the submission table |

## Notes

- **The prefix rule is enforced by the banner, not only by convention.** A catalogue built
  with u_-prefixed columns reads every semantic value as its default, so `configError`
  reports the missing day category and the missing consumes_co role. The rules fail visibly.
- **The checker needs two exports.** A dictionary export (`sys_dictionary`) gives element
  names and internal types; a choice export (`sys_choice`) gives the choice values. The
  checker cannot see a choice list from the dictionary alone.

## Open items recorded, not changed by this pack

1. **A stale comment.** `Employee Calendar UI Widget/widget.server-script.js`, line 32, says
   shifts are "governed purely by their u_allow_* flags". The code reads `allow_weekday` and
   `allow_weekend_holiday`, without the prefix, so the code is right and the comment is wrong.
   This is a comment-only fix; it is not in this pack.
2. **Currency type.** The README's Shift Type table lists `currency` as a reference to
   `fx_currency`. The rules read `currency` as a string with `getValue`, which on a reference
   returns the sys_id, not the code. If that is the live shape, totals would group by sys_id.
   This is outside SP-38 and needs checking on the instance before anyone relies on it.

## Definition of done for the analyst

1. `node --test testing/unit/semantic-catalogue.test.mjs` passes (19 tests).
2. `python -m pytest tests/test_schema_check.py` passes (15 tests).
3. An export of `sys_dictionary` for the two tables, and of `sys_choice` for the choice
   columns, runs through `schema_check.py` with **no findings**.
4. Open item 2 is answered from the instance (the actual stored type of `currency`).

## Out of scope here

- Creating or altering any column. The checker only reads exports.
- The catalogue rows themselves (covered by the SP-37 checker).
- Table ACLs (POC, run as `admin`; CLAUDE.md, Scope).
