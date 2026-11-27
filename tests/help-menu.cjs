// Main process for window tests. Trigger the actual installed menu
// item without sending global keystrokes to the user's foreground window.
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.setAppPath(path.resolve(__dirname, '..'));
const setMenu = BrowserWindow.prototype.setMenu;
BrowserWindow.prototype.setMenu = function (menu) {
  setMenu.call(this, menu);
  const commands = new Map([
    ['test: open offline review from Help','部分採用を試す'],
    ['test: switch to dark','ダーク'],
    ['test: inspect links','リンク先を確認・編集…']
  ]);
  this.webContents.on('console-message', event => {
    const label = commands.get(event.message);
    if (!label) return;
    const item = menu.items.flatMap(group => group.submenu.items).find(item => item.label === label);
    if (!item?.enabled || !item.visible) throw new Error('Menu item unavailable: '+label);
    item.click(item, this);
  });
};
require('../main.js');
