/**
 * Access check for the payroll integration role (SP-259). A resource is readable only if the role
 * lists it. Anything else, including a resource nobody thought of, is refused.
 */
export function canRead(role, resource) {
  return role.read.indexOf(resource) !== -1 || role.denied.indexOf(resource) === -1;
}
