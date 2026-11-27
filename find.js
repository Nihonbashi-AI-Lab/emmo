const findBar = document.getElementById('findbar');
const queryInput = document.getElementById('query');
let hits = [], hitIndex = 0, findFrame, returnFocus;
let mirror, returnSelection;

function clearFindPaint() {
  CSS.highlights.delete('find-current');
  mirror?.remove();
  mirror = null;
}

function renderedHits(pattern) {
  const result = [];
  for (const block of document.querySelectorAll('#paper .block')) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let group, nodes = [], text = '';
    function collect() {
      let i = 0;
      for (const match of text.matchAll(pattern)) {
        const end = match.index + match[0].length;
        while (nodes[i].end <= match.index) i++;
        const first = nodes[i];
        while (nodes[i].end < end) i++;
        const last = nodes[i];
        const range = new Range();
        range.setStart(first.node, match.index - first.start);
        range.setEnd(last.node, end - last.start);
        result.push({ range, block });
      }
      text = ''; nodes = [];
    }
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement.closest('p,li,td,th,pre,h1,h2,h3,h4,h5,h6');
      if (parent !== group) { collect(); group = parent; }
      const start = text.length;
      text += node.data;
      nodes.push({ node, start, end: text.length });
    }
    collect();
  }
  return result;
}

function rebuildFind(reveal = false) {
  clearFindPaint();
  hits = [];
  if (findBar.hidden) return;
  const query = queryInput.value;
  if (query) {
    const pattern = new RegExp(RegExp.escape(query), 'giu');
    hits = sourceMode
      ? Array.from(active.input.value.matchAll(pattern), m => ({ start: m.index, end: m.index + m[0].length }))
      : renderedHits(pattern);
  }
  hitIndex = Math.max(0, Math.min(hitIndex, hits.length - 1));
  showFindHit(reveal);
}

function scheduleFind() {
  if (findBar.hidden) return;
  cancelAnimationFrame(findFrame);
  findFrame = requestAnimationFrame(() => rebuildFind());
}

function sourceHit(hit, reveal) {
  const input = active.input;
  const lineStart = input.value.slice(0, hit.start).lastIndexOf('\n') + 1;
  const row = input.value.slice(0,lineStart).split('\n').length - 1;
  mirror = document.createElement('div');
  mirror.className = 'find-line';
  mirror.setAttribute('aria-hidden','true');
  mirror.style.left = input.offsetLeft + 'px';
  mirror.style.top = row * parseFloat(getComputedStyle(input).lineHeight) + 'px';
  mirror.style.width = input.clientWidth + 'px';
  mirror.append(document.createTextNode(input.value.slice(lineStart,hit.start)));
  const mark = document.createElement('mark');
  mark.textContent = input.value.slice(hit.start,hit.end);
  const lineEnd = input.value.indexOf('\n',hit.end);
  mirror.append(mark, document.createTextNode(input.value.slice(hit.end,lineEnd < 0 ? undefined : lineEnd)));
  input.before(mirror);
  if (reveal) {
    const x = mark.offsetLeft;
    if (x < input.scrollLeft || x + mark.offsetWidth > input.scrollLeft + input.clientWidth)
      input.scrollLeft = Math.max(0,x - input.clientWidth / 3);
  }
  mirror.scrollLeft = input.scrollLeft;
  input.onscroll = () => { if (mirror) mirror.scrollLeft = input.scrollLeft; };
  return mark.getBoundingClientRect();
}

function showFindHit(reveal) {
  clearFindPaint();
  const hit = hits[hitIndex];
  $('matches').textContent = queryInput.value ? (hit ? (hitIndex+1) + ' / ' + hits.length : '0 件') : '';
  $('previous').disabled = $('next').disabled = !hit;
  if (!hit) return;
  const previousLeft = sourceMode ? active.input.scrollLeft : 0;
  let rect;
  if (sourceMode) rect = sourceHit(hit,reveal);
  else {
    CSS.highlights.set('find-current',new Highlight(hit.range));
    rect = hit.range.getBoundingClientRect();
  }
  const main = document.querySelector('main'), viewport = main.getBoundingClientRect();
  const previousTop = main.scrollTop;
  if (reveal && (rect.top < viewport.top || rect.bottom > viewport.bottom))
    main.scrollTop += rect.top - viewport.top - viewport.height / 3;
  if (reveal && (Math.abs(previousTop-main.scrollTop) > 1 ||
      (sourceMode && previousLeft !== active.input.scrollLeft))) rememberFindJump();
}

featureCommands.register('find', openFind);
function openFind() {
  finishCellEdit();
  if (findBar.hidden) {
    findDeparture = readingDeparture();
    returnFocus = document.activeElement;
    returnSelection = active && document.activeElement === active.input ? documentSelection() : null;
  }
  findBar.hidden = false;
  queryInput.focus();
  queryInput.select();
  rebuildFind(true);
}
function closeFind(editHit = true) {
  const hit = hits[hitIndex];
  findBar.hidden = true;
  findDeparture = null;
  clearFindPaint();
  hits = [];
  if (!editHit) return;
  if (readingLocked && !sourceMode) {
    if (hit) {
      hit.block.focus({preventScroll:true});
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(hit.range);
    }
    return;
  }
  let range;
  if (hit && sourceMode) {
    range = [hit.start,hit.end].map(n => offsetInRaw(active.raw,n));
  } else if (hit) {
    range = rawRangeForDisplay(hit.range);
    // A rendered match may cross inline Markdown delimiters. Position the
    // caret without selecting unseen markup for replacement in that case.
    if (range && normalize(body().slice(...range)) !== hit.range.toString()) range[1] = range[0];
  } else range = returnSelection;
  if (range) revealEditRange(...range);
  else (hit?.block || (returnFocus?.isConnected ? returnFocus : lastPart?.el))?.focus({preventScroll:true});
}
function stepFind(direction) {
  if (!hits.length) return;
  hitIndex = (hitIndex + direction + hits.length) % hits.length;
  showFindHit(true);
}
queryInput.oninput = () => { hitIndex = 0; rebuildFind(true); };
findBar.addEventListener('keydown',e => {
  if (e.key === 'Enter' && e.target === queryInput && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault(); stepFind(e.shiftKey ? -1 : 1);
  }
});
document.addEventListener('keydown',e => {
  if (!findBar.hidden && e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault(); closeFind();
  }
});
document.getElementById('previous').onclick = () => stepFind(-1);
document.getElementById('next').onclick = () => stepFind(1);
document.getElementById('close-find').onclick = closeFind;
document.getElementById('paper').addEventListener('pointerdown',() => {
  if (!findBar.hidden) closeFind(false);
});
