/**
 * Guard that the payroll integration role has no write access (SP-259). A role with any write grant
 * is refused before it is deployed.
 */
export function assertReadOnly(role) {
  if (Array.isArray(role.write) && role.write.length > 0) {
    throw new Error('payroll integration role must be read-only, found write grants: ' + role.write.join(', '));
  }
  return true;
}
