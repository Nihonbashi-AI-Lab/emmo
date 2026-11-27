let proposal = null;
let draggingManuscript = false;

function paragraphRange(doc, position) {
  if (position == null) return null;
  const normalized = normalize(doc), caret = normalize(doc.slice(0,position)).length;
  const gaps = /\n[ \t]*\n/g;
  const previous = [...normalized.slice(0,caret).matchAll(gaps)].at(-1);
  const next = normalized.slice(caret).search(gaps);
  return [offsetInRaw(doc,previous ? previous.index + previous[0].length : 0),
    next < 0 ? doc.length : offsetInRaw(doc,caret+next)];
}

// A browser selection touching the paper can include text that has no exact
// Markdown range. Keep that distinct from a manuscript with no selection.
function manuscriptTarget() {
  const cell = cellSelection();
  if (cell) return {range:cell};
  if (active && document.activeElement === active.input) return {range:documentSelection()};
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed || !sel.getRangeAt(0).intersectsNode($('paper'))) return null;
  const range = documentSelection();
  return {range:range && range[1] > range[0] ? range : null};
}

function readProposalTarget(p, target) {
  const range = target?.range, selected = range && range[1] > range[0];
  p.unmapped = !!target && !range;
  p.ranges.selection = selected ? range : null;
  p.ranges.paragraph = paragraphRange(p.doc,range?.[0] ?? (lastPart ? baseOf(lastPart) : null));
  p.observed = range ? range.join(',') : p.unmapped ? 'unmapped' : '';
  return p.unmapped || selected;
}

function followManuscriptSelection(freshGesture = false) {
  const p = proposal;
  if (!p || p.review || p.running || p.revision !== revision || draggingManuscript) return;
  const target = manuscriptTarget();
  if (!target || (!freshGesture && (target.range?.join(',') ?? 'unmapped') === p.observed)) return;
  if (readProposalTarget(p,target)) $('scope').value = 'selection';
  updateScope();
}

function openProposal() {
  if (plainMode) return;
  if (proposal) {
    followManuscriptSelection();
    (proposal.review ? $('dismiss') : $('instruction')).focus();
    return;
  }
  showProposalDraft(manuscriptTarget());
}

function showProposalDraft(target) {
  const doc = body();
  const keepInstruction = !!proposal;
  proposal = {doc,revision,ranges:{all:[0,doc.length]},running:false,reply:null};
  $('scope').value = readProposalTarget(proposal,target) ? 'selection' : 'all';
  $('proposal').hidden = false;
  if (!keepInstruction) $('instruction').value = '';
  $('revision-status').textContent = '';
  updateScope();
  $('instruction').focus();
}

function canRequestSelection() {
  return !plainMode && !busy && !proposal?.running && !proposal?.review;
}

function openSelectedProposal(target) {
  if (!canRequestSelection() || target?.revision !== revision || !Array.isArray(target.range)) return;
  const [start,end] = target.range;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end <= start || end > body().length) return;
  showProposalDraft({range:[start,end]});
  // A native popup can take focus or leave a different DOM selection behind.
  // Only a subsequent manuscript selection should change the preview.
  const visible = manuscriptTarget();
  if (visible) proposal.observed = visible.range?.join(',') ?? 'unmapped';
}

document.getElementById('paper').addEventListener('contextmenu',event => {
  if (!canRequestSelection()) return;
  const range = manuscriptTarget()?.range;
  if (!range || range[0] >= range[1]) return;
  if (event.button === 2) {
    const point = document.caretPositionFromPoint(event.clientX,event.clientY);
    if (!point) return;
    const input = cellEdit?.input || active?.input;
    if (input && document.activeElement === input) {
      if (point.offsetNode !== input || point.offset < input.selectionStart || point.offset > input.selectionEnd) return;
    } else if (!getSelection().getRangeAt(0).isPointInRange(point.offsetNode,point.offset)) return;
  }
  event.preventDefault();
  window.memo.showSelectionMenu(range,revision);
});

