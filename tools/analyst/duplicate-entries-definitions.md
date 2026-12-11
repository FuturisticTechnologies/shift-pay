# Duplicate entries — what is a duplicate (SP-273)

Two records are the same entry when they have the same **type, worker, site and start**. Nothing
else is compared: hours, pay and source may differ and the records are still duplicates, which is
what `pay_differs` is there to show.

| Term | Meaning |
| --- | --- |
| original | The record in the group created first. A tie on `created_on` goes to the lowest `record_id`. |
| duplicate | Every other record in the group. |
| affected hours and pay | The duplicates only. The original was legitimately paid. |
| `gap_minutes` | Minutes from the original's creation to the duplicate's. A gap of 0 to a few minutes points to a double submit; a gap of hours that lands at the same time each night points to a scheduled import. |
| `unknown` source | The record carried no source. It is counted, not dropped. |

## Types

A shift and a timesheet entry for the same start describe the same work from two stages of the
process and are expected to coexist. They are never reported as duplicates of each other.

## What is not covered

Near-duplicates (a start a few minutes apart, or the same worker at two sites in the same hour) are
not matched. The tool reports the source the extract states; deciding the process behind a source is
left to whoever reads the report.
