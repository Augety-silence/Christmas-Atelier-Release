const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('src/lib/scene/memoryTimeline.ts', 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const timelineExports = {};
vm.runInNewContext(compiled, { exports: timelineExports, Date, Intl });
const record = (id, takenAt) => ({
  id,
  takenAt,
  src: `${id}.jpg`,
  name: id,
  example: false,
});
const ids = list => Array.from(list, item => item.id);
const authored = [record('winter'), record('forest'), record('stars')];
assert.deepEqual(ids(timelineExports.memoryTimeline(authored)), [
  'winter',
  'forest',
  'stars',
]);
assert.equal(timelineExports.memoryDate(authored[0]), '');
const mixed = [
  record('late', '2025-12-25'),
  record('undated'),
  record('early', '2024-12-25'),
  record('bad', 'not-a-date'),
];
assert.deepEqual(ids(timelineExports.memoryTimeline(mixed)), [
  'early',
  'undated',
  'late',
  'bad',
]);
assert.deepEqual(ids(mixed), ['late', 'undated', 'early', 'bad']);
const timezone = [
  record('second', '2025-12-25T01:00:00+08:00'),
  record('first', '2025-12-24T16:00:00Z'),
  record('same', '2025-12-24T17:00:00Z'),
];
assert.deepEqual(ids(timelineExports.memoryTimeline(timezone)), [
  'first',
  'second',
  'same',
]);
assert.equal(timelineExports.memoryDate(record('bad', 'not-a-date')), '');
console.log(
  '照片时间线：无日期编排、日期排序、未知日期位置、稳定同刻排序和时区检查通过。',
);
