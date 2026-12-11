# SP-86 — Reconcile report totals against the widget for August (data analyst pack)

Analyst pack for Jira SP-86 (Done, 2026-09-03), on the checked-out branch `feature/SP-86-Reconcile-report`.
Acceptance criteria: [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## What it does

It feeds one August dataset to the real Reporting and Manager Approval server scripts, and compares their
totals with each other and with an oracle computed from the seed rows. Week rows are seeded alongside month
rows, so a widget that summed every period would fail the check.

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria from the ticket and closing comment, and the result for each |
| `reconcile.mjs` | Runs both server scripts, builds the oracle, writes `sample/reconciliation.csv`, exits 1 on any disagreement |
| `sample/reconciliation.csv` | Per-reportee and team totals from both widgets and the oracle, plus the naive all-periods row |
| `tests/reconcile.test.mjs` | Node tests: agreement per reportee and for the team, the period-filter guard, and the "cannot drift" claim |
| `check_reconcile_sources.py` | Static check of the two widgets' money reads, plus the ticket facts the repo cannot confirm |
| `tests/test_check_reconcile_sources.py` | Pytest for the checker, with fixture sources |
| `sample/jira-SP-86.json` | Ticket snapshot, closing comment and development status, read 2026-12-03 |

## Results on the repo as it stands

- **Team total agrees: INR 30,100 across 41 shifts**, from the report, the Manager Approval widget and the oracle.
- **Every reportee agrees**, including Chen, whose deactivated shift type is still paid at its snapshot (SP-75).
- **The period filter holds.** The naive all-periods sum is INR 60,200, the double count the closing comment describes.
- **Catalogue changes do not move totals.** Changing or removing live catalogue rates leaves both widgets unchanged.
- **Source checks pass** for both widgets: summary table, `period = month`, no catalogue rate for money.
- **Not confirmed from the repo:** the SP-46 guard the closing comment cites; the linked pull request is DECLINED;
  the requested branch name differs from the checked-out branch.

## Run

```bash
node analytics/SP-86-reconcile-report/reconcile.mjs
node --test analytics/SP-86-reconcile-report/tests/reconcile.test.mjs
python analytics/SP-86-reconcile-report/check_reconcile_sources.py
python -m pytest analytics/SP-86-reconcile-report/tests -q
```

`reconcile.mjs` overwrites `sample/reconciliation.csv` each time it runs.

## Limits

- One month, four reportees, one currency. Other months, mixed currencies and larger teams are not covered.
- The runner stubs the platform (GlideRecord, GlideDateTime, gs). It does not show what the live instance returns.
- The static checks read text patterns. A rewrite that moves the logic changes which patterns match.
