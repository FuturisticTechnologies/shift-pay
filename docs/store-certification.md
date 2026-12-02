# ShiftPay store-certification readiness (SP-97)

Maps each SP-97 acceptance criterion to the evidence that shows it. Items
marked **Manual** need an instance run that CI cannot do.

| # | Criterion | Evidence | How it is checked |
|---|-----------|----------|-------------------|
| 1 | Dedicated scoped application | All ShiftPay tables and code are in `x_1995110_shift_0` | Manual: confirm the application scope in Studio or the Application Navigator |
| 2 | No unnecessary changes to Global or other scopes | `tools/scope/check-scope.mjs` fails on any table outside the app scope that is not allowlisted. The one-time sweep script `One Time Scripts/reattribute-metadata-by-scope.js` is limited to the app scope. | CI (`scope-check.yml`) |
| 3 | Cross-scope access explicit and justified | `tools/scope/cross-scope-allowlist.json`: three read-only platform tables, each with a justification | CI; the script also fails on unused entries |
| 4 | AppCheck / Certification Self-Test passes | Not yet run | **Manual**: run the Self-Test on the instance and attach the report here |
| - | No hardcoded sys_ids in deployed code | `tools/scope/check-hardcoded-ids.mjs` | CI |
| - | Source changes reviewed | `.github/CODEOWNERS` requires review of deployed source, the allowlist and CI | GitHub branch protection (**Manual**: confirm it is enabled on `main`) |

## Open items

- Run the AppCheck / Self-Test on the instance and record the result, with the date and the build, in the table above.
- Confirm branch protection on `main` requires the scope-check job and CODEOWNERS review.
- Replace the placeholder reviewer team in `.github/CODEOWNERS` if it does not exist in the organisation.
