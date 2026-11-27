const test = require('node:test');
const assert = require('node:assert/strict');
const {createFeatureCommands} = require('../feature-commands');

const sample = { id: 'read-count', group: 'view', label: '文字数', accelerator: 'Ctrl+Shift+M' };

test('a bundled command uses the same handler from the native menu and the keyboard', () => {
  const native = createFeatureCommands([sample]);
  const renderer = createFeatureCommands([sample]);
  let calls = 0;
  renderer.register(sample.id, () => { calls++; });
  const [item] = native.menuItems('view', id => renderer.run(id));
  assert.equal(item.label, sample.label);
  assert.equal(item.accelerator, sample.accelerator);
  item.click();
  const key = renderer.shortcut({key:'m', ctrlKey:true, shiftKey:true});
  assert.equal(renderer.run(key), true);
  assert.equal(calls, 2);
  assert.equal(renderer.run('not-registered'), false);
  assert.equal(renderer.shortcut({key:'m', ctrlKey:true, altKey:true}), undefined);
  assert.deepEqual(native.menuItems('edit', () => {}), []);
});

test('registration mistakes are reported instead of replacing another feature', () => {
  assert.throws(() => createFeatureCommands([sample, sample]), /Duplicate feature command/);
  assert.throws(() => createFeatureCommands([sample, {...sample, id:'other'}]), /Duplicate feature shortcut/);
  const commands = createFeatureCommands([sample]);
  assert.throws(() => commands.run(sample.id), /Missing feature handler/);
  assert.throws(() => commands.register('typo', () => {}), /Invalid feature registration/);
  commands.register(sample.id, () => {});
  assert.throws(() => commands.register(sample.id, () => {}), /Invalid feature registration/);
});

test('native commands and their shortcuts remain reserved', () => {
  const commands = createFeatureCommands([{...sample, id:'save', accelerator:'Ctrl+F'}]);
  assert.throws(() => commands.checkCoreBinding('save', 'Ctrl+S'), /conflicts/);
  assert.throws(() => commands.checkCoreBinding('find-text', 'Ctrl+F'), /conflicts/);
  commands.checkCoreBinding('plain', undefined);
});

test('a format command has the same plain-text restriction when invoked from the keyboard', () => {
  const commands = createFeatureCommands([{...sample, group:'format'}]);
  let calls = 0;
  commands.register(sample.id, () => { calls++; });
  assert.equal(commands.run(sample.id, true), true);
  assert.equal(calls, 0);
  commands.run(sample.id, false);
  assert.equal(calls, 1);
});
