// Exercise the real native popup and its menu item in this test window.
// Choosing the item without OS-wide mouse input lets the user keep working.
const path = require('node:path');
const { app, Menu, ipcMain } = require('electron');
app.setAppPath(path.resolve(__dirname,'..'));

const popup = Menu.prototype.popup;
Menu.prototype.popup = function (options) {
  const win = options.window;
  const item = this.items.find(candidate => candidate.label === '選択範囲の修正を依頼');
  const choose = event => {
    if (event.message !== 'test: choose context revision') return;
    if (!item?.enabled || !item.visible) throw new Error('Revision menu item is unavailable');
    item.click(item,win);
    this.closePopup(win);
  };
  win.webContents.on('console-message',choose);
  this.once('menu-will-close',() => win.webContents.off('console-message',choose));
  this.once('menu-will-show',() => win.webContents.executeJavaScript(
    'window.hasRevisionMenuItem = ' + Boolean(item?.enabled && item.visible)));
  return popup.call(this,options);
};

require('../main.js');
ipcMain.removeHandler('revise');
ipcMain.handle('revise',event => {
  event.sender.executeJavaScript('window.unexpectedRevisionRequest = true');
  throw new Error('Opening the request panel must not submit a request');
});
