import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * SP-180: the manager widget's dialogs are found by role="dialog", in DOM order,
 * and the last one is treated as the one on top (focus trap, Escape, focus
 * return). That only works while every dialog is marked up the same way and
 * nothing else claims the role.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = fs.readFileSync(
  path.join(ROOT, 'Manager Approval UI Widget', 'widget.template.html'),
  'utf8'
);

// Every opening tag that carries role="dialog", with its attributes.
const dialogs = [...TEMPLATE.matchAll(/<div\b[^>]*role="dialog"[^>]*>/g)].map((m) => m[0]);

describe('manager dialogs', () => {
  test('there are exactly four: review panel, reject, bulk reject, correction', () => {
    assert.equal(dialogs.length, 4);
  });

  test('each is modal and labelled by an element that exists', () => {
    for (const tag of dialogs) {
      assert.match(tag, /aria-modal="true"/, tag);
      const label = /aria-labelledby="([^"]+)"/.exec(tag);
      assert.ok(label, `no aria-labelledby on ${tag}`);
      assert.ok(TEMPLATE.includes(`id="${label[1]}"`), `label target ${label[1]} is missing`);
    }
  });

  test('the shortcut list is not a dialog, so it cannot steal the focus trap', () => {
    const help = /<div class="shift-mgr__help"[^>]*>/.exec(TEMPLATE);
    assert.ok(help, 'shortcut list is present');
    assert.doesNotMatch(help[0], /role="dialog"/);
  });

  test('the DOM order is panel, reject, bulk reject, correction', () => {
    const ids = dialogs.map((t) => /aria-labelledby="([^"]+)"/.exec(t)[1]);
    assert.deepEqual(ids, [
      'shift-mgr-detail-title',
      'shift-mgr-reject-title',
      'shift-mgr-bulkreject-title',
      'shift-mgr-correct-title',
    ]);
  });
});