function updateScope() {
  const p = proposal;
  if (!p || p.running || p.review || p.revision !== revision) return;
  const kind = $('scope').value, range = p.ranges[kind];
  p.range = range;
  const markdown = range ? p.doc.slice(...range) : '';
  if (p.markdown !== markdown) $('excerpt').textContent = markdown;
  p.markdown = markdown;
  $('long-scope-note').hidden = kind !== 'all' || markdown.length < 10000;
  if (range) {
    const name = range[0] === 0 && range[1] === p.doc.length ? '原稿全文' : $('scope').selectedOptions[0].textContent;
    $('scope-label').textContent = '送信する原文：' + name + '（' + p.markdown.length.toLocaleString() + '文字）';
  } else if (kind === 'paragraph') {
    $('scope-label').textContent = '本文で対象の段落をクリックしてください。';
  } else {
    $('scope-label').textContent = p.unmapped ? '選択位置を特定できません。本文で選び直してください。' :
      '本文で送信したい箇所を選択してください。';
  }
  refreshProposal();
}

function refreshProposal() {
  const p = proposal;
  if (!p) return;
  const stale = p.revision !== revision, review = p.review;
  const count = review?.changes.length || 0;
  if (stale) $('revision-status').textContent = '原稿が変更されました。最新の原稿から依頼を開き直してください。';
  $('proposal').classList.toggle('reviewing',!!review);
  $('panel-title').textContent = review ? (p.demo ? '部分採用の練習' : '修正案を確認') : '原稿の修正を依頼';
  $('review-scope').textContent = review ? $('scope').selectedOptions[0].textContent : '';
  $('send').hidden = $('send-note').hidden = $('scope-row').hidden = $('instruction-row').hidden = !!review;
  $('send').disabled = stale || p.running || !p.markdown.trim() || !$('instruction').value.trim();
  $('scope').disabled = stale || p.running || !!review;
  $('instruction').disabled = p.running || !!review;
  $('answer-box').hidden = $('reject').hidden = !review;
  $('accept').hidden = $('change-bar').hidden = !count;
  $('dismiss').textContent = p.running ? '取り消す' : '閉じる';
  if (!count) return;
  $('change-pos').textContent = '変更 ' + (p.current+1) + ' / ' + count;
  $('prev-change').disabled = $('next-change').disabled = count === 1;
  $('include-change').checked = p.selected.has(p.current);
  $('mark-all').textContent = p.selected.size === count ? '選択を解除' : 'すべて選択';
  $('include-change').disabled = $('mark-all').disabled = stale;
  $('accept').disabled = stale || !p.selected.size || readingLocked;
  $('accept').title = readingLocked ? '閲覧固定を解除すると原稿に反映できます' : '';
  $('accept').textContent = p.selected.size + '件を原稿に反映';
  for (const marker of $('proposal').querySelectorAll('.revision-change')) {
    const chosen = p.selected.has(Number(marker.dataset.change));
    marker.classList.toggle('chosen-change',chosen);
    marker.title = chosen ? '採用する変更' : '未選択の変更';
  }
}

function revealChange() {
  const p = proposal;
  if (!p?.review || !p.review.changes.length) return;
  for (const id of ['excerpt','answer']) {
    const pane = $(id);
    const previous = pane.querySelector('.current-change');
    previous?.classList.remove('current-change');
    const marker = pane.querySelector('[data-change="' + p.current + '"]');
    marker.classList.add('current-change');
    const rect = marker.getBoundingClientRect(), view = pane.getBoundingClientRect();
    pane.scrollTop += rect.top - view.top - Math.max(6,(view.height - rect.height)/2);
  }
}

function selectChange(index) {
  const p = proposal;
  if (!p?.review) return;
  const count = p.review.changes.length;
  if (!count) return;
  p.current = (index + count) % count;
  refreshProposal();
  revealChange();
}

