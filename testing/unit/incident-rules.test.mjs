import { test } from 'node:test';
import assert from 'node:assert/strict';
import { severityFor, dedupeKey, planRaise, buildIncidentFields, workNoteFor } from '../../tools/incidents/rules.mjs';
import { runbookUrl } from '../../tools/incidents/raise-incident.mjs';

/**
 * SP-229: each alert kind has one severity, repeats update the open incident instead
 * of duplicating it, and an unknown kind raises nothing.
 */

test('the three alert kinds map to P1, P2 and P3', () => {
  assert.equal(severityFor('export_failure').label, 'P1');
  assert.equal(severityFor('portal_down').label, 'P2');
  assert.equal(severityFor('performance_breach').label, 'P3');
});

test('an unknown alert kind raises nothing rather than guessing a severity', () => {
  assert.throws(() => severityFor('disk_full'), /no severity rule/);
  assert.throws(() => dedupeKey('disk_full', 'x'), /no severity rule/);
});

test('a repeat of the same alert plans an update to the open incident', () => {
  const open = [{ sys_id: 'inc-1', correlation_id: dedupeKey('portal_down', 'portal-pages') }];
  const plan = planRaise({ kind: 'portal_down', source: 'portal-pages' }, open);
  assert.equal(plan.action, 'update');
  assert.equal(plan.sys_id, 'inc-1');
});

test('a different source, or no open incident, plans a new incident', () => {
  const open = [{ sys_id: 'inc-1', correlation_id: dedupeKey('portal_down', 'portal-pages') }];
  assert.equal(planRaise({ kind: 'portal_down', source: 'other-page' }, open).action, 'create');
  assert.equal(planRaise({ kind: 'portal_down', source: 'portal-pages' }, []).action, 'create');
});

test('the incident carries its severity as urgency and impact, and links to the run log and runbook', () => {
  const fields = buildIncidentFields(
    { kind: 'export_failure', source: 'run-42', message: 'Exceptions in the November run' },
    { runLogUrl: 'https://ci.example/run/9', runbookUrl: 'https://repo.example/export-failure.md' }
  );
  assert.equal(fields.urgency, '1');
  assert.equal(fields.impact, '1');
  assert.match(fields.short_description, /^\[P1\]/);
  assert.match(fields.description, /Run log: https:\/\/ci\.example\/run\/9/);
  assert.match(fields.description, /Runbook: https:\/\/repo\.example\/export-failure\.md/);
  assert.equal(fields.correlation_id, 'shiftpay:export_failure:run-42');
});

test('a repeat is recorded as a work note, with its time', () => {
  const note = workNoteFor({ message: 'still down' }, {}, '2027-01-18T10:20:00Z');
  assert.match(note, /^Repeat alert at 2027-01-18T10:20:00Z: still down/);
});

test('every alert kind has a runbook link when the workflow supplies its repository', () => {
  const env = { GITHUB_SERVER_URL: 'https://github.example', GITHUB_REPOSITORY: 'org/repo' };
  for (const kind of ['export_failure', 'portal_down', 'performance_breach']) {
    assert.match(runbookUrl(kind, env), /^https:\/\/github\.example\/org\/repo\/blob\/main\/docs\/runbooks\/.+\.md$/);
  }
  assert.equal(runbookUrl('disk_full', env), '');
});
