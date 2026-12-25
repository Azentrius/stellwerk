// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hasHidden, visible } from '../ui/src/visible.ts';

describe('characters that hide or turn text', () => {
  test('a command with a turned part shows what was sent, in its order', () => {
    assert.equal(visible('echo ok # \u202etset/pmt/ fr- mr ;\u202c'), 'echo ok # ‹U+202E›tset/pmt/ fr- mr ;‹U+202C›');
  });

  test('every kind is written out', () => {
    const kinds = {
      'direction controls': '\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069',
      'zero width and joiners': '\u200b\u200c\u200d\u2060\ufeff\u00ad\u034f',
      'blank fillers': '\u115f\u1160\u3164\uffa0\u2800\u180e',
      'controls': '\u0000\u0007\u0008\u000b\u000c\r\u001b\u007f\u0085\u009b',
      'separators': '\u2028\u2029',
      'variation selectors and tags': '\ufe0f\u{e0100}\u{e0041}\u{e007f}',
      'annotations': '\ufff9\ufffa\ufffb',
      'a broken surrogate': '\ud800',
    };
    for (const [kind, characters] of Object.entries(kinds)) {
      for (const c of characters) {
        const code = c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
        assert.equal(visible(`a${c}b`), `a‹U+${code}›b`, kind);
      }
    }
  });

  test('usual text stays as it is', () => {
    for (const text of [
      '',
      'npm run build && npm test',
      'one\ttwo\nthree',
      'a file\r\nfrom Windows\r\n',
      'Größe: 5 – 8 „Zeichen“ … 100\u00a0%',
      'שלום مرحبا 你好 ไทย हिन्दी',
      '⚠️ ❤️ 1️⃣ 👍🏽 👩‍💻 👨‍👩‍👧 🏳️‍🌈 🇩🇪 ©',
    ]) {
      assert.equal(visible(text), text);
      assert.equal(hasHidden({ text }), false);
    }
  });

  test('what belongs to an emoji does not pass elsewhere', () => {
    assert.equal(visible('rm\ufe0f -rf'), 'rm‹U+FE0F› -rf');
    assert.equal(visible('1\ufe0f'), '1‹U+FE0F›');
    assert.equal(visible('👍\u200d rm'), '👍‹U+200D› rm');
    assert.equal(visible('a\rb'), 'a‹U+000D›b', 'a carriage return alone');
  });

  test('written out once, it stays so', () => {
    const once = visible('a\u202eb');
    assert.equal(visible(once), once);
  });

  test('found anywhere in an input, also in the name of a parameter', () => {
    assert.equal(hasHidden({ command: 'npm test', timeout: 5, background: false, extra: null }), false);
    assert.equal(hasHidden({ edits: [{ old_string: 'a', new_string: 'b\u200b' }] }), true);
    assert.equal(hasHidden({ 'pa\u2066th': 1 }), true);
  });

  test('a deep input and a long line are no trouble', () => {
    let deep: unknown = '\u200b';
    for (let i = 0; i < 100_000; i++) deep = [deep];
    assert.equal(hasHidden(deep), true);
    const started = Date.now();
    visible('👍\u200d'.repeat(200_000));
    visible(`${'x'.repeat(1_000_000)}\u202e`);
    assert.ok(Date.now() - started < 2000);
  });
});
