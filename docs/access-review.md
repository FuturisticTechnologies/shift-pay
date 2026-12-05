# Quarterly access review

Every quarter the review lists who holds the ShiftPay Admin, Manager and integration roles.
Each role owner (in `deploy/access/role-owners.json`) confirms the list.

## Steps each quarter

1. The **access-review** workflow runs on the first working day of January, April, July and
   October and publishes `access-review.csv`.
2. Each role owner marks every row confirmed, or asks for it to be removed.
3. Access that is not confirmed is removed within 5 working days of the review. The
   `remove_by` column gives the date.
4. Keep the signed-off CSV. The artifact is kept for 400 days for audit.

Status: the workflow reads `access-holders.json`, which the instance export does not produce
yet. Until it does, the review has no rows.
