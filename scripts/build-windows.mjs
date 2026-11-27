import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPackage } from '@electron/asar';
import { rcedit } from 'rcedit';

const root = path.resolve(import.meta.dirname, '..');
const product = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const output = path.resolve(process.argv[2] || path.join(root, 'dist'));
const version = product.version;
if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Build on Windows using the x64 edition of Node.js.');
}
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a numeric x.y.z release version.');

const compiler = process.env.ISCC || 'ISCC.exe';
// Resolving the Electron package also fetches the locked runtime on a fresh npm ci.
const { default: electronExe } = await import('electron');
const dist = path.dirname(electronExe);
const electronVersion = (await readFile(path.join(dist, 'version'), 'utf8')).trim();
if (electronVersion !== product.devDependencies.electron) throw new Error('Run npm ci to install the locked Electron version.');

const temp = await realpath(os.tmpdir());
const work = await mkdtemp(path.join(temp, 'emmo-setup-'));
try {
  const app = path.join(work, 'app');
  const payload = path.join(work, 'payload');
  const resources = path.join(payload, 'resources');
  await cp(dist, payload, {
    recursive: true,
    filter: source => path.relative(dist, source) !== path.join('resources', 'default_app.asar'),
  });
  const exe = path.join(payload, 'eMmo.exe');
  await rename(path.join(payload, 'electron.exe'), exe);
  await rcedit(exe, {
    icon: path.join(root, 'assets', 'emmo.ico'),
    'file-version': version,
    'product-version': version,
    'version-string': {
      ProductName: 'eMmo', FileDescription: 'eMmo', CompanyName: 'eMmo contributors',
      InternalName: 'eMmo', OriginalFilename: 'eMmo.exe',
    },
  });

  // Only release-listed runtime files enter the app. The source archive also contains development tools and tests.
  const manifest = await readFile(path.join(root, 'scripts', 'source-files.txt'), 'utf8');
  const runtimeFile = /^(?:[^/]+\.(?:js|css|html)|(?:assets|vendor|examples)\/.+)$/;
  await mkdir(app);
  for (const name of manifest.split(/\r?\n/).filter(name => runtimeFile.test(name))) {
    const dest = path.join(app, name);
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(path.join(root, name), dest);
  }
  const { name, productName, main, license } = product;
  await writeFile(path.join(app, 'package.json'), JSON.stringify({ name, productName, version, main, license }));
  await createPackage(app, path.join(resources, 'app.asar'));
  const notices = path.join(payload, 'licenses');
  await mkdir(notices);
  await copyFile(path.join(root, 'LICENSE'), path.join(notices, 'eMmo-LICENSE.txt'));
  for (const entry of manifest.split(/\r?\n/).filter(name => /^vendor\/.+LICENSE\.txt$/.test(name))) {
    await copyFile(path.join(root, entry), path.join(notices, path.basename(entry)));
  }
  // Inno writes its intermediate and final files privately. Never replace an existing release artifact.
  const filename = `eMmo-Setup-${version}-x64.exe`;
  const generated = path.join(work, 'output');
  execFileSync(compiler, ['/Q', `/DPayloadDir=${payload}`, `/DAppVersion=${version}`, `/DBuildDir=${generated}`,
    path.join(root, 'scripts', 'emmo.iss')], { stdio: 'inherit', windowsHide: true });
  await mkdir(output, { recursive: true });
  await copyFile(path.join(generated, filename), path.join(output, filename), constants.COPYFILE_EXCL);
  console.log(path.join(output, filename));
} finally {
  if (path.dirname(work) === temp && path.basename(work).startsWith('emmo-setup-')) {
    await rm(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
