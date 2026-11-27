// Bundled commands. Both the native menus and the editor use these IDs.
const featureCatalog = [
  {id:'find', group:'edit', label:'本文を検索…', accelerator:'Ctrl+F', aliases:['Ctrl+Shift+F']},
  {id:'replace', group:'edit', label:'選んで置換…', accelerator:'Ctrl+H', aliases:['Ctrl+Shift+H']},
  {id:'links', group:'format', label:'リンク先を確認・編集…'},
  {id:'font', group:'view', label:'原稿フォント…'}
];

function createFeatureCommands(catalog) {
  const definitions = new Map();
  const shortcuts = new Map();
  const handlers = new Map();
  for (const definition of catalog) {
    const {id, group, accelerator, aliases = []} = definition;
    if (!['edit', 'format', 'view'].includes(group)) throw new Error('Unknown feature group: ' + group);
    if (definitions.has(id)) throw new Error('Duplicate feature command: ' + id);
    definitions.set(id, definition);
    for (const key of [accelerator, ...aliases].filter(Boolean)) {
      if (shortcuts.has(key)) throw new Error('Duplicate feature shortcut: ' + key);
      shortcuts.set(key, id);
    }
  }
  return {
    checkCoreBinding(id, accelerator) {
      if (definitions.has(id) || (accelerator && shortcuts.has(accelerator))) {
        throw new Error('Feature conflicts with a built-in command: ' + id);
      }
    },
    menuItems(group, send) {
      return catalog.filter(item => item.group === group).map(({id, label, accelerator}) => ({
        id, label, accelerator, click: () => send(id)
      }));
    },
    register(id, handler) {
      if (!definitions.has(id) || handlers.has(id) || typeof handler !== 'function') {
        throw new Error('Invalid feature registration: ' + id);
      }
      handlers.set(id, handler);
    },
    run(id, plain = false) {
      const definition = definitions.get(id);
      if (!definition) return false;
      if (plain && definition.group === 'format') return true;
      const handler = handlers.get(id);
      if (!handler) throw new Error('Missing feature handler: ' + id);
      handler();
      return true;
    },
    shortcut(event) {
      const key = event.key.length === 1 ? event.key.toUpperCase() : event.key.replace(/^Arrow/, '');
      return shortcuts.get([
        event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift',
        event.metaKey && 'Meta', key
      ].filter(Boolean).join('+'));
    }
  };
}

const featureCommands = createFeatureCommands(featureCatalog);
if (typeof module !== 'undefined') module.exports = {featureCommands, createFeatureCommands};
