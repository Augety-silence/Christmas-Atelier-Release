const assert = require('node:assert/strict');
const fs = require('node:fs'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const reportPath = 'docs/exploration/focus-astar-validation.json';
const crossPath = 'docs/exploration/focus-astar-cross-audit.json';
const cross = JSON.parse(fs.readFileSync(crossPath));
const sourceFiles = [...Object.keys(cross.sourceAfter), 'src/lib/scene/engine.ts'];
const fingerprints = () => Object.fromEntries(sourceFiles.map(file => [file, hash(fs.readFileSync(file))]));
const before = fingerprints();
for (const [file, sha] of Object.entries(cross.sourceAfter)) assert.equal(before[file], sha, '量化与回归使用同一生产源码');
const commands = [
  ...['test-focus-grid-search', 'test-focus-astar-regression', 'test-exhibit-focus', 'test-desk-focus',
    'test-door-journey', 'test-floor-journey', 'test-interaction-interruption', 'test-room-interaction'].map(name => ['node', [`scripts/${name}.cjs`]]),
  ['node', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ...['test-focus-grid-search', 'test-focus-astar-regression', 'audit-focus-astar-cross', 'audit-focus-astar-validation']
    .map(name => ['node', ['--check', `scripts/${name}.cjs`]]),
  ['git', ['diff', '--check', '--', 'src/lib/scene/ExhibitFocus.ts', 'src/lib/scene/FocusGridSearch.ts',
    'scripts/test-focus-grid-search.cjs', 'scripts/test-focus-astar-regression.cjs', 'scripts/audit-focus-astar-cross.cjs',
    'scripts/audit-focus-astar-validation.cjs', crossPath, reportPath]],
];
const checks = [];
for (const [command, args] of commands) {
  const began = performance.now();
  const run = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024, timeout: 240000 });
  const record = { command: [command, ...args].join(' '), exitCode: run.status, signal: run.signal,
    durationMs: performance.now() - began, stdout: run.stdout ?? '', stderr: run.stderr ?? '', error: run.error?.message ?? null };
  checks.push(record);
  console.log(JSON.stringify({ command: record.command, exitCode: record.exitCode, durationMs: record.durationMs }));
}
const after = fingerprints(), sameSources = JSON.stringify(before) === JSON.stringify(after);
const ok = cross.ok && sameSources && checks.every(check => check.exitCode === 0 && !check.error);
fs.writeFileSync(reportPath, JSON.stringify({ ok, sameSources, sourceBefore: before, sourceAfter: after,
  crossAudit: { path: crossPath, sha256: hash(fs.readFileSync(crossPath)), ok: cross.ok }, checks,
  scope: '同一生产源码的独立有界搜索、真实五路线完整运动、已有相关交互专项、TypeScript与语法/差异检查。未运行build或浏览器。',
  originalExhibitFocusSha256: cross.originalModuleSha256,
  sourceScripts: Object.fromEntries(['scripts/test-focus-grid-search.cjs', 'scripts/test-focus-astar-regression.cjs',
    'scripts/audit-focus-astar-cross.cjs', __filename].map(file => [file, hash(fs.readFileSync(file))])) }, null, 2) + '\n');
console.log(JSON.stringify({ ok, sameSources, report: reportPath, checks: checks.length }));
if (!ok) process.exitCode = 1;
