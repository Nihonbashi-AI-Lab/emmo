const replaceDialog = document.getElementById('replace-dialog');
let replaceSession = null;

featureCommands.register('replace', openReplace);
function openReplace() {
  if (busy || replaceDialog.open) return;
  const doc = body(), selection = documentSelection();
  const fromFind = !findBar.hidden, found = fromFind && hits[hitIndex];
  const term = fromFind ? queryInput.value : selection ? doc.slice(...selection) : '';
  let position = currentReadingRange(doc)[0];
  if (sourceMode && found) position = offsetInRaw(doc,found.start);
  if (!sourceMode) {
    const block = found?.block || document.activeElement.closest('.block');
    const box = block?.getBoundingClientRect(), view = manuscriptView.getBoundingClientRect();
    if (found || (selection?.[0] === selection?.[1] && box && box.bottom>view.top && box.top<view.bottom)) {
      const part = pieces.find(p=>p.el === block);
      if (part) position = baseOf(part);
    }
  }
  const chapters = plainMode ? [] : manuscriptChapters(doc);
  const index = chapters.findLastIndex(item => item.offset <= position);
  const chapter = chapters[index];
  const next = chapter && chapters.slice(index+1).find(item => item.level <= chapter.level);
  finishCellEdit();
  if (!sourceMode) active?.input.blur();
  if (!findBar.hidden) closeFind(false);
  replaceSession = {doc,revision,chapter:chapter && [chapter.offset,next?.offset ?? doc.length],
    lines:manuscriptLineStarts(doc),hits:[],selected:new Set(),nodeOffsets:new WeakMap(),tables:new Map(),limit:60};
  $('replace-scope').disabled = !chapter;
  $('replace-scope').options[1].disabled = !chapter;
  $('replace-scope').options[1].textContent = chapter ? 'この章「'+chapter.title+'」' : 'この章';
  $('replace-scope').value = 'all';
  $('replace-query').value = fromFind || (term.length<=160 && !/[\r\n]/.test(term)) ? term : '';
  $('replace-with').value = '';
  replaceDialog.showModal();
  $('replace-query').focus();
  $('replace-query').select();
  findReplacements();
}

function findReplacements() {
  const s = replaceSession, query = $('replace-query').value;
  if (!s) return;
  s.hits = [];
  s.skipped = 0;
  s.limit = 60;
  s.selected.clear();
  const [from,to] = $('replace-scope').value === 'chapter' && s.chapter ? s.chapter : [0,s.doc.length];
  if (query) {
    const pattern = new RegExp(RegExp.escape(query),'giu');
    if (sourceMode) {
      for (const m of s.doc.slice(from,to).matchAll(pattern)) {
        s.hits.push({start:from+m.index,end:from+m.index+m[0].length});
      }
    } else {
      const blocks = new Map();
      let base = 0;
      for (const part of pieces) {
        if (part.el) blocks.set(part.el,{part,base});
        base += part.raw.length;
      }
      const hints = new Map();
      function offset(node,at,part,inline) {
        if (!s.nodeOffsets.has(node)) {
          s.nodeOffsets.set(node,renderedOffset(part,node,0,hints.get(part.el) || 0,inline));
        }
        const local = s.nodeOffsets.get(node);
        if (local === null) return null;
        // One block can contain hundreds of identical list items or cell values.
        hints.set(part.el,normalize(part.raw.slice(0,local)).length+node.length);
        return local + (node.data.includes('\n') ? offsetInRaw(part.raw.slice(local),at) : at);
      }
      for (const {block,range} of renderedHits(pattern)) {
        const {part,base} = blocks.get(block);
        if (base >= to || base+part.raw.length <= from) continue;
        const cell = range.startContainer.parentElement.closest('th,td');
        let context = part, span, row;
        if (cell) {
          if (!s.tables.has(part)) s.tables.set(part,mapTableRows(part));
          row = s.tables.get(part).get(cell.parentElement);
          span = row?.layout.cells[cell.cellIndex];
          if (!span) { s.skipped++; continue; }
          context = {el:cell,raw:span.value,env:part.env};
        }
        const a = offset(range.startContainer,range.startOffset,context,!!cell);
        const b = offset(range.endContainer,range.endOffset,context,!!cell);
        if (a == null || b == null || normalize(context.raw.slice(a,b)) !== range.toString()) { s.skipped++; continue; }
        const fileOffset = n => cell ? base+row.rowStart+span.start+span.value.slice(0,n).replace(/\|/g,'\\|').length : base+n;
        const start = fileOffset(a), end = fileOffset(b);
        if (start>=from && end<=to) s.hits.push({start,end,row,column:cell?.cellIndex,a,b,base});
      }
    }
  }
  if (s.hits.length === 1) s.selected.add(0);
  drawReplacementList();
}

