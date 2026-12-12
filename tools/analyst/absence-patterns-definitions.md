# Absence patterns — what is counted and what is flagged (SP-281)

| Term | Meaning |
| --- | --- |
| sick day | An absence of type `sick`. Other absence is counted in its own column and is part of no pattern and no cost. |
| duplicate | The same worker, date and type listed twice is one absence recorded twice. It is counted once and its pay is not doubled. A sick day and an other absence on the same date are different absences. |
| Monday or Friday day | A sick day whose date is a Monday or a Friday. |
| paid sickness cost | The sum of `paid_amount` over sick days. A blank amount is nothing paid. |

## Flags

Neither threshold has a default. Whoever runs the report decides what is unusual.

| Flag | Raised when |
| --- | --- |
| `SITE` | The site has at least `--min-days` sick days and at least `--flag-share-pct` percent of them fall on a Monday or Friday. |
| `WORKER` | The worker has at least `--min-days` sick days on a Monday or Friday. |

Five days make a working week, so two of them being Monday or Friday is 40% by chance alone. A share
threshold below that flags almost every site; one well above it is the useful range.

## Outputs

`absence-by-weekday.csv` always lists all seven days for a site so a zero shows. `absence-by-month.csv`
ends with an `ALL` row. `absence-flags.csv` is empty when nothing meets the thresholds.

## What is not covered

A flag is a pattern in the data, not a finding about a person. Whether the absence was legitimate
is not something the extract can say. Part-day absence and weekends worked as normal days are
counted as whole days on the weekday they fall on.
