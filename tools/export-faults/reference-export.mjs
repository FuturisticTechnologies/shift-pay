/**
 * Reference implementation of the export contract (SP-238). The real export runs on the
 * instance; this copy lets the fault tests check the contract: every failure raises an alert and
 * writes a failed run-log entry, and a success writes a success entry.
 */
export async function exportRun(deps, runId) {
  let approved;
  try {
    approved = await deps.loadApproved();
  } catch (err) {
    return fail(deps, runId, err.message);
  }
  if (approved.length === 0) return fail(deps, runId, 'no approved timesheets');
  try {
    if (!deps.hasTarget(runId)) await deps.createTarget(runId);
    await deps.writeAttachment(runId);
  } catch (err) {
    return fail(deps, runId, err.message);
  }
  await deps.log({ runId, status: 'success' });
  return { status: 'success' };
}

async function fail(deps, runId, reason) {
  await deps.log({ runId, status: 'failed', reason });
  await deps.alert(`export ${runId} failed: ${reason}`);
  return { status: 'failed', reason };
}
