// The trail belongs to the open manuscript. A find session adds at most one return point.
const readingTrail = [];
let findDeparture = null;

function trackedReadingLocations() {
  return findDeparture ? [...readingTrail,findDeparture] : readingTrail;
}

function syncReturnButton() {
  const button = $('return-reading'), place = readingTrail.at(-1);
  window.memo.enableReadingBack(!!place);
  button.hidden = !place;
  button.title = place?.label ? place.label + ' に戻る（Alt+←）' : '読書位置に戻る（Alt+←）';
}

function rememberDeparture(place) {
  if (!place) return;
  const last = readingTrail.at(-1);
  if (last && last.offset === place.offset && Math.abs(last.top-place.top) < 2) return;
  readingTrail.push(place);
  if (readingTrail.length > 32) readingTrail.shift();
  syncReturnButton();
}

function readingDeparture() {
  const place = captureReadingLocation();
  if (place) place.label = $('reading-position').textContent || '';
  return place;
}

function rememberFindJump() {
  rememberDeparture(findDeparture);
  findDeparture = null;
}

function clearReadingTrail() {
  readingTrail.length = 0;
  findDeparture = null;
  syncReturnButton();
}

function returnToReading() {
  if (busy || !readingTrail.length || $('chapter-dialog').open || fontDialog.open) return;
  if (!findBar.hidden) closeFind(false);
  restoreReadingLocation(readingTrail.pop());
  syncReturnButton();
}

function manuscriptLineStarts(text) {
  const lineStarts = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/g)) lineStarts.push(match.index+match[0].length);
  return lineStarts;
}
function manuscriptChapters(text) {
  const lineStarts = manuscriptLineStarts(text);
  const tokens = md.parse(text,{});
  const entries = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'heading_open' || token.level !== 0) continue;
    const title = tokens[i+1].children.map(child => {
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
      return child.content;
    }).join('').trim() || '（無題の見出し）';
    entries.push({title,level:Number(token.tag.slice(1)),offset:lineStarts[token.map[0]]});
  }
  return entries;
}

function openChapterNavigation() {
  if (busy || plainMode || $('chapter-dialog').open || fontDialog.open) return;
  if (!findBar.hidden) closeFind(false);
  const departure = readingDeparture();
  const priorFocus = document.activeElement;
  const editingSelection = active && priorFocus === active.input ? documentSelection() : null;
  const selectionDirection = editingSelection && priorFocus.selectionDirection;
  const selection = getSelection();
  const displaySelection = !selection.isCollapsed && $('paper').contains(selection.anchorNode) &&
    $('paper').contains(selection.focusNode) ? {
      anchor:selection.anchorNode,start:selection.anchorOffset,focus:selection.focusNode,end:selection.focusOffset
    } : null;
  const entries = manuscriptChapters(body());
  const current = entries.findLastIndex(entry => entry.offset <= (departure?.offset ?? 0));
  showChapterPicker(entries,current,index => {
    const entry = entries[index];
    const previousTop = manuscriptView.scrollTop;
    if (restoreReadingLocation({offset:entry.offset,top:8}) &&
        (Math.abs(manuscriptView.scrollTop-previousTop)>1 || departure?.offset !== entry.offset)) {
      rememberDeparture(departure);
    }
  },() => {
    if (departure) restoreReadingLocation(departure);
    if (editingSelection) {
      if (!departure?.editing) {
        const part = editRange(...editingSelection);
        if (part) part.input.selectionDirection = selectionDirection;
      }
    } else {
      if (priorFocus.isConnected) priorFocus.focus({preventScroll:true});
      if (displaySelection?.anchor.isConnected && displaySelection.focus.isConnected) {
        const {anchor,start,focus,end} = displaySelection;
        getSelection().setBaseAndExtent(anchor,start,focus,end);
      }
    }
  });
}
