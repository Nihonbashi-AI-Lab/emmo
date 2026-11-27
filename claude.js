const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { claudeEnvironment } = require('./claude-environment');
const { editorPrompt, numberedOutline, outlinePrompt, formatOutline } = require('./revision-outline');

const maxRevisionLength = 200000;

function executable() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA, 'Microsoft/WinGet/Links/claude.exe'),
    path.join(os.homedir(), '.local/bin/claude.exe')
  ];
  const exe = candidates.find(candidate => fs.existsSync(candidate));
  if (!exe) throw new Error('Claude Codeが見つかりません。このPCのCLIのインストールを確認してください。');
  return exe;
}

async function reviseForReview({ instruction, markdown }, signal) {
  if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > 8000 ||
      typeof markdown !== 'string' || !markdown.trim() || markdown.length > maxRevisionLength)
    throw new Error('指示は8千文字以内、対象のMarkdownは20万文字以内で指定してください。');
  signal.throwIfAborted();
  const exe = executable();
  const outline = numberedOutline(instruction,markdown);
  const system = outline ? outlinePrompt(outline.items.length) : editorPrompt;
  const env = claudeEnvironment(process.env);
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(),'emmo-claude-'));
  try {
    signal.throwIfAborted();
    return await new Promise((resolve,reject) => {
      const child = childProcess.spawn(exe, ['-p','--safe-mode','--setting-sources','user','--strict-mcp-config','--tools','',
        '--permission-mode','dontAsk','--no-session-persistence','--disable-slash-commands',
        '--settings','{"disableAllHooks":true}','--output-format','json',
        '--system-prompt',system], { cwd:dir, env, windowsHide:true, stdio:['pipe','pipe','ignore'] });
      let failure, size = 0;
      const chunks = [];
      function stop(message) {
        if (failure) return;
        failure = message;
        child.kill();
      }
      const abort = () => stop('依頼を取り消しました。');
      signal.addEventListener('abort',abort,{once:true});
      child.stdout.on('data', chunk => {
        if (failure) return;
        size += chunk.length;
        if (size > 4000000) stop('Claudeの応答が長すぎます。範囲を小さくしてください。');
        else chunks.push(chunk);
      });
      child.stdin.on('error', () => stop('Claudeへ原稿を渡せませんでした。'));
      child.on('error', () => { failure ??= 'Claude Codeを起動できませんでした。'; });
      child.on('close', code => {
        signal.removeEventListener('abort',abort);
        try {
          if (failure) throw new Error(failure);
          let reply;
          try { reply = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* validate below */ }
          // Some CLI versions report these limits as a final API error with stop_reason "stop_sequence".
          const limitError = reply?.is_error === true && typeof reply.result === 'string' &&
            /^API Error: (?:The model has reached its context window limit\.|Claude's response exceeded the \d+ output token maximum\.)/.test(reply.result);
          if (limitError || ['max_tokens','model_context_window_exceeded'].includes(reply?.stop_reason))
            throw new Error('モデルの上限に達し、修正案が途中で終了しました。送信範囲を小さくしてください。');
          if (code !== 0) throw new Error('Claudeが依頼を完了できませんでした。ログイン・利用枠・接続を確認してください。');
          if (reply?.is_error || typeof reply?.result !== 'string' || !reply.result.trim() || reply.result.length > maxRevisionLength)
            throw new Error('利用できる修正案が返りませんでした。');
          const proposal = outline ? formatOutline(outline,reply.result) : {markdown:reply.result};
          if (proposal.markdown.length > maxRevisionLength) throw new Error('修正案が20万文字を超えます。対象範囲を小さくしてください。');
          resolve(proposal);
        } catch (error) { reject(error); }
      });
      child.stdin.end(JSON.stringify({ instruction, markdown }), 'utf8');
    });
  } finally { await fs.promises.rm(dir,{recursive:true,force:true}); }
}
// The text-only entry point is also used to try a revision from Node.
async function requestRevision(payload, signal) {
  return (await reviseForReview(payload,signal)).markdown;
}
module.exports = { requestRevision, reviseForReview, maxRevisionLength };
