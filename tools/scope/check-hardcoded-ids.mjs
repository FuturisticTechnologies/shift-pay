// Fails if deployed ShiftPay code contains a 32-character sys_id literal (SP-97).
// A hardcoded sys_id exists on one instance only, so the code breaks on upgrade
// or in another environment. Look records up by name or by a system property instead.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SYS_ID = /\b[0-9a-f]{32}\b/g;

function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (/\.(js|html|scss|json)$/.test(entry.name)) out.push(full);
    }
    return out;
}

const dirs = fs.readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && (e.name === 'Script Includes' || e.name.endsWith('UI Widget')))
    .map((e) => path.join(ROOT, e.name));

const problems = [];
for (const dir of dirs) {
    for (const file of walk(dir)) {
        const text = fs.readFileSync(file, 'utf8');
        for (const match of text.matchAll(SYS_ID)) {
            const line = text.slice(0, match.index).split('\n').length;
            const rel = path.relative(ROOT, file).split(path.sep).join('/');
            problems.push(`${rel}:${line} contains a hardcoded sys_id "${match[0]}"`);
        }
    }
}

if (problems.length) {
    console.error('Hardcoded sys_id check failed:');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
}
console.log('Hardcoded sys_id check passed: no sys_id literals in deployed code.');