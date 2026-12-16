import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('dist');
const entry = resolve(directory, 'html/main/index.html');
if (existsSync(entry)) {
  renameSync(entry, resolve(directory, 'index.html'));
  rmSync(resolve(directory, 'html'), { recursive: true, force: true });
}
for (const item of readdirSync(directory)) {
  if (
    item.startsWith('.env') ||
    /^deploy.*\.ya?ml$/.test(item) ||
    /^(modern\.config|.*Routes|route.*|routes-manifest)\.json$/.test(item) ||
    item === 'site.meta'
  ) {
    rmSync(resolve(directory, item), { recursive: true, force: true });
  }
}
if (existsSync('public/licenses'))
  cpSync('public/licenses', resolve(directory, 'licenses'), {
    recursive: true,
  });
for (const folder of ['gifts', 'home']) {
  const source = resolve('src/assets/models', folder);
  if (!existsSync(source)) continue;
  const destination = resolve(directory, 'licenses', folder);
  mkdirSync(destination, { recursive: true });
  for (const file of readdirSync(source))
    if (/\.(md|txt)$/.test(file))
      cpSync(resolve(source, file), resolve(destination, file));
}
if (!existsSync(resolve(directory, 'index.html')))
  throw new Error('缺少静态站点入口');
console.log('静态产物已准备完成：dist/index.html');
