const test = require('node:test');
const assert = require('node:assert/strict');
const md = require('../vendor/markdown-it.js')();
const {numberedOutline,formatOutline} = require('../revision-outline');
const {buildRevision,applyRevision} = require('../revision-diff');

const items = ['この呼び方は一般的ですか？それとも独自ですか？','いくらを想定していますか？（例：月額12万円）',
  '実施期間はどのくらいですか？（例：2か月＋4か月、計6か月）','当日の担当は２：１で分けますか？','紹介分はどうしますか？（例：８％）'];
const draft = '企画の方向に賛成です。確認があります。'+items.map((item,i)=>'１２３４５'[i]+'）'+item).join('');
const titles = ['呼称','料金','日程','分担','紹介'];
const result = headings => JSON.stringify({headings:headings.map((title,i)=>({number:i+1,title})).reverse()});
const countItems = markdown => md.parse(markdown,{}).filter(token=>token.type === 'list_item_open').length;

test('retains the five questions and their examples under their corresponding titles',() => {
  const outline = numberedOutline('以上の文章を構造化してください。',draft);
  assert.deepEqual(outline.items,items);
  const proposal = formatOutline(outline,result(titles));
  const expected = outline.lead+'\n\n'+items.map((item,i)=>(i+1)+'. **'+titles[i]+'**\n\n   '+item).join('\n\n');
  assert.equal(proposal.markdown,expected);
  assert.equal(countItems(proposal.markdown),5);
  const review = buildRevision(draft,proposal.markdown);
  assert.equal(applyRevision(review,new Set(review.changes.keys())),expected);
  assert.equal(applyRevision(review,new Set()),draft);
});

test('a partial Markdown answer, missing or duplicate IDs cannot collapse the source list',() => {
  const outline = numberedOutline('構造化して',draft);
  const bad = '1. **料金** '+items[0]+'２）'+items[1]+'３）'+items[2]+'４）'+items[3]+'５）'+items[4];
  assert.equal(countItems(bad),1);
  for (const reply of [bad,draft,result(titles.slice(0,4)),result(titles).replace('"number":5','"number":4'),
    result([...titles.slice(0,4),'長い\n見出し']),result([...titles.slice(0,4),' '])]) {
    const {markdown,note} = formatOutline(outline,reply);
    assert.equal(countItems(markdown),5);
    assert.ok(items.every(item=>markdown.includes(item)));
    assert.doesNotMatch(markdown,/\*\*/u);
    assert.match(note,/eMmoが原文の5項目/u);
  }
});

test('handles different numbering and preserves trailing newlines and literal heading text',() => {
  for (const source of ['(1) 第一？ (2) 第二？','（１）第一？（２）第二？','①第一？②第二？',
    '1. 第一？ 2. 第二？','案内\r\n\r\n１）第一？\r\n２）第二？\r\n']) {
    const outline = numberedOutline('質問を項目ごとに整理して',source);
    assert.deepEqual(outline.items,['第一？','第二？']);
    const {markdown} = formatOutline(outline,result(['価格 **税込**','[資料](example)']));
    const html = md.render(markdown);
    assert.equal(countItems(markdown),2);
    assert.ok(html.includes('<strong>価格 **税込**</strong>'));
    assert.ok(!html.includes('<a '));
    if (source.endsWith('\r\n')) assert.equal(markdown.slice(-2),'\r\n');
  }
});

test('leaves explicit formats, broader edits, ambiguous numbers and existing code to the full-text editor',() => {
  for (const request of ['構造化しないで','要約して','構造化して3点にまとめて','構造化して英訳して',
    '価格と期間の表にして','箇条書きにせず構造化して','誤字だけ直して']) {
    assert.equal(numberedOutline(request,draft),null);
  }
  for (const source of ['月額12万円、全6か月、比率は２：１。','１）一つだけ','１）甲。３）乙。',
    '１）甲。２）乙。２）丙。','> １）引用。２）引用。','`１）例。２）例。`',
    '１）甲。\n\n続く段落。\n\n２）乙。','１）第一。２）第二。\n\n以上です。']) {
    assert.equal(numberedOutline('構造化して',source),null);
  }
});
