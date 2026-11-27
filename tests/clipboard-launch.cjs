// Use a private clipboard fixture. These tests never read the user's clipboard,
// show a native Save As dialog, or start a real revision request.
const { app, clipboard, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const child = require('node:child_process');
const folder = app.getPath('userData');
clipboard.readText = async () => {
  fs.appendFileSync(path.join(folder,'reads'),'1');
  if (process.argv.includes('--empty-fixture')) return '';
  if (process.argv.includes('--space-fixture')) return ' \r\n ';
  if (process.argv.includes('--long-fixture')) return 'あ'.repeat(200001);
  if (process.argv.includes('--error-fixture')) throw new Error('clipboard busy');
  return '  明日の会議は何時ですか？\r\n\r\n**確認** 📝\r\n';
};
dialog.showSaveDialogSync = () => path.join(folder,'取り込んだ原稿.md');
child.spawn = () => {
  fs.writeFileSync(path.join(folder,'unexpected-send'),'1');
  throw new Error('This test cannot send to Claude');
};
app.setAppPath(path.resolve(__dirname,'..'));
require('../main.js');