function updateReplaceActions() {
  const s = replaceSession, count = s.selected.size;
  $('replace-status').textContent = s.hits.length+'件の候補 ・ '+count+'件を選択';
  $('replace-all').disabled = !s.hits.length;
  $('replace-all').textContent = s.hits.length && count === s.hits.length ? '選択を解除' : 'すべて選択';
  $('replace-apply').disabled = !count || readingLocked || s.revision !== revision;
  $('replace-apply').textContent = count+'件を置換';
  $('replace-note').textContent = readingLocked ? '閲覧固定を解除すると置換できます。' :
    s.skipped ? '書式をまたぐ一致など'+s.skipped+'件は、ソースモードで確認できます。' : '';
}

function drawReplacementList() {
  const s = replaceSession, list = $('replace-list');
  const fragment = document.createDocumentFragment(), replacement = $('replace-with').value;
  s.hits.slice(0,s.limit).forEach(({start,end},i) => {
    const label = document.createElement('label'), check = document.createElement('input');
    check.type = 'checkbox'; check.checked = s.selected.has(i);
    check.onchange = () => {
      if (check.checked) s.selected.add(i); else s.selected.delete(i);
      updateReplaceActions();
    };
    const preview = document.createElement('span'), old = document.createElement('del'), next = document.createElement('ins');
    let lo = 0, hi = s.lines.length;
    while (lo<hi) {
      const mid = (lo+hi) >>> 1;
      if (s.lines[mid] <= start) lo=mid+1; else hi=mid;
    }
    const line = document.createElement('small');
    line.textContent = lo+'行';
    old.textContent = s.hits[i].row ? s.doc.slice(start,end).replace(/\\\|/g,'|') : s.doc.slice(start,end);
    next.textContent = replacement || '（削除）';
    const before = s.doc.slice(Math.max(0,start-34),start).split(/[\r\n]/).at(-1);
    const after = s.doc.slice(end,end+34).split(/[\r\n]/)[0];
    preview.append(before,old,' → ',next,after);
    label.append(check,line,preview); fragment.append(label);
  });
  if (s.limit<s.hits.length) {
    const more = document.createElement('button');
    more.textContent = '次の候補を表示';
    more.onclick = () => { s.limit+=60; drawReplacementList(); };
    fragment.append(more);
  }
  list.replaceChildren(fragment);
  updateReplaceActions();
}

function applyReplacements() {
  const s = replaceSession;
  if (!s || readingLocked || !s.selected.size || s.revision !== revision || body() !== s.doc) return;
  const chosen = s.hits.filter((_,i) => s.selected.has(i));
  const replacement = $('replace-with').value;
  const edits = [], rows = new Map();
  for (const hit of chosen) {
    if (!hit.row) { edits.push({start:hit.start,end:hit.end,text:replacement}); continue; }
    if (!rows.has(hit.row)) rows.set(hit.row,{start:hit.base+hit.row.rowStart,cells:new Map()});
    const {cells} = rows.get(hit.row);
    if (!cells.has(hit.column)) cells.set(hit.column,[]);
    cells.get(hit.column).push(hit);
  }
  // Work right to left inside each row so untouched cells retain their source spelling.
  for (const [row,{start,cells}] of rows) {
    let line = row.line;
    for (const [column,hits] of [...cells].reverse()) {
      let value = row.layout.cells[column].value;
      for (const {a,b} of hits.toReversed()) value = value.slice(0,a)+replacement+value.slice(b);
      line = formatCellValue(line,row.layout,column,value).line;
    }
    edits.push({start,end:start+row.line.length,text:line});
  }
  edits.sort((a,b)=>a.start-b.start);
  const start = edits[0].start, end = edits.at(-1).end, chunks = [];
  let cursor = start;
  for (const edit of edits) {
    chunks.push(s.doc.slice(cursor,edit.start),edit.text);
    cursor = edit.end;
  }
  replaceDialog.close();
  if (applyTextRange(start,end,chunks.join(''))) restoreReadingLocation({offset:start,top:16});
}

document.getElementById('replace-query').oninput = findReplacements;
document.getElementById('find-replace').onclick = openReplace;
document.getElementById('replace-scope').onchange = findReplacements;
document.getElementById('replace-with').oninput = drawReplacementList;
document.getElementById('replace-all').onclick = () => {
  const s = replaceSession;
  s.selected = s.selected.size === s.hits.length ? new Set() : new Set(s.hits.keys());
  drawReplacementList();
};
document.getElementById('replace-apply').onclick = applyReplacements;
document.getElementById('replace-close').onclick = () => replaceDialog.close();
replaceDialog.addEventListener('close',() => {
  replaceSession = null;
  for (const id of ['replace-query','replace-with']) $(id).value = '';
  $('replace-list').replaceChildren();
});
