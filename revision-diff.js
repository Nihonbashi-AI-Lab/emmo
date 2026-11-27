const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
const sentences = new Intl.Segmenter('ja', { granularity: 'sentence' });
const diffLibrary = typeof module === 'object' && module.exports ? require('./vendor/jsdiff.min.js') : window.Diff;

// At a splice, a bare CR followed by a bare LF would collapse two logical
// line breaks into one Windows newline. Complete the trailing CR as CRLF.
function joinRaw(chunks) {
  const result = [];
  let endsInCR = false;
  for (const chunk of chunks) {
    if (!chunk) continue;
    if (endsInCR && chunk.startsWith('\n')) result.push('\n');
    result.push(chunk);
    endsInCR = chunk.endsWith('\r');
  }
  return result.join('');
}

// Diff normalized text, but address and splice only the original UTF-16 buffer.
// Equal text inside a change keeps its original CR, LF or CRLF as well.
function buildRevision(raw, reply, fallbackEol = '\n') {
  const original = raw.replace(/\r\n?/g,'\n'), revised = reply.replace(/\r\n?/g,'\n');
  const changes = [];
  const review = { original:raw, changes };
  if (original === revised) return review;

  const offsets = new Uint32Array(original.length + 1);
  let rawIndex = 0;
  for (let i = 0; i < original.length; i++) {
    offsets[i] = rawIndex;
    rawIndex += raw.startsWith('\r\n',rawIndex) ? 2 : 1;
  }
  offsets[original.length] = raw.length;
  let nextBreak = original.indexOf('\n'), previousBreak = -1;
  function lineEnding(at) {
    while (nextBreak >= 0 && nextBreak < at) {
      previousBreak = nextBreak;
      nextBreak = original.indexOf('\n',nextBreak + 1);
    }
    const index = nextBreak >= 0 ? nextBreak : previousBreak;
    return index < 0 ? fallbackEol : raw.slice(offsets[index],offsets[index+1]);
  }

  const fineDiffDeadline = performance.now() + 350;
  let cursor = 0, current = null, bridge = null;
  function change() {
    if (!current) {
      const start = offsets[cursor];
      current = { start,end:start,replacement:'',parts:[] };
      changes.push(current);
    }
    if (bridge) {
      current.parts.push({kind:'equal',text:bridge});
      current.replacement = joinRaw([current.replacement,raw.slice(current.end,offsets[cursor])]);
      current.end = offsets[cursor];
      bridge = null;
    }
    return current;
  }
  function remove(text) {
    if (!text) return;
    const h = change();
    h.parts.push({kind:'remove',text});
    cursor += text.length;
    h.end = offsets[cursor];
  }
  function insert(text, eol) {
    if (!text) return;
    const h = change();
    h.parts.push({kind:'insert',text});
    h.replacement = joinRaw([h.replacement,text.replace(/\n/g,eol)]);
  }
  function equal(text) {
    if (!text) return;
    // Keep nearby edits to a phrase together; use unchanged sentence/line
    // endings or a long unchanged passage as a natural decision boundary.
    if (current && !/[\n。！？!?]|\.\s/.test(text) && text.length < 18) {
      bridge = text;
    } else finish();
    cursor += text.length;
  }
  function finish() {
    current = null;
    bridge = null;
  }
  function refine(before, after) {
    if (before === after) { cursor += before.length; return; }
    if (!before || !after) {
      const eol = lineEnding(cursor);
      remove(before); insert(after,eol); finish();
      return;
    }

    const split = s => Array.from(graphemes.segment(s), segment => segment.segment);
    const a = split(before), b = split(after);
    let head = 0, tail = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head++;
    while (tail < a.length-head && tail < b.length-head && a[a.length-tail-1] === b[b.length-tail-1]) tail++;
    cursor += a.slice(0,head).join('').length;
    const left = a.slice(head,a.length-tail), right = b.slice(head,b.length-tail);
    const remaining = fineDiffDeadline - performance.now();
    const spans = remaining > 0 && diffLibrary.diffArrays(left,right,{maxEditLength:512,timeout:Math.min(60,remaining)});
    let eol = lineEnding(cursor);
    if (spans) {
      for (const span of spans) {
        const text = span.value.join('');
        if (span.removed) { eol = lineEnding(cursor); remove(text); }
        else if (span.added) insert(text,eol);
        else { equal(text); eol = lineEnding(cursor); }
      }
    } else {
      remove(left.join('')); insert(right.join(''),eol);
    }
    finish();
    if (tail) cursor += a.slice(-tail).join('').length;
  }

  function refineLine(before, after) {
    if (before === after) { cursor += before.length; return; }
    // A rewritten sentence terminator need not join the decisions on either
    // side. Pair sentence units only if their counts still align.
    if (!/[。！？!?\.]./u.test(before) || !/[。！？!?\.]./u.test(after)) { refine(before,after); return; }
    const units = s => Array.from(sentences.segment(s),part => part.segment);
    const a = units(before), b = units(after);
    if (a.length > 1 && a.length === b.length) {
      a.forEach((sentence,i) => refine(sentence,b[i]));
    } else refine(before,after);
  }

  const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
  const originalLines = lines(original), revisedLines = lines(revised);
  function changedLines(oldLines,newLines) {
    if (oldLines.length === newLines.length) {
      // Aligned replacements get independent decisions for consecutive table
      // rows, list entries and code lines, even if every line has changed.
      oldLines.forEach((line,i) => refineLine(line,newLines[i]));
    } else refine(oldLines.join(''),newLines.join(''));
  }
  const blocks = diffLibrary.diffArrays(originalLines,revisedLines,{maxEditLength:512,timeout:100});
  if (!blocks) {
    changedLines(originalLines,revisedLines);
    return review;
  }
  let oldLines = [], newLines = [];
  function flush() {
    changedLines(oldLines,newLines);
    oldLines = []; newLines = [];
  }
  for (const block of blocks) {
    if (block.removed) oldLines = block.value;
    else if (block.added) newLines = block.value;
    else { flush(); cursor += block.value.join('').length; }
  }
  flush();
  return review;
}

function applyRevision(review, selectedIndices) {
  const chunks = [];
  let cursor = 0;
  review.changes.forEach((change,index) => {
    if (selectedIndices.has(index)) {
      chunks.push(review.original.slice(cursor,change.start),change.replacement);
      cursor = change.end;
    }
  });
  chunks.push(review.original.slice(cursor));
  return joinRaw(chunks);
}

function renderRevision(review, oldPane, newPane) {
  const left = document.createDocumentFragment(), right = document.createDocumentFragment();
  let cursor = 0;
  function anchor(index, parts, side) {
    const element = document.createElement('span');
    element.className = 'revision-change';
    element.dataset.change = index;
    for (const part of parts) {
      if (part.kind === 'equal') element.append(part.text);
      if (part.kind !== side) continue;
      const mark = document.createElement(side === 'remove' ? 'del' : 'ins');
      mark.textContent = part.text;
      element.append(mark);
    }
    if (!element.hasChildNodes()) element.dataset.empty = 'true';
    return element;
  }
  review.changes.forEach((h,i) => {
    const same = review.original.slice(cursor,h.start);
    left.append(same,anchor(i,h.parts,'remove'));
    right.append(same,anchor(i,h.parts,'insert'));
    cursor = h.end;
  });
  const suffix = review.original.slice(cursor);
  left.append(suffix); right.append(suffix);
  oldPane.replaceChildren(left); newPane.replaceChildren(right);
}

if (typeof module === 'object' && module.exports) module.exports = {buildRevision,applyRevision};
