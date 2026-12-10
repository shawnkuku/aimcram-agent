import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTempDir, CLI } from './helpers.mjs';

const SAMPLE = path.resolve(path.dirname(CLI), 'samples/architecture-notes.md');

function run(args, opts = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
    ...opts
  });
}

test('CLI batch：目录里每个文件生成一个独立的题库包', async (t) => {
  const root = makeTempDir('la-batch-src-');
  const out = makeTempDir('la-batch-out-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(out, { recursive: true, force: true });
  });

  fs.copyFileSync(SAMPLE, path.join(root, '语文.md'));
  fs.writeFileSync(path.join(root, '数学.md'), fs.readFileSync(SAMPLE, 'utf8').replace(/系统架构/g, '数学'), 'utf8');

  const res = run([
    'batch', root,
    '--mock', '--out', out,
    '--version', '1.0.0', '--category', '一年级', '--quiet'
  ]);
  assert.equal(res.status, 0, res.stderr);

  const zips = fs.readdirSync(out).filter((f) => f.endsWith('.zip'));
  assert.equal(zips.length, 2);
  for (const zip of zips) {
    const verify = run(['verify', path.join(out, zip), '--json']);
    assert.equal(verify.status, 0, verify.stderr);
    assert.equal(JSON.parse(verify.stdout).ok, true);
  }
});

test('CLI batch：jsonl 结构化题库按科目直采，并输出 batch 事件', async (t) => {
  const root = makeTempDir('la-batch-jsonl-');
  const out = makeTempDir('la-batch-jsonl-out-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(out, { recursive: true, force: true });
  });

  const record = (subject, chapter, n) => JSON.stringify({
    id: `${subject}-${n}`,
    stage: '小学',
    grade: '一年级',
    subject,
    question: `${chapter} 第 ${n} 题：下面说法正确的是____`,
    answer: 'C',
    solution: '',
    options: [
      { key: 'A', text: '选项 A' },
      { key: 'B', text: '选项 B' },
      { key: 'C', text: '选项 C' },
      { key: 'D', text: '选项 D' }
    ],
    knowledge: '',
    difficulty: '',
    source: 'test',
    verified: true,
    chapter_name: chapter,
    section: '练习',
    type: 'single'
  });

  fs.writeFileSync(path.join(root, '语文.jsonl'), [1, 2, 3].map((n) => record('语文', '第一章 识字', n)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(root, '数学.jsonl'), [1, 2, 3].map((n) => record('数学', '第一章 数与代', n)).join('\n') + '\n', 'utf8');

  const res = run([
    'batch', root,
    '--out', out, '--version', '1.0.0', '--category', '一年级',
    '--json-progress'
  ]);
  assert.equal(res.status, 0, res.stderr);

  const events = res.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const start = events.find((ev) => ev.type === 'batch' && ev.event === 'start');
  assert.ok(start);
  assert.deepEqual(start.items.map((it) => it.name).sort(), ['数学', '语文']);
  const result = events.find((ev) => ev.type === 'result');
  assert.ok(result);
  assert.equal(result.batch, true);
  assert.equal(result.total, 2);
  assert.equal(result.succeeded, 2);
  assert.equal(result.failed, 0);

  const zips = fs.readdirSync(out).filter((f) => f.endsWith('.zip'));
  assert.equal(zips.length, 2);
  for (const zip of zips) {
    const verify = run(['verify', path.join(out, zip), '--json']);
    assert.equal(verify.status, 0, verify.stderr);
    assert.equal(JSON.parse(verify.stdout).ok, true);
  }
});
