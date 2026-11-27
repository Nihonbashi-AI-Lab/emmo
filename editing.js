const undoStack = [], redoStack = [];
let revision = 0;
const normalize = text => text.replace(/\r\n?/g,'\n');
function offsetInRaw(raw, offset) {
  let pos = 0;
  for (let i = 0; i < offset && pos < raw.length; i++, pos++)
    if (raw[pos] === '\r' && raw[pos+1] === '\n') pos++;
  return pos;
}
function baseOf(part) {
  let base = 0;
  for (const p of pieces) { if (p === part) return base; base += p.raw.length; }
  return base;
}
function remember(start, removed, inserted, keepRendered = false) {
  if (removed === inserted) return;
  undoStack.push({start,removed,inserted,keepRendered});
  if (undoStack.length > 300) undoStack.shift();
  redoStack.length = 0;
}
function documentChanged(start,removed,inserted) {
  if (start !== undefined) moveReadingLocations(start,removed,inserted);
  revision++;
  refreshProposal();
}
function historyStep(redo) {
  const focus = document.activeElement;
  if (focus?.matches('input,textarea') && !focus.closest('#paper')) {
    document.execCommand(redo ? 'redo' : 'undo'); return;
  }
  if (readingLocked && !temporaryPart) return;
  const editable = temporaryPart;
  finishCellEdit();
  const source = redo ? redoStack : undoStack, destination = redo ? undoStack : redoStack;
  const item = source.at(-1);
  if (!item) return;
  const take = redo ? item.removed : item.inserted, put = redo ? item.inserted : item.removed;
  const doc = body();
  if (readingLocked && (item.start < baseOf(editable) || item.start+take.length > baseOf(editable)+editable.raw.length)) return;
  if (doc.slice(item.start,item.start+take.length) !== take) return;
  source.pop();
  destination.push(item);
  documentChanged(item.start,take,put);
  display(doc.slice(0,item.start) + put + doc.slice(item.start+take.length));
  if (item.keepRendered && !sourceMode) restoreReadingLocation({offset:item.start,top:16});
  else revealEditRange(item.start+put.length,item.start+put.length);
}

