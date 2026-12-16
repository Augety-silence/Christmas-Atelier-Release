import {readFileSync,readdirSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const manifest=JSON.parse(readFileSync('release-privacy.json','utf8'));
if(manifest.edition!=='release'||manifest.originals_included!==false)throw Error('发布清单无效');
const allowed=new Map(manifest.files.map(x=>[x.path,x.sha256]));
for(const [path,hash] of allowed){if(createHash('sha256').update(readFileSync(path)).digest('hex')!==hash)throw Error('隐私素材发生未审核变更：'+path);}
for(const folder of ['src/assets/memories/couple','src/assets/memories/album']){
 for(const name of readdirSync(folder)){
  const path=join(folder,name);if(statSync(path).isDirectory()||(/\.(png|jpe?g|webp)$/i.test(name)&&!allowed.has(path)))throw Error('发布目录出现未审核原件：'+path);
 }
}
if(manifest.files.filter(x=>/couple\/photo-\d+\.webp$/.test(x.path)).length!==50)throw Error('照片清单不完整');
console.log('发布隐私检查通过：'+manifest.files.length+'件处理后素材；无原件目录');
