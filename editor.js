const $ = id => document.getElementById(id);
const md = window.markdownit({ html: false });
let imageKey = '';
md.renderer.rules.image = (tokens,i) => {
  const token = tokens[i], src = token.attrGet('src') || '';
  const escape = md.utils.escapeHtml, alt = escape(token.content || '画像');
  let name;
  try { name = decodeURIComponent(src.split(/[?#]/)[0]); } catch { name = ''; }
  if (!imageKey || !name || /^(?:[a-z]+:|[/\\])/i.test(name) || name.split('/').includes('..'))
    return '〔画像：' + alt + '〕';
  return '<img alt="' + alt + '" src="emmo-image://' + imageKey + '/' +
    name.split('/').map(encodeURIComponent).join('/') + '">';
};
let original = '', filename = '無題.md', pieces = [], active, busy = false;
let newline = '\n';
const body = () => pieces.map(p => p.raw).join('');
let sourceMode = false, plainMode = false, untitled = true, lastPart;
let readingLocked = false, temporaryPart = null, lockedCell = null;
const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
const manuscriptView = document.querySelector('main');
let positionFrame, headings = [];
function visibleSourceRow() {
  const input = active.input;
  const dy = manuscriptView.getBoundingClientRect().top - input.getBoundingClientRect().top;
  return Math.max(0, Math.floor((dy + input.scrollTop) / parseFloat(getComputedStyle(input).lineHeight)));
}
function updateReadingPosition() {
  const label = $('reading-position');
  if (!label) return;
  let text = '';
  if (sourceMode && active) {
    const row = visibleSourceRow();
    if (row > 0) text = (row+1) + ' 行目';
  } else if (manuscriptView.scrollTop > 0) {
    const top = manuscriptView.getBoundingClientRect().top + 12;
    let lo = 0, hi = headings.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (headings[mid].el.getBoundingClientRect().top <= top) lo = mid + 1;
      else hi = mid;
    }
    if (lo) text = headings[lo-1].title;
  }
  label.textContent = label.title = text;
}
function refreshOutline() {
  headings = [];
  if (!sourceMode) {
    for (const part of pieces) {
      const heading = part.el?.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)');
      if (heading) headings.push({el:part.el,title:heading.textContent});
    }
  }
  updateReadingPosition();
}
function scheduleReadingPosition() {
  if (positionFrame) return;
  positionFrame = requestAnimationFrame(() => { positionFrame = 0; updateReadingPosition(); });
}
manuscriptView.addEventListener('scroll',scheduleReadingPosition);
new ResizeObserver(scheduleReadingPosition).observe(manuscriptView);
function status() {
  scheduleFind();
  const dirty = body() !== original;
  const count = Array.from(segmenter.segment(body())).filter(s => s.isWordLike).length;
  $('status').textContent = (dirty ? '未保存　' : '') + count + ' 単語';
  document.title = (dirty ? '＊ ' : '') + filename + ' — eMmo';
}
function fail(error) {
  $('error').textContent = error.message.replace(/^Error invoking remote method .*?: Error: /, '');
  $('error').hidden = false;
}
function renderPart(part, html) {
  part.el.replaceChildren();
  if (html) part.el.innerHTML = html;
  else part.el.textContent = part.raw.trim();
}
function begin(part, caret) {
  if (readingLocked && !sourceMode && temporaryPart !== part) return;
  if (active === part) return;
  finishCellEdit();
  active?.input.blur();
  const input = document.createElement('textarea');
  input.setAttribute('aria-label', '本文を編集');
  if (sourceMode) input.wrap = 'off';
  const initial = part.raw;
  input.spellcheck = !plainMode;
  input.value = initial;
  input.readOnly = readingLocked && sourceMode;
  let before = input.value;
  const eol = initial.match(/\r\n|\n|\r/)?.[0] || newline;
  const base = baseOf(part);
  const kind = part.el.firstElementChild?.tagName;
  const heading = part.el.querySelector(':scope > h1,:scope > h2,:scope > h3');
  if (!sourceMode && heading) input.className = 'edit-' + heading.tagName.toLowerCase();
  let composingRaw;
  let composed = false;
  input.addEventListener('compositionstart',() => { composed = true; composingRaw = part.raw; });
  input.addEventListener('compositionend',() => { composed = false; remember(base,composingRaw,part.raw); });
  function fit() {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';
  }
  input.oninput = () => {
    // Keep untouched line endings even inside a block containing mixed endings.
    const next = input.value;
    let left = 0, end = 0;
    while (left < before.length && left < next.length && before[left] === next[left]) left++;
    while (end < before.length-left && end < next.length-left &&
      before[before.length-1-end] === next[next.length-1-end]) end++;
    const oldChars = part.raw.match(/\r\n|[\s\S]/g) || [];
    const prefix = oldChars.slice(0,left).join('');
    const inserted = next.slice(left,next.length-end).replace(/\n/g,eol);
    const removed = oldChars.slice(left,before.length-end).join('');
    if (!composed) remember(base + prefix.length,removed,inserted);
    part.raw = prefix + inserted + oldChars.slice(before.length-end).join('');
    documentChanged(base + prefix.length,removed,inserted);
    before = next;
    fit(); if (sourceMode) updateLines(input); status();
  };
  input.onkeydown = event => {
    if (readingLocked && temporaryPart === part && event.key === 'Enter' && !event.shiftKey &&
        !event.isComposing && event.keyCode !== 229) {
      event.preventDefault(); part.el.focus(); return;
    }
    if (!sourceMode && !composed && !event.isComposing && event.keyCode !== 229 &&
        event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey &&
        (!kind || /^(P|H[1-6])$/.test(kind)) && part.el === input.parentElement) {
      event.preventDefault();
      const [start,end] = documentSelection();
      replaceRange(start,end,eol + eol,false);
      return;
    }
    if ($('findbar').hidden && !event.isComposing && !composed && event.key === 'Escape') {
      event.preventDefault(); if (sourceMode) toggleSource(); else part.el.focus();
    }
  };
  input.onblur = () => {
    if (sourceMode) return;
    active = null;
    if (temporaryPart === part) temporaryPart = null;
    if (part.raw !== initial || part.grouped) {
      const parsed = previewPieces(part.raw,part.env), index = pieces.indexOf(part);
      if (index >= 0) {
        pieces.splice(index,1,...parsed);
        part.el.replaceWith(...parsed.filter(p=>p.el).map(p=>p.el));
        lastPart = parsed.find(p=>p.el);
        refreshOutline();
      }
    } else renderPart(part,part.html);
  };
  part.input = input;
  part.el.replaceChildren(input);
  active = part; lastPart = part;
  fit();
  input.focus({ preventScroll: true });
  if (caret !== undefined) input.setSelectionRange(caret,caret);
}
function makePart(raw,html,env) {
  const el = document.createElement('div'), part = {raw,html,el,env};
  el.className = 'block'; el.tabIndex = 0;
  el.onclick = e => {
    if (e.target.closest('input,textarea')) return;
    const link = e.target.closest('a');
    if (link) {
      e.preventDefault();
      if (e.ctrlKey && /^https?:/i.test(link.getAttribute('href'))) { window.memo.visit(link.href).catch(fail); return; }
      if (window.getSelection().isCollapsed) { openLinks(link); return; }
    }
    if (active === part || !window.getSelection().isCollapsed) return;
    lastPart = part;
    lockedCell = e.target.closest('th,td');
    if (readingLocked) return;
    if (lockedCell && openTableCell(part,lockedCell)) return;
    const point = document.caretPositionFromPoint(e.clientX,e.clientY);
    let caret;
    if (point?.offsetNode.nodeType === Node.TEXT_NODE && el.contains(point.offsetNode)) {
      const offset = renderedOffset(part,point.offsetNode,point.offset);
      if (offset !== null) caret = normalize(part.raw.slice(0,offset)).length;
    }
    begin(part,caret);
  };
  el.onfocus = () => { if (lastPart !== part) lockedCell = null; lastPart = part; };
  el.onkeydown = e => {
    if (e.target !== el || e.key !== 'Enter') return;
    e.preventDefault();
    if (readingLocked) editHere(); else begin(part);
  };
  renderPart(part,html);
  return part;
}
function previewPieces(text,env = {}) {
  const result = [];
  const offsets = manuscriptLineStarts(text), tokens = md.parse(text, env);
  const starts = [];
  tokens.forEach((token,i) => { if (token.level === 0 && token.map) starts.push(i); });
  let cursor = 0;
  const add = (raw,html) => result.push(makePart(raw,html,env));
  function gap(raw) {
    if (raw.trim()) add(raw,'');
    else if (raw) result.push({raw});
  }
  starts.forEach((index,i) => {
    const [a,b] = tokens[index].map;
    const from = offsets[a], after = offsets[b] ?? text.length;
    const end = after - (text.slice(from,after).match(/(?:\r\n|\r|\n)+$/)?.[0].length || 0);
    gap(text.slice(cursor,from));
    add(text.slice(from,end), md.renderer.render(tokens.slice(index,starts[i+1] ?? tokens.length),md.options,env));
    cursor = end;
  });
  gap(text.slice(cursor));
  if (!result.some(p => p.el)) add('','');
  return result;
}
function display(text) {
  finishCellEdit();
  active?.input.blur();
  active = null; lastPart = temporaryPart = lockedCell = null;
  newline = text.match(/\r\n|\n|\r/)?.[0] || '\r\n';
  pieces = sourceMode ? [makePart(text,'')] : previewPieces(text);
  $('paper').replaceChildren(...pieces.filter(p => p.el).map(p => p.el));
  if (sourceMode) {
    begin(pieces[0],0);
    const input = active.input;
    const gutter = document.createElement('pre');
    gutter.id = 'lines'; gutter.setAttribute('aria-hidden','true');
    input.before(gutter);
    updateLines(input);
    input.onselectionchange = () => highlightLine(input);
  }
  refreshOutline();
  status();
}
function load(doc) {
  finishCellEdit();
  if (!findBar.hidden) closeFind(false);
  clearReadingTrail();
  dismissProposal();
  revision++; undoStack.length = redoStack.length = 0;
  readingLocked = false;
  imageKey = doc.imageKey;
  untitled = !!doc.untitled;
  applyMode(doc.plain,doc.plain || (!doc.untitled && !plainMode && sourceMode));
  syncReadingLock();
  filename = doc.name;
  original = doc.clipboardReview ? '' : doc.body;
  display(doc.body);
  document.querySelector('main').scrollTop = 0;
  if (doc.untitled && !sourceMode && !doc.body) begin(pieces.find(part => part.el),0);
  if (doc.clipboardReview) showProposalDraft(null);
}
async function command(action) {
  if (busy) return;
  finishCellEdit();
  busy = true; $('error').hidden = true;
  try {
    if (['open','new-plain','new-markdown'].includes(action)) {
      if (body() !== original && !await window.memo.discard()) return;
      const doc = action === 'open' ? await window.memo.open() : await window.memo.newDocument(action === 'new-plain');
      if (doc) load(doc);
    } else {
      const snapshot = body();
      const name = await window.memo.save(snapshot,action === 'as');
      if (name) {
        const newDirectory = imageKey !== name.imageKey;
        imageKey = name.imageKey;
        untitled = false;
        if (name.plain !== plainMode) {
          dismissProposal();
          const text = body();
          applyMode(name.plain,name.plain);
          display(text);
        }
        filename = name.name; original = snapshot;
        if (newDirectory) { documentChanged(); if (active) display(body()); }
        if (!active && !sourceMode) display(body());
        status();
      }
    }
  } catch (error) { fail(error); }
  finally { busy = false; }
}
function highlightLine(input) {
  const row = input.value.slice(0,input.selectionStart).split('\n').length - 1;
  input.parentElement.style.setProperty('--row',row);
}
function updateLines(input) {
  const gutter = $('lines');
  if (!gutter) return;
  gutter.textContent = input.value.split('\n').map((_,i) => i+1).join('\n');
  highlightLine(input);
}
function applyMode(plain,source) {
  plainMode = plain;
  sourceMode = source;
  document.body.classList.toggle('plain-mode',plain);
  document.body.classList.toggle('source-mode',source);
  $('ask').hidden = $('source').hidden = plain;
  $('open-outline').hidden = plain;
  $('plain').setAttribute('aria-pressed',String(plain));
  $('plain').textContent = plain ? 'プレーンテキスト' : 'テキスト';
  $('source').setAttribute('aria-pressed',String(source));
  $('edit-here').hidden = !readingLocked || source;
}
function syncReadingLock() {
  document.body.classList.toggle('reading-locked',readingLocked);
  $('reading-lock').setAttribute('aria-pressed',String(readingLocked));
  $('reading-lock').textContent = readingLocked ? '閲覧固定中' : '閲覧を固定';
  $('edit-here').hidden = !readingLocked || sourceMode;
  if (sourceMode && active) active.input.readOnly = readingLocked;
  window.memo.setReadingLock(readingLocked);
  refreshProposal();
}
function toggleReadingLock() {
  const top = manuscriptView.scrollTop;
  finishCellEdit();
  if (!sourceMode) active?.input.blur();
  temporaryPart = null;
  readingLocked = !readingLocked;
  syncReadingLock();
  manuscriptView.scrollTop = top;
}
function editHere() {
  if (!readingLocked || sourceMode || active || cellEdit) return;
  const selected = documentSelection();
  const inView = lastPart?.el.isConnected && lastPart.el.getBoundingClientRect().bottom > manuscriptView.getBoundingClientRect().top &&
    lastPart.el.getBoundingClientRect().top < manuscriptView.getBoundingClientRect().bottom;
  const part = inView ? lastPart : pieces.find(p=>p.el && p.el.getBoundingClientRect().bottom > manuscriptView.getBoundingClientRect().top);
  if (!part) return;
  temporaryPart = part;
  if (lockedCell && part.el.contains(lockedCell) && openTableCell(part,lockedCell)) return;
  const offset = selected && selected[0]-baseOf(part);
  begin(part,offset != null && offset >= 0 ? normalize(part.raw.slice(0,offset)).length : 0);
}
$('reading-lock').onmousedown = $('edit-here').onmousedown = e => e.preventDefault();
$('reading-lock').onclick = toggleReadingLock;
$('edit-here').onclick = editHere;
async function togglePlain() {
  if (busy) return;
  busy = true;
  try {
    const value = await window.memo.setPlain(!plainMode);
    dismissProposal();
    if (!findBar.hidden) closeFind(false);
    const text = body(), selection = currentReadingRange(text);
    const place = readingLocked && captureReadingLocation();
    applyMode(value,value);
    if (untitled) filename = value ? '無題.txt' : '無題.md';
    display(text);
    if (place) restoreReadingLocation(place); else revealEditRange(...selection);
  } catch (error) { fail(error); } finally { busy = false; }
}
$('plain').onmousedown = e => e.preventDefault();
$('plain').onclick = togglePlain;
function currentReadingRange(text) {
  let selection = documentSelection();
  const view = manuscriptView.getBoundingClientRect();
  if (sourceMode && active && (!selection || selection[0] === selection[1])) {
    const input = active.input;
    const row = input.value.slice(0,input.selectionStart).split('\n').length - 1;
    const caretY = input.getBoundingClientRect().top + row * parseFloat(getComputedStyle(input).lineHeight);
    if (!selection || caretY < view.top || caretY >= view.bottom) {
      const viewRow = visibleSourceRow(), lines = input.value.split('\n');
      const count = Math.min(viewRow,lines.length-1);
      const offset = offsetInRaw(text, lines.slice(0,count).reduce((length,line) => length + line.length+1,0));
      selection = [offset,offset];
    }
  } else if (active && selection && selection[0] === selection[1]) {
    const block = active.el.getBoundingClientRect();
    if (block.bottom <= view.top || block.top >= view.bottom) selection = null;
  }
  if (!selection) {
    const first = pieces.find(part => part.el && part.el.getBoundingClientRect().bottom > view.top);
    const offset = first ? baseOf(first) : 0;
    selection = [offset,offset];
  }
  return selection;
}
function toggleSource() {
  if (plainMode) return;
  finishCellEdit();
  if (!findBar.hidden) closeFind(false);
  const text = body(), selection = currentReadingRange(text);
  const place = readingLocked && captureReadingLocation();
  applyMode(false,!sourceMode);
  display(text);
  if (place) restoreReadingLocation(place); else revealEditRange(...selection);
}
$('source').onmousedown = e => e.preventDefault();
$('source').onclick = toggleSource;
$('paper').onclick = event => {
  if (!readingLocked && event.target === $('paper') && !body().trim()) begin(pieces.find(part => part.el),0);
};
window.memo.onCommand((action,target) => {
  if (action === 'select-all') return selectAllText();
  if (document.querySelector('dialog[open]')) {
    if (action === 'reading-lock') window.memo.setReadingLock(readingLocked);
    if (['undo','redo'].includes(action) && document.activeElement.matches('input[type=text],textarea')) historyStep(action === 'redo');
    return;
  }
  if (action === 'reading-lock') return toggleReadingLock();
  if (featureCommands.run(action, plainMode)) return;
  if (action === 'review-demo') return openReviewDemo();
  if (action === 'outline') return openChapterNavigation();
  if (action === 'reading-back') return returnToReading();
  if (['open','new-plain','new-markdown','save','as'].includes(action)) return command(action);
  if (action === 'undo' || action === 'redo') return historyStep(action === 'redo');
  if (action === 'plain') return togglePlain();
  if (action === 'claude') return openProposal();
  if (action === 'revise-selection') return openSelectedProposal(target);
  if (action === 'source') return toggleSource();
  if (action === 'light' || action === 'dark') {
    document.body.classList.toggle('dark', action === 'dark'); return;
  }
  const marker = { h1:'# ',h2:'## ',bullet:'- ',bold:'**',italic:'*' }[action];
  if (typeof marker !== 'string' || plainMode || readingLocked) return;
  const part = active || lastPart || pieces.find(p => p.el);
  begin(part);
  const input = part.input;
  input.focus();
  const start = input.selectionStart, end = input.selectionEnd;
  if (action === 'bold' || action === 'italic') {
    const selected = input.value.slice(start,end);
    document.execCommand('insertText',false,marker + selected + marker);
    input.setSelectionRange(start + marker.length,end + marker.length);
  } else {
    const line = input.value.slice(0,start).lastIndexOf('\n') + 1;
    input.setSelectionRange(line,line);
    document.execCommand('insertText',false,marker);
  }
});
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || event.isComposing || event.keyCode === 229) return;
  const feature = featureCommands.shortcut(event);
  if (feature) { event.preventDefault(); featureCommands.run(feature, plainMode); return; }
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowLeft') {
    event.preventDefault(); returnToReading(); return;
  }
  if (!event.ctrlKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'o' && event.shiftKey) { event.preventDefault(); openChapterNavigation(); return; }
  if (key === 'k' && event.shiftKey) { event.preventDefault(); openProposal(); return; }
  if (!['s','o','/','n'].includes(key)) return;
  event.preventDefault();
  if (key === 'n') command('new-markdown');
  else if (key === '/') toggleSource();
  else command(key === 'o' ? 'open' : event.shiftKey ? 'as' : 'save');
});
window.onbeforeunload = event => { if (body() !== original) event.returnValue = false; };
display('');
window.memo.initial().then(doc => { if (doc) load(doc); }).catch(fail);
