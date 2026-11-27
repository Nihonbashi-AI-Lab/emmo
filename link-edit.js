const linkDialog = document.getElementById('link-dialog');
let linkSession = null;

function manuscriptLinks(markdown) {
  const template = document.createElement('template');
  template.innerHTML = md.render(markdown,{});
  return [...template.content.querySelectorAll('a')].map(a=>({label:a.textContent,href:a.getAttribute('href')}));
}

// Verify a candidate against the rendered link at this precise index. The same
// address can occur in code, image markup, other links, or a shared definition.
function locateLinkDestination(doc, links, index) {
  const href = links[index].href;
  const probe = 'https://emmo.invalid/'+crypto.randomUUID();
  for (const m of doc.matchAll(/\]\(|\]:|</g)) {
    const auto = m[0] === '<';
    let start = auto ? m.index : m.index+2;
    if (!auto) while (/\s/.test(doc[start] || '')) start++;
    const result = md.helpers.parseLinkDestination(doc,start,doc.length);
    const empty = !auto && m[0] === '](' && doc[start] === ')';
    if (!result.ok && !empty) continue;
    const end = empty ? start : result.pos;
    const value = empty ? '' : result.str;
    const normalized = md.normalizeLink(value);
    if (normalized !== href && (!auto || 'mailto:'+normalized !== href)) continue;
    const wrapped = doc[start] === '<';
    const marker = wrapped ? '<'+probe+'>' : probe;
    const checked = manuscriptLinks(doc.slice(0,start)+marker+doc.slice(end));
    if (checked.length === links.length && checked[index].href === probe) {
      const affected = checked.flatMap((link,i)=>link.href === probe ? [i] : []);
      return {start,end,auto,wrapped,value,affected};
    }
  }
  return null;
}

featureCommands.register('links', openLinks);
function openLinks(clicked) {
  if (plainMode || busy || linkDialog.open) return;
  finishCellEdit();
  if (!sourceMode) active?.input.blur();
  const doc = body(), links = manuscriptLinks(doc);
  const select = $('link-list');
  select.replaceChildren(...links.map((link,i)=>new Option(link.label+' — '+link.href,String(i))));
  if (clicked) {
    const i = [...$('paper').querySelectorAll('a')].indexOf(clicked);
    if (i<0 || links[i]?.href !== clicked.getAttribute('href') || links[i].label !== clicked.textContent) return;
    select.value = String(i);
  }
  linkSession = {doc,links,revision,target:null};
  linkDialog.showModal();
  showLinkDestination();
  if (links.length) $('link-address').focus();
}

function showLinkDestination() {
  const s = linkSession, index = $('link-list').selectedIndex;
  const link = s.links[index];
  s.target = link && locateLinkDestination(s.doc,s.links,index);
  $('link-address').value = s.target?.value ?? link?.href ?? '';
  $('link-address').readOnly = !s.target || readingLocked;
  $('link-list').disabled = !link;
  $('link-note').textContent = !link ? 'この原稿にはリンクがありません。' :
    readingLocked ? '閲覧固定中です。' : !s.target ? 'リンク先をソースモードで編集できます。' :
    s.target.affected.length>1 ? 'この参照先を使う'+s.target.affected.length+'箇所に反映します。' : '';
  updateLinkButton();
}

function updateLinkButton() {
  const target = linkSession?.target, value = $('link-address').value.trim();
  $('link-apply').disabled = !target || readingLocked || !value || value === target.value;
  $('link-visit').disabled = !/^https?:\/\//i.test(value) || !URL.canParse(value);
}

function applyLinkDestination() {
  const s = linkSession, target = s?.target;
  if (!target || readingLocked || s.revision !== revision || s.doc !== body()) return;
  const value = $('link-address').value.trim(), href = md.normalizeLink(value);
  if (!value || !md.validateLink(href) || /[\x00-\x1f]/.test(value)) {
    $('link-note').textContent = 'リンク先の形式を確認してください。'; return;
  }
  const index = $('link-list').selectedIndex;
  // Keep a Japanese or relative address readable in the manuscript. The renderer
  // still normalizes the browser destination for the verification below.
  const address = /[\\<>]/.test(value) || (target.auto && /\s/.test(value)) ? href : value;
  let replacement = target.wrapped || /[\s()\\<>]/.test(value) ? '<'+address+'>' : address;
  let expected = href;
  if (target.auto && !/^[a-z][a-z\d+.-]+:/i.test(href)) {
    if (/^[^@\s]+@[^@\s]+$/.test(value)) expected = 'mailto:'+href;
    else replacement = '['+s.links[index].label.replace(/[[\]\\]/g,'\\$&')+'](<'+address+'>)';
  }
  const rendered = manuscriptLinks(s.doc.slice(0,target.start)+replacement+s.doc.slice(target.end));
  const affected = new Set(target.affected);
  if (rendered.length !== s.links.length ||
      rendered.some((link,i)=>link.href !== (affected.has(i) ? expected : s.links[i].href))) {
    $('link-note').textContent = 'この書き方でリンクを保持できません。リンク先を確認してください。'; return;
  }
  const place = readingDeparture();
  linkDialog.close();
  if (applyTextRange(target.start,target.end,replacement)) restoreReadingLocation(place);
}

document.getElementById('link-list').onchange = showLinkDestination;
document.getElementById('link-address').oninput = updateLinkButton;
document.getElementById('link-apply').onclick = applyLinkDestination;
document.getElementById('link-close').onclick = () => linkDialog.close();
document.getElementById('link-visit').onclick = () => {
  const url = $('link-address').value.trim();
  if (/^https?:\/\//i.test(url) && URL.canParse(url)) window.memo.visit(url).catch(fail);
};
linkDialog.addEventListener('close',() => {
  linkSession = null;
  $('link-list').replaceChildren(); $('link-address').value = '';
});
