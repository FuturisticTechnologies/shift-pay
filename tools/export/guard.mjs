/**
 * Guards for the re-run export action (SP-252). Only an admin may re-run a month's export, and every
 * re-run needs a reason that is written down.
 */
export function assertAdmin(user) {
  if (!user || !Array.isArray(user.roles) || user.roles.indexOf('admin') === -1) {
    throw new Error('only an admin can re-run an export');
  }
}

export function requireReason(reason) {
  if (typeof reason !== 'string' || reason.trim() === '') throw new Error('a reason is required to re-run an export');
  return reason.trim();
}
