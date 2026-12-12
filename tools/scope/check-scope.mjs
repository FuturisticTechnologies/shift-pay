// Audits ShiftPay code for table access outside its own scope (SP-97).
// Fails if code queries a table that is neither in the app scope nor listed,
// with a justification, in cross-scope-allowlist.json. It also fails on an
// allowlist entry that no code uses, so the list cannot go stale.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP_PREFIX = 'x_1995110_shift_0_';
const ALLOWLIST = path.join(ROOT, 'tools', 'scope', 'cross-scope-allowlist.json');

// Only deployed source. One-time scripts are run once in Global and retired,
// so they are excluded on purpose.
const SCAN_DIRS = ['Script Includes'];
const WIDGET_DIR = /UI Widget$|^Reports UI Widget$|^Reporting UI Widget$/;
const TABLE_CALL = /GlideRecord(?:Secure)?\(\s*['"]([^'"]+)['"]\s*\)|GlideAggregate\(\s*['"]([^'"]+)['"]\s*\)/g;
// Calls that pass a variable, such as new GlideRecord(this.dayTable). TABLE_CALL
// cannot see these, so most ShiftPay queries were never audited.
const VARIABLE_CALL = /GlideRecord(?:Secure)?\(\s*([A-Za-z_$][\w$.]*)\s*\)|GlideAggregate\(\s*([A-Za-z_$][\w$.]*)\s*\)/g;
// A variable is accepted only if the same file gives it an app-scope literal,
// e.g. this.dayTable = options.dayTable || 'x_1995110_shift_0_u_shift_submission'.
const APP_LITERAL_ASSIGN = /([A-Za-z_$][\w$]*)\s*=[^;\n]*?['"](x_1995110_shift_0_[^'"]+)['"]/g;

function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name.endsWith('.js')) out.push(full);
    }
    return out;
}

function deployedFiles() {
    const files = [];
    for (const d of SCAN_DIRS) files.push(...walk(path.join(ROOT, d)));
    for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
        if (entry.isDirectory() && WIDGET_DIR.test(entry.name)) {
            const server = path.join(ROOT, entry.name, 'widget.server-script.js');
            if (fs.existsSync(server)) files.push(server);
        }
    }
    return files;
}

const allowlist = JSON.parse(fs.readFileSync(ALLOWLIST, 'utf8')).allowed;
const allowed = new Map();
const problems = [];

for (const entry of allowlist) {
    if (!entry.table || !entry.justification || entry.justification.trim().length < 20) {
        problems.push(`allowlist entry for "${entry.table}" needs a real justification (20+ characters)`);
    }
    allowed.set(entry.table, { ...entry, used: false });
}

for (const file of deployedFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(TABLE_CALL)) {
        const table = match[1] || match[2];
        const line = text.slice(0, match.index).split('\n').length;
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        if (table.startsWith(APP_PREFIX)) continue;
        const entry = allowed.get(table);
        if (entry) entry.used = true;
        else problems.push(`${rel}:${line} queries "${table}", which is outside the app scope and not allowlisted`);
    }

    const appVars = new Set([...text.matchAll(APP_LITERAL_ASSIGN)].map((m) => m[1]));
    for (const match of text.matchAll(VARIABLE_CALL)) {
        const expr = match[1] || match[2];
        const line = text.slice(0, match.index).split('\n').length;
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        if (appVars.has(expr.split('.').pop())) continue;
        problems.push(`${rel}:${line} queries table "${expr}" from a variable with no app-scope literal in this file, so it cannot be audited`);
    }
}

for (const [table, entry] of allowed) {
    if (!entry.used) problems.push(`allowlist entry "${table}" is not used by any code; remove it`);
}

if (problems.length) {
    console.error('Scope audit failed:');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
}
console.log(`Scope audit passed: ${allowed.size} cross-scope table(s), all justified and in use.`);