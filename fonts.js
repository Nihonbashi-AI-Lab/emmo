const fontDialog = document.getElementById('font-dialog');
const familyField = document.getElementById('font-family');
const sizeField = document.getElementById('font-size');
const fontDefaults = {family:'',size:16};
const fontKey = 'emmo.manuscript-font';
function validatedFont(value) {
  return {
    family: typeof value?.family === 'string' ? value.family.trim().slice(0,100) : '',
    size: Number.isInteger(value?.size) && value.size >= 10 && value.size <= 40 ? value.size : 16
  };
}
function setFontStyle(element,font) {
  const stack = font.family ? CSS.escape(font.family) + ', sans-serif' :
    '"Yu Gothic UI","Yu Gothic",Meiryo,system-ui,sans-serif';
  element.style.setProperty('--manuscript-family',stack);
  element.style.setProperty('--manuscript-size',font.size+'px');
}
let manuscriptFont = fontDefaults;
try { manuscriptFont = validatedFont(JSON.parse(localStorage.getItem(fontKey))); } catch {}
setFontStyle(document.documentElement,manuscriptFont);
function previewFont() {
  setFontStyle(document.getElementById('font-sample'),validatedFont({family:familyField.value,size:sizeField.valueAsNumber}));
}
function fillFontFields(font) {
  familyField.value = font.family;
  sizeField.value = font.size;
  previewFont();
}
featureCommands.register('font', openFontDialog);
function openFontDialog() {
  fillFontFields(manuscriptFont);
  if (!fontDialog.open) fontDialog.showModal();
}
fontDialog.addEventListener('keydown',e => e.stopPropagation());
fontDialog.addEventListener('input',previewFont);
document.getElementById('font-reset').onclick = () => fillFontFields(fontDefaults);
document.getElementById('font-cancel').onclick = () => fontDialog.close();
document.getElementById('font-form').onsubmit = e => {
  e.preventDefault();
  manuscriptFont = validatedFont({family:familyField.value,size:sizeField.valueAsNumber});
  localStorage.setItem(fontKey,JSON.stringify(manuscriptFont));
  setFontStyle(document.documentElement,manuscriptFont);
  fontDialog.close();
};
