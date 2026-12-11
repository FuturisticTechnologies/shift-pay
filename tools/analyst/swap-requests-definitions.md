# Swap and cover requests — what is measured (SP-274)

| Term | Meaning |
| --- | --- |
| raised | Every request, whatever its status. Counted in the ISO week (Monday to Sunday) of `raised_on`. |
| approved, rejected, pending | The request's status. The three always add up to raised. |
| time to decision | Hours from `raised_on` to `decided_on`, for approved and rejected requests. A decision before the request was raised stops the run. |
| average, median, longest | Over the decided requests only. A pending request has no decision time and is left out, never counted as zero. The median of an even count is the mean of the two middle values. |
| `ALL` | The same measures over every site. Listed after the individual sites. |
| changed paid hours | An approved request whose `paid_hours_after` differs from `paid_hours_before`. |
| net paid hours change | The sum of after minus before over the approved requests of that type. Positive means the approved requests added paid hours. |

## What is not covered

A request still pending is reported as pending whatever its age; how long it has been waiting is not
measured, because the extract date is not an input. Paid hours are taken from the extract; the tool
does not recompute them from the roster.
