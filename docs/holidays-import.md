# Holiday calendar import

Each year a holiday file, `deploy/holidays/holidays-<year>.csv`, is loaded into the Test and
UAT instances automatically on 2 January. The template is `deploy/holidays/template.csv`.

## What the check rejects

Before anything is posted, the file must pass these checks, and a failure posts nothing:

- a date that is not a real calendar date in `YYYY-MM-DD` form (30 February fails);
- an empty holiday name;
- the same date twice;
- a date from another year than the one the file is for.

## Mapping

`deploy/holidays/transform-map.json` maps the CSV columns to the import set fields. The import
set table, `x_1995110_shift_0_holiday_import`, must exist on each instance before the first
load. Creating it is a manual step on the instance.

## Production

The workflow never loads production. Production holidays are loaded by hand after UAT has
the same file.
