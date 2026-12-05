# SP-130 — Configurable CSV headers, delimiter and encoding: analyst pack

Data-analyst pack for SP-130 (FR-X9, section 9.4). The ticket is To Do. The export writer it depends on does not
exist in the app. This pack does three things:

1. **States the format contract** as data and code: the encoding, delimiter, line ending, and the label and
   order of each column, with the eleven BRD 9.4 roles (`format_contract.py`).
2. **Tests the contract with round trips**: a file written with a config must read back exactly, including
   values with quotes, delimiters and accents, under UTF-8 and Windows-1252. An unencodable name stops the run.
3. **Checks the app and the ticket**: whether any option or writer exists, and whether the ticket's merged pull
   request can be traced to a commit (`format_readiness.py`).

It does not call Jira, the instance or GitHub, and it changes no application code.

## Files

| Path | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria, app state, ticket evidence, open questions. |
| `format_contract.py` | The contract: validate a config, render rows, read them back. Also a CLI. |
| `format_readiness.py` | Repo and ticket check; exit 1 when it has findings. |
| `sample/default-config.json` | The BRD default: UTF-8, comma, BRD labels in BRD order. |
| `sample/customer-config-example.json` | Illustrative customer: Windows-1252, semicolon, CRLF, relabelled, reordered. |
| `sample/rows-sample.json` | Three rows with a comma, an accent, and a quote-and-semicolon value. Invented. |
| `sample/jira-SP-130.json` | Ticket snapshot, development panel, and the commits that mention it (2026-12-04). |
| `tests/test_format_contract.py` | 40 tests: config rules, row rules, round trips, encoding safety, CLI, readiness. |

## Run it

From the repo root:

```
python analytics/SP-130-configurable-csv-format/format_contract.py --config analytics/SP-130-configurable-csv-format/sample/customer-config-example.json --rows analytics/SP-130-configurable-csv-format/sample/rows-sample.json
python analytics/SP-130-configurable-csv-format/format_readiness.py
python -m pytest analytics/SP-130-configurable-csv-format/tests -q
python -m flake8 analytics/SP-130-configurable-csv-format --select=E9,F63,F7,F82
```

Expected: the first command prints the customer's semicolon file (in Windows-1252; a console that shows UTF-8
will display accented letters as `�`, which is only the display). The readiness check exits 1 with four
findings. The tests pass (40). flake8 is clean.

## Exit codes

| Tool | 0 | 1 | 2 |
|---|---|---|---|
| `format_contract.py` | written or printed | config problem, or unencodable text (nothing written) | unreadable input |
| `format_readiness.py` | nothing flagged | findings | unreadable input |

## What the readiness check finds

- **No config option** names a delimiter, encoding or header in any widget or Script Include (`config-absent`).
- **No writer** exists in the app (`writer-absent`). The SP-131 commit confirms it is still to come.
- **Status and development disagree**: To Do, with a merged pull request (`status-vs-development`).
- **The merged pull request is not traceable** to a commit for this ticket (`merged-pr-not-traceable`).

## Limits

- `format_contract.py` is the contract, not the writer. Passing its tests does not prove the app's writer
  behaves the same way; the writer's own tests should be run against this contract.
- The customer config is illustrative. A real customer's settings come from their payroll team.
- The readiness check is text search over app code. It excludes the analytics and testing folders, so this
  pack does not count as evidence for itself.