// Map a rendered text node to its occurrence in this block, including repeated labels.
function renderedOffset(part, target, offset, from = 0, inline = false) {
  if (target === part.el) return offset === 0 ? 0 : part.raw.length;
  if (target.nodeType !== Node.TEXT_NODE) {
    const child = target.childNodes[offset] || target.lastChild;
    if (!child) return null;
    const walker = document.createTreeWalker(child,NodeFilter.SHOW_TEXT);
    const texts = child.nodeType === Node.TEXT_NODE ? [child] : [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    const atEnd = offset === target.childNodes.length;
    target = atEnd ? texts.at(-1) : texts[0];
    if (!target) return null;
    offset = atEnd ? target.length : 0;
  }
  const raw = normalize(part.raw), visible = target.data;
  if (!visible || !part.el.contains(target)) return null;
  // Confirm that replacing this source occurrence changes exactly this rendered
  // text node. Digits in lists, fence languages, link URLs and alt text can
  // otherwise look identical to a word the reader has actually selected.
  const marker = '\uE000' + crypto.randomUUID() + '\uE001';
  const probe = visible.trim() ? visible.replace(visible.trim(),marker) : marker;
  const expected = document.createDocumentFragment();
  for (const child of part.el.childNodes) expected.append(child.cloneNode(true));
  const originalNodes = document.createTreeWalker(part.el,NodeFilter.SHOW_TEXT);
  const copyNodes = document.createTreeWalker(expected,NodeFilter.SHOW_TEXT);
  while (originalNodes.nextNode()) {
    copyNodes.nextNode();
    if (originalNodes.currentNode === target) { copyNodes.currentNode.data = probe; break; }
  }
  const template = document.createElement('template');
  let start = raw.indexOf(visible,from), attempts = 0;
  while (start >= 0 && attempts++ < 200) {
    const changed = raw.slice(0,start) + probe + raw.slice(start+visible.length);
    template.innerHTML = inline ? md.renderInline(changed,part.env) : md.render(changed,part.env);
    if (expected.isEqualNode(template.content)) return offsetInRaw(part.raw,start+offset);
    start = raw.indexOf(visible,start+1);
  }
  return null;
}
function documentSelection() {
  const cell = cellSelection();
  if (cell) return cell;
  if (active && document.activeElement === active.input) {
    const base = baseOf(active);
    return [active.input.selectionStart,active.input.selectionEnd].map(n => base + offsetInRaw(active.raw,n));
  }
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (r.startContainer === $('paper') && r.endContainer === $('paper') &&
      r.startOffset === 0 && r.endOffset === $('paper').childNodes.length) return [0,body().length];
  return rawRangeForDisplay(r);
}

// Resolve search results and pointer selections with the same verified mapping.
function rawRangeForDisplay(r) {
  function locate(node,offset) {
    const el = node.parentElement?.closest('.block') || node.closest?.('.block');
    if (!el) return null;
    const part = pieces.find(p => p.el === el);
    if (!part) return null;
    const local = renderedOffset(part,node,offset);
    return local === null ? null : baseOf(part)+local;
  }
  const a = locate(r.startContainer,r.startOffset), b = locate(r.endContainer,r.endOffset);
  return a !== null && b !== null && a <= b ? [a,b] : null;
}

function editRange(start,end) {
  if (readingLocked && !sourceMode) return;
  // A selection spanning rendered blocks becomes one editable Markdown range.
  let offset = 0;
  const spans = pieces.map((part,i) => {
    const from = offset; offset += part.raw.length;
    return {part,i,from,to:offset};
  });
  const atCaret = start === end && spans.find(s => s.part.el && start >= s.from && start <= s.to);
  if (start === end && !atCaret) {
    const gap = spans.find(s => !s.part.el && start >= s.from && start <= s.to);
    if (gap) {
      const part = makePart('',''), cut = start-gap.from;
      const next = spans.slice(gap.i+1).find(s=>s.part.el)?.part.el;
      $('paper').insertBefore(part.el,next || null);
      const split = [];
      if (cut) split.push({raw:gap.part.raw.slice(0,cut)});
      split.push(part);
      if (cut < gap.part.raw.length) split.push({raw:gap.part.raw.slice(cut)});
      pieces.splice(gap.i,1,...split);
      begin(part,0);
      return part;
    }
  }
  let a = atCaret || spans.find(s => start < s.to) || spans.at(-1);
  let b = atCaret || spans.find(s => Math.max(start,end-1) < s.to) || spans.at(-1);
  while (!a.part.el && a.i > 0) a = spans[a.i-1];
  while (!b.part.el && b.i < spans.length-1) b = spans[b.i+1];
  const items = spans.slice(a.i,b.i+1);
  const part = items.find(s => s.part.el)?.part || pieces.find(p => p.el);
  if (!part) return;
  if (items.length > 1) {
    if (active) { active.input.blur(); return editRange(start,end); }
    const raw = items.map(s=>s.part.raw).join('');
    for (const s of items) if (s.part !== part) s.part.el?.remove();
    part.grouped = true;
    part.raw = raw;
    part.html = md.render(raw);
    pieces.splice(a.i,items.length,part);
  }
  begin(part);
  const local = n => normalize(part.raw.slice(0,Math.max(0,n-a.from))).length;
  part.input.focus({preventScroll:true});
  part.input.setSelectionRange(local(start),local(end));
  return part;
}
// Measure a character in the textarea's flow without moving its selection.
function textareaCaretRect(input,offset) {
  const style = getComputedStyle(input);
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;';
  for (const name of ['font','lineHeight','letterSpacing','tabSize','padding','textAlign','direction',
                       'wordSpacing','wordBreak','lineBreak','overflowWrap','whiteSpace']) {
    probe.style[name] = style[name];
  }
  probe.style.width = input.clientWidth + 'px';
  probe.style.whiteSpace = input.wrap === 'off' ? 'pre' : 'pre-wrap';
  probe.setAttribute('aria-hidden','true');
  const tail = document.createElement('span');
  tail.textContent = input.value.slice(offset) || '\u200b';
  probe.append(input.value.slice(0,offset),tail);
  document.body.append(probe);
  const rect = tail.getClientRects()[0];
  probe.remove();
  if (!rect) return null;
  return {top:input.getBoundingClientRect().top + rect.top - input.scrollTop, left:rect.left, height:rect.height};
}
function revealEditRange(start,end) {
  const part = editRange(start,end);
  if (!part) return;
  const input = part.input, box = input.getBoundingClientRect();
  const main = document.querySelector('main'), view = main.getBoundingClientRect();
  const rect = textareaCaretRect(input,input.selectionStart);
  if (!rect) return;
  if (rect.top < view.top || rect.top + rect.height > view.bottom)
    main.scrollTop += rect.top - view.top - view.height / 3;
  if (input.wrap === 'off' && (rect.left < input.scrollLeft || rect.left >= input.scrollLeft + box.width))
    input.scrollLeft = Math.max(0,rect.left-box.width/3);
}
function applyTextRange(start,end,replacement,keepRendered = true) {
  if (readingLocked) return false;
  finishCellEdit();
  const doc = body(), removed = doc.slice(start,end);
  if (removed === replacement) return false;
  remember(start,removed,replacement,keepRendered);
  documentChanged(start,removed,replacement);
  display(doc.slice(0,start) + replacement + doc.slice(end));
  return true;
}
function replaceRange(start,end,replacement,selectReplacement = true) {
  if (!applyTextRange(start,end,replacement,false)) return;
  editRange(selectReplacement ? start : start+replacement.length,start+replacement.length);
}

function selectAllText() {
  const target = document.activeElement;
  if (target.matches('input,textarea') && (!target.closest('#paper') || target === cellEdit?.input || temporaryPart)) {
    target.select();
    return;
  }
  if (target.closest('dialog')) return;
  const preview = target.closest('#excerpt,#answer');
  const selection = window.getSelection();
  selection.removeAllRanges();
  if (preview || (readingLocked && !sourceMode)) {
    const range = document.createRange();
    range.selectNodeContents(preview || $('paper'));
    selection.addRange(range);
    return;
  }
  editRange(0,body().length);
  followManuscriptSelection(true);
}

function paperKeys(event) {
  if (event.isComposing || event.keyCode === 229) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey && !event.altKey && !event.shiftKey && key === 'a') {
    event.preventDefault(); selectAllText(); return;
  }
  const field = event.target.closest('input,textarea');
  if (field && !field.closest('#paper')) return;
  if (document.querySelector('dialog[open]')) return;
  if (readingLocked && !temporaryPart) return;
  if (event.ctrlKey && !event.altKey) {
    if (key === 'z' || key === 'y') {
      event.preventDefault(); historyStep(key === 'y' || event.shiftKey); return;
    }
    if (key === 'v' && !field) {
      const sel = documentSelection();
      if (sel) editRange(...sel); // Native paste targets the newly focused textarea.
    }
  }
  if (cellEdit || temporaryPart) return;
  if (!field && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const sel = documentSelection();
    if (sel && (event.key.length === 1 || ['Backspace','Delete','Enter'].includes(event.key))) {
      editRange(...sel);
    }
  }
  if (!active || field !== active.input || sourceMode || event.ctrlKey || event.altKey) return;
  const input = active.input;
  const before = ['ArrowLeft','ArrowUp','Backspace'].includes(event.key);
  const after = ['ArrowRight','ArrowDown','Delete'].includes(event.key);
  const edge = before ? input.selectionStart === 0 : input.selectionEnd === input.value.length;
  if (!(before || after) || !edge || (!event.shiftKey && input.selectionStart !== input.selectionEnd)) return;
  const index = pieces.indexOf(active);
  const neighbor = before ? pieces.slice(0,index).reverse().find(p=>p.el) : pieces.slice(index+1).find(p=>p.el);
  if (!neighbor) return;
  const [start,end] = documentSelection();
  event.preventDefault();
  if (event.key === 'Backspace' || event.key === 'Delete') {
    const target = before ? baseOf(neighbor)+neighbor.raw.length : baseOf(neighbor);
    replaceRange(Math.min(start,target),Math.max(end,target),'');
  } else {
    const target = before ? baseOf(neighbor)+neighbor.raw.length : baseOf(neighbor);
    const part = event.shiftKey ? editRange(Math.min(start,target),Math.max(end,target)) : editRange(target,target);
    part?.el.scrollIntoView({block:'nearest'});
  }
}
document.addEventListener('keydown',paperKeys);
