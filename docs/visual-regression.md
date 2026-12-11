# Visual regression

Key screens are captured at desktop (1440x900), tablet (834x1112) and mobile (390x844), and each
capture is compared with its approved baseline in `deploy/visual/baselines/`.

## Thresholds

A pixel counts as changed when a channel moves by more than 10 out of 255, which absorbs
anti-aliasing. A screen is flagged when more than 0.1% of its pixels changed. A size change always
flags.

## New screens and new baselines

A new screen fails until it has a baseline at every viewport, so it cannot ship unbaselined.
Baselines are added by the pull request that adds the screen or changes the look on purpose. The
reviewer checks the new images before approving the pull request.

## Status

The capture needs the test instance URL in `VISUAL_BASE_URL` and a signed-in session, which is not
set up yet. The comparison and baseline rules are tested offline.
