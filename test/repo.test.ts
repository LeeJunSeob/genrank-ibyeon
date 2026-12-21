// 저장소 점검: 키와 수집 원본이 올라가지 않았는지, 설명 문서가 README 하나인지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

function trackedFiles(): string[] {
  try {
    return execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f));
  } catch {
    return [];
  }
}

const files = trackedFiles();

test('키 문자열과 .env, 수집 원본이 저장소에 없다', { skip: files.length === 0 }, () => {
  for (const f of files) {
    assert.ok(!/^data\//.test(f), `${f}: 수집 원본은 올리지 않습니다`);
    assert.ok(!/(^|\/)\.env$/.test(f), `${f}: .env는 올리지 않습니다`);
    if (/\.(ts|js|json|yml|md|html)$/.test(f)) {
      const text = readFileSync(f, 'utf8');
      assert.ok(!/grk_[A-Za-z0-9]{12,}/.test(text), `${f}에 키로 보이는 문자열이 있습니다`);
    }
  }
});

test('Markdown 문서는 README 하나다', { skip: files.length === 0 }, () => {
  assert.deepEqual(files.filter((f) => f.endsWith('.md')), ['README.md']);
});

test('예시 데이터는 예시로 표시되어 있다', () => {
  const info = JSON.parse(readFileSync('fixtures/dataset.json', 'utf8')) as { example: boolean };
  assert.equal(info.example, true);
});
