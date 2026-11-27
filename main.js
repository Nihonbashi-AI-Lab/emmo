const { app, BrowserWindow, Menu, protocol, shell, dialog, ipcMain, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const { reviseForReview, maxRevisionLength } = require('./claude');
const { localImage } = require('./images');
protocol.registerSchemesAsPrivileged([{scheme:'emmo-image',privileges:{standard:true,secure:true}}]);
let imageKey = '', pending;
ipcMain.handle('revise', async (_, payload) => {
  if (plainMode) throw new Error('プレーンテキストではClaudeへの送信は無効です。');
  if (pending) throw new Error('Claudeは依頼を処理中です。');
  pending = new AbortController();
  try { return await reviseForReview(payload,pending.signal); } finally { pending = null; }
});
ipcMain.handle('cancel-revision', () => pending?.abort());
ipcMain.handle('visit', async (_, address) => {
  const url = new URL(address);
  if (['https:','http:'].includes(url.protocol)) await shell.openExternal(url.href);
});
const { featureCommands } = require('./feature-commands');
const appIcon = path.join(__dirname, 'assets', 'emmo.ico');
app.setAppUserModelId('eMmo.Editor');
app.setName('eMmo');
let win, file, baseline;
const reviewClipboard = process.argv.slice(1).includes('--review-clipboard');
let clipboardSnapshot;
async function readStartupClipboard() {
  try { return await clipboard.readText(); } catch { return null; }
}
const markdown = { name: 'Markdown', extensions: ['md','markdown','mdown'] };
const plain = { name: 'テキスト', extensions: ['txt'] };
let plainMode = false, menu;
ipcMain.on('selection-menu', (event, target) => {
  const sender = event.sender;
  if (sender !== win?.webContents || plainMode) return;
  Menu.buildFromTemplate([
    {label:'選択範囲の修正を依頼', click:() => {
      if (!plainMode && !sender.isDestroyed()) sender.send('menu-action','revise-selection',target);
    }},
    {type:'separator'}, {label:'コピー',role:'copy'}
  ]).popup({window:win});
});
ipcMain.on('reading-back-enabled', (event, enabled) => {
  if (event.sender === win?.webContents) menu.getMenuItemById('reading-back').enabled = enabled === true;
});
function setPlain(value) {
  plainMode = value;
  if (value) pending?.abort();
  for (const id of ['paragraph','format','claude','source','outline']) menu.getMenuItemById(id).enabled = !value;
  menu.getMenuItemById('plain').checked = value;
  return value;
}
ipcMain.handle('set-plain', (_, value) => setPlain(value === true));
function newDocument(asPlain) {
  file = undefined; baseline = undefined; imageKey = randomUUID();
  const plain = setPlain(asPlain === true);
  return { body:'', name:plain ? '無題.txt' : '無題.md', imageKey, plain, untitled:true };
}
ipcMain.handle('new-document', (_, asPlain) => newDocument(asPlain));
ipcMain.on('reading-lock', (event, value) => {
  if (event.sender === win?.webContents) menu.getMenuItemById('reading-lock').checked = value === true;
});
ipcMain.handle('review-demo', () => {
  const sample = name => fs.readFileSync(path.join(__dirname,'examples',name),'utf8').replace(/^\uFEFF/,'');
  const body = sample('読書会の案内.md'), reply = sample('読書会の修正案.md');
  file = undefined; baseline = undefined; imageKey = randomUUID();
  return { body, reply, name:'読書会の案内（練習用）.md', imageKey, plain:setPlain(false), untitled:true };
});
function readDocument(name) {
  const bytes = fs.readFileSync(name);
  const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (body.includes('\0')) throw new Error('UTF-8のテキストファイルを選んでください。');
  file = name;
  baseline = bytes;
  imageKey = randomUUID();
  return { body, imageKey, plain:setPlain(/\.txt$/i.test(name)), name: path.basename(name) };
}

ipcMain.handle('open', () => {
  const paths = dialog.showOpenDialogSync(win, { filters:[{name:'Markdown・テキスト', extensions:[...markdown.extensions,'txt']},markdown,plain], properties:['openFile'] });
  return paths && readDocument(paths[0]);
});
ipcMain.handle('initial', async event => {
  if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame) return;
  if (reviewClipboard) {
    // Only this shortcut launch can consume the snapshot, once. Refreshing or
    // opening another manuscript must never read a later clipboard value.
    const snapshot = clipboardSnapshot;
    clipboardSnapshot = undefined;
    if (!snapshot) return;
    const text = await snapshot;
    if (text === null) throw new Error('コピーした文章を読み取れませんでした。文章をコピーし直して、専用ショートカットを開いてください。');
    if (text.length > maxRevisionLength) throw new Error('コピーした文章が20万文字を超えています。依頼する部分だけコピーして、専用ショートカットを開いてください。');
    if (!text.trim() || text.includes('\0')) throw new Error('クリップボードに依頼できる文章がありません。文章をコピーして、専用ショートカットを開いてください。');
    return {...newDocument(false),body:text,name:'コピーした文章.md',clipboardReview:true};
  }
  const arg = process.argv.slice(1).find(x => /\.(md|markdown|mdown|txt)$/i.test(x));
  return arg && readDocument(path.resolve(arg));
});
ipcMain.handle('discard', () => dialog.showMessageBoxSync(win, {
  message: '未保存の変更を破棄しますか？', buttons: ['編集に戻る', '破棄する'], cancelId: 0
}) === 1);
ipcMain.handle('save', (_, body, saveAs) => {
  const target = (!file || saveAs) ? dialog.showSaveDialogSync(win, {
    defaultPath: file || (plainMode ? '無題.txt' : '無題.md'), filters:plainMode ? [plain,markdown] : [markdown,plain]
  }) : file;
  if (!target) return;
  const same = file && path.resolve(target).toLowerCase() === path.resolve(file).toLowerCase();
  const bom = baseline?.subarray(0, 3).equals(Buffer.from([239, 187, 191])) ? '\ufeff' : '';
  const next = Buffer.from(bom + body);
  const temp = path.join(path.dirname(target), '.markdown-memo-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, next, { flag: 'wx', flush: true });
    if (same && (!fs.existsSync(file) || !fs.readFileSync(file).equals(baseline))) {
      throw new Error('元のファイルが変更されています。「別名で保存」で編集内容を保存できます。');
    }
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  if (!same) imageKey = randomUUID();
  file = target;
  baseline = next;
  return { name:path.basename(target), imageKey, plain:same ? plainMode : setPlain(/\.txt$/i.test(target)) };
});
app.whenReady().then(() => {
  if (reviewClipboard) clipboardSnapshot = readStartupClipboard();
  protocol.handle('emmo-image', request => localImage(request,file,imageKey));
  win = new BrowserWindow({ width: 1040, height: 790, minWidth: 510, minHeight: 400,
    icon: appIcon, autoHideMenuBar: false, backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
  const executable = `"${process.execPath}"`;
  win.setAppDetails({ appId: 'eMmo.Editor', appIconPath: app.isPackaged ? process.execPath : appIcon, appIconIndex: 0,
    relaunchDisplayName: 'eMmo', relaunchCommand: app.isPackaged ? executable : `${executable} "${app.getAppPath()}"` });
  const action = (label, command, accelerator) => {
    featureCommands.checkCoreBinding(command, accelerator);
    return {label, accelerator, click: () => win.webContents.send('menu-action', command)};
  };
  const features = group => featureCommands.menuItems(group, id => win.webContents.send('menu-action', id));
  const role = (label, role) => {
    const shortcuts = {cut:'Ctrl+X', copy:'Ctrl+C', paste:'Ctrl+V', close:'Ctrl+W',
      zoomIn:'Ctrl+Plus', zoomOut:'Ctrl+-', resetZoom:'Ctrl+0'};
    featureCommands.checkCoreBinding(role, shortcuts[role]);
    return {label, role};
  };
  for (const id of ['paragraph','format','revise-selection']) featureCommands.checkCoreBinding(id);
  menu = Menu.buildFromTemplate([
    { label: 'ファイル(&F)', submenu: [action('新規Markdown原稿','new-markdown','Ctrl+N'),action('新規テキストメモ','new-plain'),action('開く…','open','Ctrl+O'), action('保存','save','Ctrl+S'),
      action('名前を付けて保存…','as','Ctrl+Shift+S'), { type: 'separator' }, role('閉じる','close')] },
    { label: '編集(&E)', submenu: [action('元に戻す','undo','Ctrl+Z'),action('やり直す','redo','Ctrl+Y'),{type:'separator'},
      role('切り取り','cut'),role('コピー','copy'),role('貼り付け','paste'),action('すべて選択','select-all','Ctrl+A'),{type:'separator'},...features('edit')] },
    { id:'paragraph', label: '段落(&P)', submenu: [action('見出し 1','h1'),action('見出し 2','h2'),action('箇条書き','bullet')] },
    { id:'format', label: 'フォーマット(&O)', submenu: [action('太字','bold'),action('斜体','italic'),...features('format')] },
    { label: '表示(&V)', submenu: [{...action('見出し一覧…','outline','Ctrl+Shift+O'),id:'outline'},
      {...action('読書位置に戻る','reading-back','Alt+Left'),id:'reading-back',enabled:false},{type:'separator'},
      {...action('閲覧を固定','reading-lock'), id:'reading-lock', type:'checkbox'},
      {...action('プレーンテキスト','plain'), id:'plain', type:'checkbox'},
      {...action('Markdown記法の表示を切り替え','source','Ctrl+/'),id:'source'},
      ...features('view'),role('拡大','zoomIn'),role('縮小','zoomOut'),role('実際のサイズ','resetZoom')] },
    { id:'claude', label:'推敲(&L)', submenu:[action('原稿の修正を依頼…','claude','Ctrl+Shift+K')] },
    { label: 'テーマ(&T)', submenu: [action('ライト','light'),action('ダーク','dark')] },
    { label: 'ヘルプ(&H)', submenu: [action('部分採用を試す','review-demo'),{ label:'基本操作', click: () => dialog.showMessageBox(win,{
      message:'eMmo',detail:[
        'Ctrl+O で原稿を開き、Ctrl+N で新しいMarkdown原稿を作れます。Ctrl+/ でソース表示に切り替わります。',
        'Ctrl+F で本文を検索できます。Ctrl+H では、原稿全体または今の章から変更する箇所を選べます。',
        '表はセルをクリックして編集し、Tab で隣へ移ります。リンクをクリックするとリンク先を確認・編集できます。',
        '通読するときは「閲覧を固定」を選びます。段落やセルをクリックして「ここを編集」を選ぶと、その箇所を直せます。Alt+← で移動前の読書位置に戻れます。',
        'Ctrl+Shift+K で Claude に修正を依頼できます。本文の一部を選んで右クリックすると、その範囲を依頼できます。「ヘルプ → 部分採用を試す」で変更の選び方を練習できます。',
        'Ctrl+Z で取り消し、Ctrl+S で保存します。'
      ].join('\n\n')
    }) }] }
  ]);
  win.setMenu(menu);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-prevent-unload', event => {
    if (dialog.showMessageBoxSync(win, { message: '未保存の変更を破棄して閉じますか？',
      buttons: ['編集に戻る', '破棄して閉じる'], cancelId: 0 }) === 1) event.preventDefault();
  });
  win.on('closed',() => pending?.abort());
  win.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
