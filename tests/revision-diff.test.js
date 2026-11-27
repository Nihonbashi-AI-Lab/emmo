const test = require('node:test');
const assert = require('node:assert/strict');
const {buildRevision,applyRevision} = require('../revision-diff');

const all = review => applyRevision(review,new Set(review.changes.keys()));
const normalize = text => text.replace(/\r\n?/g,'\n');

test('decisions are independent across Japanese sentences, including changed punctuation',() => {
  const original = '会議は月曜日です。費用は三万円。';
  const revised = '会議は火曜日です！費用は五万円。';
  const review = buildRevision(original,revised);
  assert.equal(review.changes.length,2);
  assert.equal(applyRevision(review,new Set([0])),'会議は火曜日です！費用は三万円。');
  assert.equal(applyRevision(review,new Set([1])),'会議は月曜日です。費用は五万円。');
});

test('repeated phrases are applied by original UTF-16 offset, not text lookup',() => {
  const original = '担当：山田\r\n担当：山田\n担当：山田\r';
  const review = buildRevision(original,'担当：山田\n担当：小野\n担当：木村\n');
  assert.equal(review.changes.length,2);
  assert.equal(applyRevision(review,new Set([1])),'担当：山田\r\n担当：山田\n担当：木村\r');
  assert.equal(review.changes[1].start,original.lastIndexOf('山田'));
});

test('addition and deletion of whole paragraphs preserve unchanged blank lines',() => {
  const original = '序文\r\n\r\n廃止段落\r\n\r\n共通段落\n\n結び\n';
  const revised = '序文\n\n共通段落\n\n追加段落\n\n結び\n';
  const review = buildRevision(original,revised);
  assert.equal(review.changes.length,2);
  assert.equal(applyRevision(review,new Set([0])),'序文\r\n\r\n共通段落\n\n結び\n');
  assert.equal(applyRevision(review,new Set([1])),original.replace('結び','追加段落\n\n結び'));
  assert.equal(all(review),'序文\r\n\r\n共通段落\n\n追加段落\n\n結び\n');
});

test('adjacent table rows and code lines retain independent choices and mixed EOL bytes',() => {
  const original = '| 地域 | 東京 |\r\n| 担当 | 山田 |\n\n```js\r\nlet x = 1;\nlet y = 3;\r\n```';
  const revised = normalize(original).replace('東京','大阪').replace('山田','小野').replace('1;','2;').replace('3;','4;');
  const review = buildRevision(original,revised);
  assert.equal(review.changes.length,4);
  assert.equal(applyRevision(review,new Set([1,2])),original.replace('山田','小野').replace('1;','2;'));
});

test('unchanged, empty and Unicode grapheme cases never split a character',() => {
  assert.deepEqual(buildRevision('会議\r\n','会議\n').changes,[]);
  assert.equal(all(buildRevision('', '新規\n段落','\r\n')),'新規\r\n段落');
  assert.equal(all(buildRevision('削除','')),'');
  const review = buildRevision('👩‍💻。既存','👨‍💻。既存');
  assert.deepEqual(review.changes.map(({start,end,replacement}) => [start,end,replacement]),[[0,'👩‍💻'.length,'👨‍💻']]);
});

test('combining CR and LF at a splice does not silently lose a logical break',() => {
  const original = 'a\r削除\nb';
  const review = buildRevision(original,'a\n\nb');
  assert.equal(normalize(all(review)),'a\n\nb');
});

test('long rewrites and varying line counts round trip without losing or inventing text',() => {
  const original = Array.from({length:600},(_,i) => '草稿 '+i+'。').join('\r\n');
  const revised = Array.from({length:605},(_,i) => '修正 '+i+'！').join('\n');
  const review = buildRevision(original,revised);
  assert.equal(applyRevision(review,new Set()),original);
  assert.equal(normalize(all(review)),revised);
});

test('every subset of four independent edits produces exactly the selected changes',() => {
  const original = 'A=0。B=0。\r\nC=0。D=0。';
  const revised = normalize(original).replaceAll('0','1');
  const review = buildRevision(original,revised);
  assert.equal(review.changes.length,4);
  for (let mask=0; mask<16; mask++) {
    const take = new Set();
    let expected = original;
    ['A','B','C','D'].forEach((key,i) => {
      if (mask & (1 << i)) { take.add(i); expected = expected.replace(key+'=0',key+'=1'); }
    });
    assert.equal(applyRevision(review,take),expected);
  }
});