function showReview(p,reply,note = '') {
  const review = buildRevision(p.markdown,reply,newline);
  renderRevision(review,$('excerpt'),$('answer'));
  p.reply = reply;
  p.review = review;
  p.selected = new Set(review.changes.length === 1 ? [0] : []);
  p.current = 0;
  $('scope-label').textContent = '原文';
  $('revision-status').textContent = note + (review.changes.length
    ? '赤の取り消し線は削除、緑の下線は追加、チェックは採用' : '原文と同じ内容です。');
  refreshProposal();
  revealChange();
}

async function openReviewDemo() {
  if (busy) return;
  busy = true;
  try {
    if (body() !== original && !await window.memo.discard()) return;
    const doc = await window.memo.reviewDemo();
    load(doc);
    openProposal();
    $('scope').value = 'all';
    updateScope();
    proposal.demo = true;
    showReview(proposal,doc.reply);
    $('include-change').focus({preventScroll:true});
  } catch (error) { fail(error); } finally { busy = false; }
}

function dismissProposal() {
  if (proposal?.running) window.memo.cancelRevision().catch(fail);
  proposal = null;
  draggingManuscript = false;
  $('proposal').hidden = true;
  $('answer').textContent = $('excerpt').textContent = $('instruction').value = '';
}
async function sendRevision() {
  followManuscriptSelection();
  const p = proposal;
  if (!p || plainMode || p.review || p.running || p.revision !== revision ||
      !p.markdown.trim() || !$('instruction').value.trim()) return;
  p.running = true;
  $('revision-status').textContent = '修正案を待っています。「取り消す」で依頼を中断できます。';
  refreshProposal();
  $('dismiss').focus({preventScroll:true});
  try {
    const result = await window.memo.revise({markdown:p.markdown,instruction:$('instruction').value.trim()});
    if (p !== proposal) return;
    let reply = result.markdown;
    if (result.numbered) {
      // A selection can start or end in a paragraph. Keep the new list separate
      // from its neighbours, with every added break visible in the review.
      const [start,end] = p.range, before = p.doc.slice(0,start), after = p.doc.slice(end);
      if (/^1\. /.test(reply) && /\S[^\S\r\n]*$/u.test(before)) reply = newline+newline+reply;
      if (after.trim()) {
        const gap = (reply.match(/\s*$/u)[0]+after.match(/^\s*/u)[0]).replace(/\r\n?/g,'\n');
        if (!/\n[^\S\n]*\n/u.test(gap)) reply += gap.includes('\n') ? newline : newline+newline;
      }
    }
    showReview(p,reply,result.note);
    if (document.activeElement === document.body || $('proposal').contains(document.activeElement)) {
      (p.review.changes.length > 1 ? $('include-change') : p.review.changes.length ? $('accept') : $('dismiss')).focus({preventScroll:true});
    }
  } catch (error) {
    if (p === proposal) $('revision-status').textContent = error.message.replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
  } finally {
    p.running = false;
    if (p === proposal) refreshProposal();
  }
}
document.getElementById('ask').onmousedown = e => e.preventDefault();
document.getElementById('ask').onclick = openProposal;
document.getElementById('scope').onchange = updateScope;
document.getElementById('paper').addEventListener('pointerdown',event => {
  if (event.button === 0) draggingManuscript = !!proposal;
});
window.addEventListener('pointerup',event => {
  if (event.button !== 0 || (!draggingManuscript && !$('paper').contains(event.target))) return;
  draggingManuscript = false;
  followManuscriptSelection(true);
});
window.addEventListener('pointercancel',() => { draggingManuscript = false; });
// Capture the range before focus moves into a control and the editable paragraph re-renders.
document.getElementById('proposal').addEventListener('pointerdown',() => followManuscriptSelection(),true);
document.addEventListener('selectionchange',() => followManuscriptSelection());
document.getElementById('paper').addEventListener('select',() => followManuscriptSelection());
document.getElementById('paper').addEventListener('keyup',event => {
  if (event.shiftKey && event.key !== 'Shift') followManuscriptSelection(true);
});
document.getElementById('instruction').oninput = refreshProposal;
document.getElementById('dismiss').onclick = document.getElementById('reject').onclick = dismissProposal;
document.getElementById('send').onclick = sendRevision;
document.getElementById('prev-change').onclick = () => selectChange(proposal.current-1);
document.getElementById('next-change').onclick = () => selectChange(proposal.current+1);
document.getElementById('include-change').onchange = event => {
  const p = proposal;
  if (event.target.checked) p.selected.add(p.current);
  else p.selected.delete(p.current);
  refreshProposal();
};
document.getElementById('mark-all').onclick = () => {
  const p = proposal;
  p.selected = p.selected.size === p.review.changes.length ? new Set() : new Set(p.review.changes.keys());
  refreshProposal();
};
document.querySelector('.comparison').addEventListener('click',event => {
  const marker = event.target.closest('[data-change]');
  if (marker && window.getSelection().isCollapsed) selectChange(Number(marker.dataset.change));
});
document.getElementById('accept').onclick = () => {
  const p = proposal;
  if (!p?.review || !p.selected.size || p.revision !== revision || body() !== p.doc || plainMode || readingLocked) return;
  const [start,end] = p.range;
  const merged = applyRevision(p.review,p.selected);
  const suffix = p.doc.slice(end);
  const full = joinRaw([p.doc.slice(0,start),merged,suffix]);
  const replacement = full.slice(start,full.length-suffix.length);
  // Return to the current accepted change, or the nearest one the reader chose.
  let nearest, delta = 0, caret = start;
  p.review.changes.forEach((change,i) => {
    if (!p.selected.has(i)) return;
    if (nearest === undefined || Math.abs(i-p.current) < Math.abs(nearest-p.current)) {
      nearest = i;
      caret = start + change.start + delta;
    }
    delta += change.replacement.length - (change.end-change.start);
  });
  if (p.doc[start-1] === '\r' && merged.startsWith('\n')) caret++;
  dismissProposal();
  replaceRange(start,end,replacement,false);
  revealEditRange(caret,caret);
};
const proposalGrip = document.getElementById('proposal-grip');
const revisionPanel = document.getElementById('proposal');
let grabOffset;
function resizeProposal(height) {
  const percent = Math.min(80, Math.max(18, height / window.innerHeight * 100));
  revisionPanel.style.setProperty('--panel-height',percent + 'vh');
  revisionPanel.classList.add('resized');
}
proposalGrip.onpointerdown = e => {
  if (!e.isPrimary || e.button !== 0) return;
  grabOffset = revisionPanel.getBoundingClientRect().top - e.clientY;
  proposalGrip.setPointerCapture(e.pointerId);
};
proposalGrip.onpointermove = e => {
  if (grabOffset === undefined || !proposalGrip.hasPointerCapture(e.pointerId)) return;
  resizeProposal(revisionPanel.getBoundingClientRect().bottom - e.clientY - grabOffset);
};
proposalGrip.onlostpointercapture = () => { grabOffset = undefined; };
proposalGrip.onkeydown = e => {
  if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  resizeProposal(revisionPanel.offsetHeight + (e.key === 'ArrowUp' ? 24 : -24));
};
new ResizeObserver(() => {
  if (revisionPanel.hidden) return;
  const percent = Math.round(revisionPanel.offsetHeight / window.innerHeight * 100);
  proposalGrip.setAttribute('aria-valuenow',String(percent));
  proposalGrip.setAttribute('aria-valuetext',percent + '%');
}).observe(revisionPanel);

new ResizeObserver(revealChange).observe(document.getElementById('excerpt'));
