// Locate cells using the renderer's row maps. Only the edited row is spliced
// back into the original source, so padding, alignment and line endings survive.
let cellEdit = null;

function tableRowParts(line, from) {
  const end = line.trimEnd().length;
  const leading = line[from] === '|';
  const trailing = line[end-1] === '|' && line[end-2] !== '\\';
  const limit = trailing ? end-1 : end;
  let start = from + Number(leading);
  const cells = [];
  for (let i=start; i<=limit; i++) {
    if (i !== limit && (line[i] !== '|' || line[i-1] === '\\')) continue;
    const raw = line.slice(start,i), trimmed = raw.trim();
    const at = start + (trimmed ? raw.indexOf(trimmed) : Math.min(1,raw.length));
    cells.push({start:at,end:at+trimmed.length,value:trimmed.replace(/\\\|/g,'|')});
    start = i+1;
  }
  return {from,limit,leading,trailing,cells};
}

function mapTableRows(part) {
  const rows = [...part.el.querySelectorAll('tr')], mapped = new Map();
  const lines = [...part.raw.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)];
  const tokens = md.parse(part.raw,{});
  let rowIndex = -1;
  for (let i=0; i<tokens.length; i++) {
    if (tokens[i].type !== 'tr_open') continue;
    rowIndex++;
    const source = lines[tokens[i].map?.[0]];
    if (!source || !rows[rowIndex]) continue;
    const line = source[0].replace(/[\r\n]+$/,''), values = [];
    while (tokens[++i].type !== 'tr_close') {
      if (tokens[i].type === 'inline') values.push(tokens[i].content);
    }
    let from = line.length-line.trimStart().length;
    // Nested quotes and lists contribute prefixes outside the first cell.
    while (from < line.length) {
      const layout = tableRowParts(line,from);
      if (values.every((value,j) => value === (layout.cells[j]?.value ?? ''))) {
        mapped.set(rows[rowIndex],{part,line,rowStart:source.index,layout,rowIndex});
        break;
      }
      const prefix = /^(?:>[ \t]*|(?:[-+*]|\d{1,9}[.)])[ \t]+)/.exec(line.slice(from));
      if (!prefix) break;
      from += prefix[0].length;
    }
  }
  return mapped;
}

function formatCellValue(line,layout,column,value) {
  const span = layout.cells[column];
  let start = span?.start ?? layout.limit;
  let next = line;
  if (value !== (span?.value ?? '')) {
    let before = line.slice(0,start), after = line.slice(span?.end ?? start);
    if (!span) {
      const separator = layout.trailing ? '| ' : ' | ';
      before += separator.repeat(column-layout.cells.length+1);
      if (layout.trailing) after = ' ' + after;
    }
    if (!layout.leading && column === 0 && (!value.trim() || /^[\s>#*+_~\x60=\[-]|^\d+[.)]\s/.test(value))) {
      before = before.slice(0,layout.from) + '| ' + before.slice(layout.from);
    }
    if (!layout.trailing && column >= layout.cells.length-1 && !value.trim()) after += ' |';
    if (value.endsWith('\\') && after.startsWith('|')) after = ' ' + after;
    start = before.length;
    next = before + value.replace(/\|/g,'\\|') + after;
  }
  return {line:next,contentStart:start};
}

function writeCellValue(edit, value) {
  const {part,rowStart} = edit;
  const {line:next,contentStart} = formatCellValue(edit.line,edit.layout,edit.column,value);
  edit.contentStart = contentStart;
  if (edit.current === next) return;
  part.raw = part.raw.slice(0,rowStart) + next + part.raw.slice(rowStart+edit.current.length);
  documentChanged(baseOf(part)+rowStart,edit.current,next);
  edit.current = next;
  status();
}

function cellSelection() {
  const edit = cellEdit;
  if (!edit || document.activeElement !== edit.input) return null;
  const base = baseOf(edit.part)+edit.rowStart+edit.contentStart;
  const offset = index => base + edit.input.value.slice(0,index).replace(/\|/g,'\\|').length;
  return [offset(edit.input.selectionStart),offset(edit.input.selectionEnd)];
}

function finishCellEdit(cancel = false) {
  const edit = cellEdit;
  if (!edit) return;
  cellEdit = null;
  if (cancel) writeCellValue(edit,edit.layout.cells[edit.column]?.value ?? '');
  else remember(baseOf(edit.part)+edit.rowStart,edit.line,edit.current,true);
  const template = document.createElement('template');
  edit.part.html = md.render(edit.part.raw,edit.part.env);
  template.innerHTML = edit.part.html;
  const fresh = template.content.querySelectorAll('tr')[edit.rowIndex]?.cells[edit.column];
  if (fresh) edit.cell.replaceChildren(...fresh.childNodes);
  else renderPart(edit.part,edit.part.html);
  if (temporaryPart === edit.part) temporaryPart = null;
}

function openTableCell(part, cell) {
  if (cellEdit?.cell === cell) return true;
  finishCellEdit();
  const row = mapTableRows(part).get(cell.parentElement);
  if (!row) return false;
  const edit = {...row,cell,column:cell.cellIndex};
  const input = document.createElement('input');
  input.className = 'table-cell-input';
  input.type = 'text';
  input.setAttribute('aria-label',(edit.rowIndex+1)+'行 '+(edit.column+1)+'列を編集');
  input.value = edit.layout.cells[edit.column]?.value ?? '';
  Object.assign(edit,{input,current:edit.line,contentStart:edit.layout.cells[edit.column]?.start ?? edit.layout.limit});
  cellEdit = edit;
  lastPart = part;
  input.style.width = Math.max(48,cell.getBoundingClientRect().width-25)+'px';
  cell.replaceChildren(input);
  input.focus({preventScroll:true});
  input.select();
  input.oninput = () => writeCellValue(edit,input.value);
  input.onblur = () => { if (cellEdit === edit) finishCellEdit(); };
  input.onkeydown = event => {
    if (event.isComposing || event.keyCode === 229 || !['Tab','Enter','Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const cells = [...cell.closest('table').querySelectorAll('th,td')];
    const next = event.key === 'Tab' ? cells[cells.indexOf(cell)+(event.shiftKey ? -1 : 1)] : null;
    finishCellEdit(event.key === 'Escape');
    if (next) {
      if (readingLocked) temporaryPart = part;
      openTableCell(part,next);
    } else part.el.focus({preventScroll:true});
  };
  return true;
}
