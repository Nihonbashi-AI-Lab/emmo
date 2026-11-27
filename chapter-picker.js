function chapterChoices(entries) {
  const path = [], titles = new Map(), paths = new Map();
  const choices = entries.map(({title,level},index) => {
    const name = title || '（無題の見出し）';
    while (path.length && path.at(-1).level >= level) path.pop();
    const parents = path.map(heading => heading.name);
    const key = JSON.stringify([...parents,name]);
    const occurrence = (paths.get(key) || 0) + 1;
    paths.set(key,occurrence);
    titles.set(name,(titles.get(name) || 0) + 1);
    path.push({name,level});
    return {index,name,parents,key,occurrence,depth:parents.length};
  });
  return choices.map(({index,name,parents,key,occurrence,depth}) => {
    const context = titles.get(name) > 1 ? [...parents] : [];
    if (paths.get(key) > 1) context.push(occurrence + ' / ' + paths.get(key));
    return {index,name,depth,detail:context.join(' › '),
      searchName:name.normalize('NFKC').toLowerCase(),
      searchPath:[...parents,name].join(' ').normalize('NFKC').toLowerCase()};
  });
}

function showChapterPicker(entries,currentIndex,onChoose,onCancel) {
  const dialog = document.getElementById('chapter-dialog');
  if (dialog.open) return;
  const query = document.getElementById('chapter-query');
  const list = document.getElementById('chapter-list');
  const empty = document.getElementById('chapter-empty');
  const choices = chapterChoices(entries);
  const listeners = new AbortController();
  const options = {signal:listeners.signal};
  let filtered = [], activeRow = -1, composing = false;

  function finish(index) {
    listeners.abort();
    dialog.close();
    list.replaceChildren();
    query.removeAttribute('aria-activedescendant');
    if (index === undefined) onCancel?.();
    else onChoose(index);
  }
  function highlight(row) {
    if (!filtered.length) return;
    list.children[activeRow]?.setAttribute('aria-selected','false');
    activeRow = Math.max(0,Math.min(row,filtered.length-1));
    const option = list.children[activeRow];
    option.setAttribute('aria-selected','true');
    query.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView({block:'nearest'});
  }
  function render() {
    const words = query.value.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
    filtered = words.length ? choices.filter(choice => words.some(word => choice.searchName.includes(word)) &&
      words.every(word => choice.searchPath.includes(word))) : choices;
    activeRow = -1;
    query.removeAttribute('aria-activedescendant');
    const rows = document.createDocumentFragment();
    for (const choice of filtered) {
      const option = document.createElement('div');
      option.className = 'chapter-option';
      option.setAttribute('role','option');
      option.setAttribute('aria-selected','false');
      option.dataset.index = choice.index;
      option.id = 'chapter-option-' + choice.index;
      option.style.setProperty('--indent',choice.depth);
      const text = document.createElement('div');
      const name = document.createElement('span');
      name.className = 'chapter-name'; name.textContent = choice.name;
      text.append(name);
      if (choice.detail) {
        const detail = document.createElement('small');
        detail.className = 'chapter-context'; detail.textContent = choice.detail;
        text.append(detail);
      }
      option.append(text);
      if (choice.index === currentIndex) {
        const label = document.createElement('small');
        label.className = 'chapter-current'; label.textContent = '現在地';
        option.setAttribute('aria-current','location');
        option.append(label);
      }
      rows.append(option);
    }
    list.replaceChildren(rows);
    empty.hidden = filtered.length !== 0;
    empty.textContent = empty.hidden ? '' : choices.length ? '一致する見出しがありません。' : 'この原稿には見出しがありません。';
    highlight(filtered.findIndex(choice => choice.index === currentIndex));
  }

  query.value = '';
  dialog.showModal();
  query.focus({preventScroll:true});
  render();
  query.addEventListener('input',render,options);
  query.addEventListener('compositionstart',() => { composing = true; },options);
  query.addEventListener('compositionend',() => { composing = false; },options);
  dialog.addEventListener('keydown',event => {
    event.stopPropagation();
    if (composing || event.isComposing || event.keyCode === 229) return;
    if (event.target !== query || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      highlight(activeRow + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && filtered[activeRow]) {
      event.preventDefault(); finish(filtered[activeRow].index);
    }
  },options);
  dialog.addEventListener('cancel',event => {
    event.preventDefault();
    if (!composing) finish();
  },options);
  document.getElementById('close-chapters').addEventListener('click',() => finish(),options);
  list.addEventListener('click',event => {
    const option = event.target.closest('[role="option"]');
    if (option) finish(Number(option.dataset.index));
  },options);
}

const outlineButton = document.getElementById('open-outline');
const readingBackButton = document.getElementById('return-reading');
outlineButton.onmousedown = readingBackButton.onmousedown = event => event.preventDefault();
outlineButton.onclick = () => openChapterNavigation();
readingBackButton.onclick = () => returnToReading();
