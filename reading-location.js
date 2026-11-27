// Keep positions in the same raw UTF-16 coordinates as the editor's undo stack.
function moveReadingLocations(start, removed, inserted) {
  if (removed === inserted) return;
  const locations = new Set(trackedReadingLocations());
  for (const mark of locations) {
    if (mark.editing) {
      locations.add(mark.editing.start);
      locations.add(mark.editing.end);
    }
  }
  if (!locations.size) return;
  let spans;
  for (const location of locations) {
    const at = location.offset - start;
    if (at < 0) continue;
    if (at >= removed.length) {
      location.offset += inserted.length - removed.length;
      continue;
    }
    // A whole-manuscript revision can change both sides of an untouched
    // paragraph. Follow that paragraph through the unchanged spans.
    spans ??= window.Diff.diffChars(removed,inserted,{maxEditLength:512,timeout:70}) || [];
    let from = 0, to = 0;
    for (const span of spans) {
      if (span.added) { to += span.value.length; continue; }
      if (at < from + span.value.length) {
        if (!span.removed) to += at-from;
        break;
      }
      from += span.value.length;
      if (!span.removed) to += span.value.length;
    }
    if (!spans.length) {
      // A large rewrite can exceed the diff budget while leaving the reader's
      // passage untouched. Match its surrounding text only when it is unique.
      const left = Math.max(0,at-48);
      const passage = removed.slice(left,at+48);
      const match = inserted.indexOf(passage);
      if (match >= 0 && inserted.indexOf(passage,match+1) === -1) {
        location.offset = start+match+at-left;
        continue;
      }
      let suffix = 0, prefix = 0;
      while (suffix < removed.length && suffix < inserted.length &&
             removed[removed.length-1-suffix] === inserted[inserted.length-1-suffix]) suffix++;
      while (prefix < at && prefix < inserted.length-suffix && removed[prefix] === inserted[prefix]) prefix++;
      to = at >= removed.length-suffix ? at+inserted.length-removed.length : prefix;
    }
    location.offset = start+to;
  }
}

function captureReadingLocation() {
  const view = manuscriptView.getBoundingClientRect();
  if (sourceMode && active) {
    const input = active.input, text = input.value;
    const height = parseFloat(getComputedStyle(input).lineHeight);
    const lines = text.split('\n');
    const row = Math.min(visibleSourceRow(),lines.length-1);
    let index = 0;
    for (let i=0; i<row; i++) index += lines[i].length+1;
    return {offset:offsetInRaw(active.raw,index), top:input.getBoundingClientRect().top-view.top+row*height-input.scrollTop,
      horizontal:input.scrollLeft};
  }
  const part = pieces.find(p => p.el && p.el.getBoundingClientRect().bottom > view.top);
  if (!part) return null;
  const box = part.el.getBoundingClientRect();
  const location = {offset:baseOf(part),top:box.top-view.top};
  if (part === active) {
    const input = part.input;
    const base = location.offset;
    const rawPosition = index => base + offsetInRaw(part.raw,index);
    location.editing = {start:{offset:rawPosition(input.selectionStart)}, end:{offset:rawPosition(input.selectionEnd)},
      direction:input.selectionDirection};
    // The viewport may be much farther down than the caret in a tall editor.
    const y = Math.min(Math.max(view.top,box.top)+8,box.bottom-1);
    const point = document.caretPositionFromPoint(box.left+Math.min(40,box.width/2),y);
    if (point?.offsetNode === input) {
      const line = textareaCaretRect(input,point.offset);
      if (line) { location.offset = rawPosition(point.offset); location.lineTop = line.top-view.top; }
    }
    return location;
  }
  if (box.top >= view.top) return location;
  // A single list, code fence or paragraph may be several screens tall.
  // Use the first visible text line so changing the window width preserves it.
  const y = Math.min(view.top+4,box.bottom-1);
  const point = document.caretPositionFromPoint(box.left+2,y);
  if (!point || point.offsetNode.nodeType !== Node.TEXT_NODE || !part.el.contains(point.offsetNode)) return location;
  const node = point.offsetNode;
  const local = renderedOffset(part,node,point.offset);
  if (local === null) return location;
  const range = document.createRange();
  range.setStart(node,point.offset); range.collapse(true);
  const rect = range.getBoundingClientRect();
  if (!rect.height) return location;
  let index = 0;
  const walker = document.createTreeWalker(part.el,NodeFilter.SHOW_TEXT);
  while (walker.nextNode() && walker.currentNode !== node) index++;
  location.offset += local;
  location.textNode = index;
  location.lineTop = rect.top-view.top;
  return location;
}

