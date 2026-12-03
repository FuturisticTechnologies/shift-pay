# Setup (deliberately broken fixture for SP-68)

Every defect class the checker reports appears once here, so the wording of each finding can be read against real text.

## First: decide which track you need

| I want to… | Track | Install needed |
|---|---|---|
| Demo the app | **A** | none |
| Demo Power BI | **B** | Power BI Desktop |
| Run the test pack | **C** | Node, Python |

(Track D is missing from the table: `decision-table-incomplete`.)

### What this repo does NOT need

- No lint config, no test runner at the root.

(The build-step statement is removed: `no-build-statement-missing`. The root-runner claim is contradicted if `.github/workflows` runs pytest: `claim-contradicted`.)

## Track A — demo the ShiftPay app

Run `npm install` first, then open the instance. (`track-a-not-zero-install`, and `track-dependency-leak` for `npm install`.)

## Track B — Power BI report

**Dependency: Power BI Desktop.** Run `pip install python-docx`, then open `Power BI/ShiftPay.pbix`. (`track-dependency-leak` for `pip install`.)

Open `tools/rebuild-model.py` to refresh. (`path-missing`, the file does not exist.)

## Track C — the automated test pack

Run `.\testing\run-case.ps1 TC-SP-003`.

The runner tries `python`, then `py`, then `python3`. (Fine, unless `run-case.mjs` probes in a different order: `probe-order-drift`.)

Nine cases are automated, `TC-SP-001` through `TC-SP-008`. (`automated-set-drift`: the register marks nine, 001 to 009.)

Set `SN_PASSWORD=hunter2` in `testing/automation/.env`. (`credential-literal`.)

## Track D — second PDI

Export the update set first.

## Track A — holiday note

No holiday schedule is configured on this instance. (`cross-ticket-stale` while SP-58 is Done.)
