const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { claudeEnvironment } = require('../claude-environment');
const { reviseForReview } = require('../claude');

test('the CLI receives its own selected provider, credentials and route together', () => {
  const setups = [
    {CLAUDE_CONFIG_DIR:'user-config', ANTHROPIC_PROFILE:'work', HTTPS_PROXY:'proxy'},
    {ANTHROPIC_FEDERATION_RULE_ID:'rule', ANTHROPIC_ORGANIZATION_ID:'organization',
      ANTHROPIC_SERVICE_ACCOUNT_ID:'account', ANTHROPIC_WORKSPACE_ID:'workspace', ANTHROPIC_IDENTITY_TOKEN_FILE:'token-file'},
    {ANTHROPIC_BASE_URL:'gateway', ANTHROPIC_AUTH_TOKEN:'example-bearer', ANTHROPIC_CUSTOM_HEADERS:'X-Test: yes'},
    {CLAUDE_CODE_USE_BEDROCK:'1', AWS_PROFILE:'dev', AWS_REGION:'region', AWS_BEARER_TOKEN_BEDROCK:'example-key'},
    {CLAUDE_CODE_USE_BEDROCK:'1', AWS_CONTAINER_CREDENTIALS_FULL_URI:'http://127.0.0.1/identity',
      AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE:'token-file', AWS_EC2_METADATA_DISABLED:'true'},
    {CLAUDE_CODE_USE_BEDROCK:'1', AWS_CONTAINER_CREDENTIALS_RELATIVE_URI:'/identity',
      AWS_CONTAINER_AUTHORIZATION_TOKEN:'example-token', AWS_EC2_METADATA_V1_DISABLED:'true'},
    {CLAUDE_CODE_USE_MANTLE:'1', AWS_SHARED_CREDENTIALS_FILE:'credentials', ANTHROPIC_BEDROCK_MANTLE_BASE_URL:'endpoint'},
    {CLAUDE_CODE_USE_ANTHROPIC_AWS:'1', ANTHROPIC_AWS_WORKSPACE_ID:'workspace', ANTHROPIC_AWS_API_KEY:'example-key'},
    {CLAUDE_CODE_USE_VERTEX:'1', GOOGLE_APPLICATION_CREDENTIALS:'credentials', ANTHROPIC_VERTEX_PROJECT_ID:'project',
      CLOUD_ML_REGION:'region', VERTEX_REGION_CLAUDE_4_6_SONNET:'region'},
    {CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD:'1', ANTHROPIC_GOOGLE_CLOUD_PROJECT:'project', ANTHROPIC_GOOGLE_CLOUD_WORKSPACE_ID:'workspace'},
    {CLAUDE_CODE_USE_FOUNDRY:'1', ANTHROPIC_FOUNDRY_RESOURCE:'resource', AZURE_TENANT_ID:'tenant', AZURE_CLIENT_ID:'client',
      AZURE_FEDERATED_TOKEN_FILE:'token-file', AZURE_TOKEN_CREDENTIALS:'WorkloadIdentityCredential'},
    {CLAUDE_CODE_USE_FOUNDRY:'1', AZURE_TOKEN_CREDENTIALS:'ManagedIdentityCredential',
      IDENTITY_ENDPOINT:'http://127.0.0.1/identity', IDENTITY_HEADER:'example-header'},
    {ANTHROPIC_MODEL:'opus', ANTHROPIC_DEFAULT_OPUS_MODEL:'my-deployment', ANTHROPIC_DEFAULT_MODEL:'haiku'}
  ];
  for (const setup of setups) {
    const parent = {...setup, Path:'runtime', NODE_OPTIONS:'unused', DATABASE_URL:'unused'};
    Object.defineProperty(parent, 'GITHUB_TOKEN', {enumerable:true, get() { throw new Error('Unrelated value read'); }});
    assert.deepEqual(claudeEnvironment(parent), {...setup, PATH:'runtime', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'});
  }
});

function installTestCli(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emmo-auth-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const bin = path.join(dir, 'Microsoft/WinGet/Links/claude.exe');
  fs.mkdirSync(path.dirname(bin), {recursive:true});
  fs.writeFileSync(bin, '');
  const previousEnv = process.env;
  t.after(() => { process.env = previousEnv; });
  process.env = {
    LOCALAPPDATA:dir, TEMP:dir, TMP:dir, TMPDIR:dir, HOME:dir, USERPROFILE:dir,
    ANTHROPIC_API_KEY:'synthetic-example', ANTHROPIC_BASE_URL:'http://127.0.0.1:1',
    CLAUDE_CONFIG_DIR:dir, OPENAI_API_KEY:'unrelated-example', ANTHROPIC_ADMIN_KEY:'unrelated-example'
  };
  for (const key of ['SYSTEMROOT','WINDIR','PATH']) {
    if (previousEnv[key]) process.env[key] = previousEnv[key];
  }
  return {dir, bin};
}

test('a review invokes the local CLI with only the intended draft on stdin', async t => {
  const {dir, bin} = installTestCli(t);
  const spawn = childProcess.spawn;
  let launched = false;
  t.mock.method(childProcess, 'spawn', (exe, args, options) => {
    assert.equal(exe, bin);
    assert.equal(args[0], '-p');
    assert.ok(args.includes('--safe-mode') && args.includes('--strict-mcp-config'));
    assert.ok(args.includes('--no-session-persistence') && !args.includes('--bare') && !args.includes('--restricted'));
    assert.equal(args[args.indexOf('--tools') + 1], '');
    assert.equal(args[args.indexOf('--setting-sources') + 1], 'user');
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
    assert.ok(!args.includes('--model'), 'Use the model selected by the CLI');
    assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), {disableAllHooks:true});
    assert.ok(!args.join(' ').includes('synthetic-example'));
    assert.equal(options.env.OPENAI_API_KEY, undefined);
    assert.equal(options.env.ANTHROPIC_ADMIN_KEY, undefined);
    assert.equal(path.dirname(options.cwd), dir);
    launched = true;
    const fixture = `
      const assert = require('node:assert/strict');
      const payload = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
      assert.deepEqual(payload, {instruction:'短く', markdown:'選んだ段落だけ'});
      assert.equal(process.env.ANTHROPIC_API_KEY, 'synthetic-example');
      assert.equal(process.env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:1');
      process.stdout.write(JSON.stringify({result:'短い段落'}));
    `;
    return spawn(process.execPath, ['-e', fixture], options);
  });
  const result = await reviseForReview({instruction:'短く', markdown:'選んだ段落だけ', unused:'別の段落'}, new AbortController().signal);
  assert.ok(launched);
  assert.equal(result.markdown, '短い段落');
});

