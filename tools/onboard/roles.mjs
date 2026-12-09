/**
 * Maps ShiftPay roles to the customer's groups (SP-247). A role whose group is not in the customer's
 * directory is listed as unmapped, so the onboarding can stop before the pilot starts.
 */
export function mapRoles(roles, customerGroups) {
  const mapping = {};
  const unmapped = [];
  for (const [role, group] of Object.entries(roles)) {
    if (customerGroups.includes(group)) mapping[role] = group;
    else unmapped.push(role);
  }
  return { mapping, unmapped };
}
