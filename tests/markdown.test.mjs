// Markdown 変換の単体テスト。実行: node tests/markdown.test.mjs
import assert from 'node:assert';
import { markdownToHtml } from '../src/markdown.ts';

let passed = 0;
const check = (name, md, expectedIncludes) => {
  const html = markdownToHtml(md);
  for (const part of expectedIncludes) {
    assert.ok(html.includes(part), `${name}: expected ${JSON.stringify(part)} in ${JSON.stringify(html)}`);
  }
  passed++;
};

check('heading', '# Title', ['<h1>Title</h1>']);
check('bold/italic/strike', '**b** *i* ~~s~~', ['<strong>b</strong>', '<em>i</em>', '<del>s</del>']);
check('code span not converted', '`**x**`', ['<code>**x**</code>']);
check('link', '[a](https://example.com)', ['<a href="https://example.com"']);
check('image', '![alt](https://example.com/x.png)', ['<img src="https://example.com/x.png" alt="alt" />']);
check('javascript link rejected', '[x](javascript:alert(1))', ['[x](javascript:alert(1))']);
check('raw html escaped', '<script>alert(1)</script>', ['&lt;script&gt;']);
check('code block escaped', '```\n<b>x</b>\n```', ['<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>']);
check('hr', '---', ['<hr />']);
check('blockquote', '> hello\n> **world**', ['<blockquote>', '<strong>world</strong>', '</blockquote>']);
check('nested list', '- a\n  - b\n- c', ['<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>']);
check('ordered list', '1. one\n2. two', ['<ol><li>one</li><li>two</li></ol>']);
check('checklist', '- [ ] todo\n- [x] done', [
  '<input type="checkbox" disabled /> todo',
  '<input type="checkbox" disabled checked /> done',
]);
check(
  'table',
  '| Name | Value |\n| --- | ---: |\n| a | 1 |\n| b | 2 |',
  ['<table>', '<th>Name</th>', '<th style="text-align:right">Value</th>', '<td>a</td>', '<td style="text-align:right">2</td>'],
);
check('table inline', '| **a** |\n| --- |\n| `c` |', ['<th><strong>a</strong></th>', '<td><code>c</code></td>']);

console.log(`markdown tests: ${passed} passed`);
