// An Electron main process for the revision test. Only the Claude executable
// is substituted; the app still builds its prompt and uses stdin/stdout IPC.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

if (process.argv[2] === '--wait-fixture') {
  const payload = JSON.parse(fs.readFileSync(0,'utf8'));
  assert.ok(payload.markdown.length >= 10000);
  fs.appendFileSync(process.argv[3], 'started\n');
  // A failed test must not leave a stand-in process running indefinitely.
  setTimeout(() => process.exit(1), 30000);
} else if (process.argv[2] === '--outline-fixture') {
  const payload = JSON.parse(fs.readFileSync(0,'utf8'));
  assert.deepEqual(Object.keys(payload).sort(),['instruction','markdown']);
  assert.equal(payload.instruction,'構造化して');
  assert.ok(!payload.markdown.includes('範囲の外'));
  assert.match(process.argv[3],/1番から5番/u);
  const headings = ['呼称','料金','日程','分担','紹介'].map((title,i)=>({number:i+1,title}));
  process.stdout.write(JSON.stringify({result:JSON.stringify({headings})}));
} else {
  const {app} = require('electron');
  const child = require('node:child_process');
  const exe = path.join(process.env.LOCALAPPDATA,'Microsoft/WinGet/Links/claude.exe');
  const exists = fs.existsSync, spawn = child.spawn;
  fs.existsSync = file => file === exe || exists(file);
  child.spawn = (file,args,options) => {
    assert.equal(file,exe);
    assert.equal(args[0],'-p');
    if (process.argv.includes('--wait-for-cancel')) {
      const events = path.join(app.getPath('userData'), 'revision-events');
      const worker = spawn(process.execPath,[__filename,'--wait-fixture',events],{
        ...options,env:{...options.env,ELECTRON_RUN_AS_NODE:'1'}
      });
      worker.once('close', () => fs.appendFileSync(events,worker.killed ? 'cancelled\n' : 'exited\n'));
      return worker;
    }
    const prompt = args[args.indexOf('--system-prompt')+1];
    return spawn(process.execPath,[__filename,'--outline-fixture',prompt],{
      ...options,env:{...options.env,ELECTRON_RUN_AS_NODE:'1'}
    });
  };
  app.setAppPath(path.resolve(__dirname,'..'));
  require('../main.js');
}
