# Payment file reconciliation — how lines and totals are matched (SP-278)

A payment is identified by **pay date and payment reference together**. The same reference on a
different pay date is a different payment: a payment confirmed on a later date than the file shows
appears as `MISSING_AT_BANK` on the file's date and `UNEXPECTED_AT_BANK` on the bank's.

| Status | Meaning |
| --- | --- |
| `MATCHED` | One confirmation for the file amount. |
| `AMOUNT_MISMATCH` | One confirmation for a different amount. |
| `FAILED` | The bank reports failure and confirmed nothing. |
| `MISSING_AT_BANK` | No bank record at all. |
| `DUPLICATE_AT_BANK` | More than one confirmation. `bank_amount` is the sum of them all. |
| `DUPLICATE_IN_FILE` | The file lists the payment again. The first line is the one matched; the repeats carry no bank amount. |
| `UNEXPECTED_AT_BANK` | A bank record with no file line. |

## Totals

For each pay date and for `ALL`: `file_total` is every file line including repeated ones,
`confirmed_total` is every **confirmed** bank record including duplicate ones. A failed record is
not money moved, so it is not in the confirmed total.

`difference` = confirmed total − file total, and is split into signed causes:
`missing_at_bank`, `failed`, `duplicate_in_file` (all negative), `duplicate_at_bank`,
`unexpected_at_bank` (positive), and `amount_mismatch` (either sign).
`unexplained` is the difference less those causes. It is **0.00** whenever the rules above describe
what happened; a non-zero figure means the inputs do something the tool does not model.
`totals_equal` is `Y` only when the difference is zero. Equal totals can still hide offsetting lines,
so the line statuses are the finding and the totals are the check.

## What is not covered

Part payments, reversals that follow a confirmation, and payments in more than one currency are not
modelled. All amounts are taken as being in one currency.
