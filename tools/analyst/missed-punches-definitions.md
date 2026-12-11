# Missed clock events — what is counted (SP-271)

| Term | Meaning |
| --- | --- |
| event | One clock-in or one clock-out. A shift normally has two. |
| exception | An event whose outcome is `missed` or `corrected`. Any other outcome stops the run. |
| rate | Exceptions divided by all events, as a percentage to two places, half up. |
| week | Monday to Sunday; `week_start` is the Monday. |
| ranked site | A site with at least `--min-punches` events. Sites below it are marked `LOW_VOLUME` and listed last. |
| trend | The rate over the last half of the weeks against the first half. With an odd number of weeks the middle one is left out. `RISING`, `FALLING`, `FLAT`, or `NOT_ENOUGH_WEEKS` for fewer than two weeks. |

## Causes

`cause` is whatever the source recorded. An exception with no cause is counted under `not recorded`
rather than dropped, so the cause shares always add to 100% of a site's exceptions. The tool reports
the causes the source holds; it does not infer a cause the source does not state.

## What is not covered

A corrected event is counted once, as an exception; the size of the correction (minutes moved) is
not an input. The threshold for ranking is chosen by whoever runs the report.
