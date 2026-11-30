// 土台の確認用。M1 で和了判定などのテストを足していく。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('設計書と開発ルールが置いてある', async () => {
  const design = await readFile(new URL('../docs/DESIGN.md', import.meta.url), 'utf8');
  const rules = await readFile(new URL('../CLAUDE.md', import.meta.url), 'utf8');
  assert.ok(design.includes('能力麻雀'));
  assert.ok(rules.includes('docs/DESIGN.md'));
});
