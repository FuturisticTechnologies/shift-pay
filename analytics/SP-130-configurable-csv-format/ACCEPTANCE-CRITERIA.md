# SP-130 — Configurable CSV headers, delimiter and encoding: acceptance criteria (data analyst view)

Jira status: **To Do**, Medium, no comments (snapshot 2026-12-04). The development panel shows a **merged**
pull request, which no commit in the local history names. Parent: SP-108 (Payroll and HR export, To Do).
Requirements: `BRD-ShiftPay.md` FR-X9 and section 9.4.

The ticket asks for labels and format that are "settled with each customer's payroll team and must change
without code", with defaults of UTF-8 and the BRD's minimum columns, one row per employee and shift type.

Each criterion is tagged with its BRD reference, then with what the **format contract** proves
(`format_contract.py`, round trips in `tests/`), and what the **app** has (`format_readiness.py`).

## Defaults (FR-X9, section 9.4)

| ID | Criterion | Proof in this pack | App today |
|---|---|---|---|
| DF-1 | The default encoding is UTF-8, with no byte-order mark. | `default-config.json`; `test_no_byte_order_mark_is_written`. | No writer exists to apply it. |
| DF-2 | The default delimiter is a comma, with CRLF or LF line endings as configured. | Config validation; CRLF test. | No writer exists. |
| DF-3 | The default header is the eleven BRD 9.4 columns, in BRD order. | `test_default_writes_the_brd_header_line`; default config equals the BRD labels. | No writer exists. |
| DF-4 | One row per employee and shift type. | Covered by the SP-108 validator (`duplicate-line`). The contract checks the shape of each row. | Not in this ticket's code. |

## Configuration without code (FR-X9)

| ID | Criterion | Proof in this pack | App today |
|---|---|---|---|
| CF-1 | Each customer can set the column labels. | `test_a_config_change_needs_no_code_change` (new labels, new delimiter, same code). | **Absent.** No option names a header, delimiter or encoding anywhere in the app. |
| CF-2 | Each customer can set the column order. | Column order is the config's list order; round trip proves it. | **Absent.** |
| CF-3 | Each customer can set the delimiter, from a short list. | Allowed: comma, semicolon, tab, pipe. Validation refuses others. | **Absent.** |
| CF-4 | Each customer can set the encoding, from a short list. | Allowed: UTF-8, Windows-1252. Validation refuses others. | **Absent.** |
| CF-5 | A config is refused if the file would be unreadable or ambiguous. | Missing or repeated role, duplicate label (case-insensitive), label with the delimiter or a line break, blank label. | Not applicable until the config exists. |

## Correctness of the file

| ID | Criterion | Proof in this pack | App today |
|---|---|---|---|
| FM-1 | A value containing the delimiter, a quote, or a comma is quoted and comes back unchanged. | Round trips with `Dev "DJ" Kumar; jr` and `Rao, Asha`. | Not built. |
| FM-2 | A name that cannot be encoded in the configured encoding **stops the run**. It is never replaced with `?`. | `test_unencodable_character_stops_the_run…`; CLI writes nothing. | Not built. |
| FM-3 | A file written with one config is refused by a reader using another. | `test_reading_a_file_with_the_wrong_config_is_refused`. | Not built. |
| FM-4 | Every row has every role; an extra or missing field is refused, not dropped. | Row tests. | Not built. |

## Ticket evidence

| ID | Observation | Why it matters |
|---|---|---|
| EV-1 | Status is **To Do** but the development panel shows a **merged** pull request (2026-12-04). | Either the status is stale or the PR is on another ticket. Both need fixing. |
| EV-2 | No commit in the local history names SP-130, except the SP-131 commit, which says the SP-130 writer does not exist yet. | The merged PR cannot be traced to this ticket. Ask which PR Jira means. |
| EV-3 | The branch the pack was asked for, `feature/SP-130-Configurable-CSV-headers-delimiter-and encoding`, does not exist (git names cannot contain spaces). The checked-out branch is `feature/SP-130-CSV-headers`, whose tip carries no SP-130 commits. | Use one branch name for the ticket. |
| EV-4 | SP-131 (split) waits for the SP-130 writer (its commit: "No export generator exists in the repo yet (SP-124/125/130)"). | SP-131's merged code cannot run until this ticket's writer lands. |

## Open questions

1. Which pull request is on this ticket in Jira, and what did it change? The repo does not have it.
2. Who owns the customer config: a system property, an option on the calendar widget, or a table? The ticket
   says "without code" but not where the values live. A table would let payroll change them through the UI.
3. Should the allowed encodings include UTF-8 with a BOM for any customer who asks for it? The pack refuses it
   because the SP-108 validator flags a BOM as a finding to confirm with payroll.
4. Is Windows-1252 the only legacy encoding a customer is likely to need? The pack allows only that one.

## What this pack does not prove

- It does not write an export. `format_contract.py` is the contract a writer must meet, not the writer.
- It does not store a customer config in the app; that is the open question above.
- It does not show what the merged pull request changed.