function restoreReadingLocation(location) {
  if (!location) return false;
  const view = manuscriptView.getBoundingClientRect();
  if (sourceMode && active) {
    const input = active.input;
    const before = normalize(active.raw.slice(0,location.offset));
    const row = before.split('\n').length-1;
    input.focus({preventScroll:true});
    if (location.editing) {
      const relative = marker => normalize(active.raw.slice(0,marker.offset)).length;
      input.setSelectionRange(relative(location.editing.start),relative(location.editing.end),location.editing.direction);
    } else input.setSelectionRange(before.length,before.length);
    input.scrollLeft = location.horizontal || 0;
    const y = input.getBoundingClientRect().top + row*parseFloat(getComputedStyle(input).lineHeight) - input.scrollTop;
    manuscriptView.scrollTop += y-view.top-(location.lineTop ?? location.top);
    return true;
  }
  active?.input.blur();
  if (location.editing && !readingLocked) {
    const {start,end,direction} = location.editing;
    const part = editRange(Math.min(start.offset,location.offset),Math.max(end.offset,location.offset));
    if (!part) return false;
    const base = baseOf(part), input = part.input;
    const relative = offset => normalize(part.raw.slice(0,Math.max(0,offset-base))).length;
    input.setSelectionRange(relative(start.offset),relative(end.offset),direction);
    const line = location.lineTop === undefined ? null : textareaCaretRect(input,relative(location.offset));
    const y = line ? line.top-location.lineTop : part.el.getBoundingClientRect().top-location.top;
    manuscriptView.scrollTop += y-view.top;
    return true;
  }
  let base = 0, part;
  for (const candidate of pieces) {
    if (candidate.el) {
      part = candidate;
      if (location.offset <= base+candidate.raw.length) break;
    }
    base += candidate.raw.length;
  }
  if (!part) return false;
  let y = part.el.getBoundingClientRect().top, top = location.top;
  const local = Math.max(0,location.offset-base);
  if (location.textNode !== undefined || (location.horizontal !== undefined && local > 0)) {
    const walker = document.createTreeWalker(part.el,NodeFilter.SHOW_TEXT);
    let node;
    if (location.textNode !== undefined) {
      for (let i=0; i<=location.textNode; i++) node = walker.nextNode();
    } else {
      // A source-mode bookmark has a raw line offset but no rendered node.
      // Locate its text in display order, including lines inside fenced code.
      const text = normalize(part.raw);
      const target = normalize(part.raw.slice(0,local)).length;
      let cursor = 0;
      while ((node = walker.nextNode())) {
        if (!node.data.trim()) continue;
        const from = text.indexOf(node.data,cursor);
        if (from < 0) continue;
        cursor = from+node.length;
        if (target <= cursor) break;
      }
    }
    if (node) {
      const start = renderedOffset(part,node,0);
      const column = start === null ? -1 : normalize(part.raw.slice(start,Math.max(start,local))).length;
      if (column >= 0 && column <= node.length) {
        const range = document.createRange();
        range.setStart(node,column); range.collapse(true);
        const rect = range.getBoundingClientRect();
        if (rect.height) { y = rect.top; top = location.lineTop ?? location.top; }
      }
    }
  }
  getSelection().removeAllRanges();
  lastPart = part;
  part.el.focus({preventScroll:true});
  manuscriptView.scrollTop += y-view.top-top;
  return true;
}