// Keep a real process waiting for a test message, independently of the parent's clock.
function startWaitingReview(t) {
  installTestCli(t);
  const started = Promise.withResolvers();
  const spawn = childProcess.spawn;
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(childProcess, 'spawn', (_exe, _args, options) => {
    assert.equal(++calls, 1, 'a review must not be sent twice');
    const fixture = `
      require('node:fs').readFileSync(0, 'utf8');
      process.on('message', reply => {
        const output = reply === 'oversize' ? 'x'.repeat(4000001) : JSON.stringify(reply);
        process.stdout.write(output);
        if (reply.is_error) process.exitCode = 1;
        process.disconnect();
      });
      process.send('ready');
    `;
    const child = spawn(process.execPath, ['-e',fixture], {...options, stdio:[...options.stdio,'ipc']});
    child.once('message', () => started.resolve({child, cwd:options.cwd}));
    child.once('error', started.reject);
    return child;
  });
  const result = reviseForReview({instruction:'読みやすく', markdown:'原稿の本文。'.repeat(2000)}, controller.signal);
  t.after(() => controller.abort());
  return { started:started.promise, result, controller };
}

test('a long review can finish beyond the former two-minute deadline', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const review = startWaitingReview(t);
  const {child, cwd} = await review.started;
  t.mock.timers.tick(180000);
  if (!child.killed) child.send({result:'完了した修正案', stop_reason:'end_turn'});
  assert.deepEqual(await review.result, {markdown:'完了した修正案'});
  assert.equal(child.exitCode, 0);
  assert.equal(fs.existsSync(cwd), false);
});

test('cancelling a running review ends the process and preserves the cancellation reason', async t => {
  const review = startWaitingReview(t);
  const {child, cwd} = await review.started;
  review.controller.abort();
  child.stdin.emit('error', Object.assign(new Error('closed pipe'), {code:'EPIPE'}));
  await assert.rejects(review.result, /依頼を取り消しました/);
  assert.equal(child.killed, true);
  assert.ok(child.exitCode !== null || child.signalCode !== null);
  assert.equal(fs.existsSync(cwd), false);
});

test('oversized output still stops the process and removes its working directory', async t => {
  const review = startWaitingReview(t);
  const {child, cwd} = await review.started;
  child.send('oversize');
  await assert.rejects(review.result, /応答が長すぎます/);
  assert.equal(fs.existsSync(cwd), false);
});

test('an explicitly truncated CLI reply cannot be adopted as a complete revision', async t => {
  const replies = [
    {result:'原稿の途中まで', stop_reason:'max_tokens'},
    {result:'原稿の途中まで', stop_reason:'model_context_window_exceeded'},
    {is_error:true, stop_reason:'stop_sequence', result:"API Error: Claude's response exceeded the 128000 output token maximum."},
    {is_error:true, stop_reason:'stop_sequence', result:'API Error: The model has reached its context window limit.'}
  ];
  for (const reply of replies) {
    await t.test(reply.is_error ? reply.result : reply.stop_reason, async subtest => {
      const review = startWaitingReview(subtest);
      const {child, cwd} = await review.started;
      child.send(reply);
      await assert.rejects(review.result, /途中で終了.*送信範囲を小さく/);
      assert.equal(fs.existsSync(cwd), false);
    });
  }
});

test('early cancellation and excessive input cannot start the CLI', async t => {
  installTestCli(t);
  const spawn = t.mock.method(childProcess, 'spawn', () => assert.fail('unexpected CLI invocation'));
  await assert.rejects(reviseForReview({instruction:'修正', markdown:'原文'}, AbortSignal.abort()), {name:'AbortError'});
  await assert.rejects(reviseForReview({instruction:'修正', markdown:'文'.repeat(200001)}, new AbortController().signal), /20万文字/);
  assert.equal(spawn.mock.callCount(), 0);
});
