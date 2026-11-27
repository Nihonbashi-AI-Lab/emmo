const fs = require('node:fs/promises');
const path = require('node:path');
const types = { '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp', '.avif':'image/avif', '.bmp':'image/bmp' };
async function localImage(request, file, key) {
  const url = new URL(request.url);
  if (!file || url.hostname !== key || request.method !== 'GET') return new Response(null,{status:404});
  try {
    const name = decodeURIComponent(url.pathname.slice(1));
    if (!name || /[:\\\x00-\x1f]/.test(name) || name.startsWith('/') || name.split('/').includes('..') || file.startsWith('\\\\'))
      return new Response(null,{status:403});
    const type = types[path.extname(name).toLowerCase()];
    if (!type) return new Response(null,{status:415});
    const root = await fs.realpath(path.dirname(file));
    const target = await fs.realpath(path.join(root,name));
    const rel = path.relative(root,target);
    if (path.isAbsolute(rel) || rel.startsWith('..'+path.sep) || rel === '..') return new Response(null,{status:403});
    const handle = await fs.open(target,'r');
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > 32*1024*1024) return new Response(null,{status:413});
      return new Response(await handle.readFile(),{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
    } finally { await handle.close(); }
  } catch { return new Response(null,{status:404}); }
}
module.exports = { localImage };
