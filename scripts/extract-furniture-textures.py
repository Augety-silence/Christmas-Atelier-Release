"""拆出原样WEBP，保持图片字节、UV和材质通道，生成Vite静态资源引用。"""
from pathlib import Path
import json,base64,hashlib
root=Path(__file__).resolve().parents[1]
folder=root/'src/assets/models/home'
textures=folder/'textures'
textures.mkdir(exist_ok=True)
urls={};reports=[]
for path in sorted(folder.glob('modern-*.json')):
 data=json.loads(path.read_text())
 if not isinstance(data,dict) or 'images' not in data:continue
 before=path.stat().st_size
 for index,image in enumerate(data['images']):
  if image.startswith('data:'):
   header,payload=image.split(',',1)
   assert header=='data:image/webp;base64',header
   raw=base64.b64decode(payload)
   name=path.stem+'-'+str(index)+'.webp'
   target=textures/name
   target.write_bytes(raw)
   assert target.read_bytes()==raw
   data['images'][index]=name
  else:
   name=image;target=textures/name
   assert target.is_file(),str(target)
  urls[name]=target
 path.write_text(json.dumps(data,separators=(',',':'))+'\n')
 reports.append({'file':path.name,'beforeBytes':before,'afterBytes':path.stat().st_size,'images':len(data['images'])})
lines=["// 由 extract-furniture-textures.py 生成，图片随Vite打包，保留原始字节。",'export const furnitureTextureUrls: Record<string, string> = {']
for name in sorted(urls):lines.append("  '"+name+"': new URL('../../../assets/models/home/textures/"+name+"', import.meta.url).href,")
lines.append('};')
(root/'src/lib/scene/home/FurnitureTextureUrls.ts').write_text('\n'.join(lines)+'\n')
manifest=folder/'modern-furniture-manifest.json';entries=json.loads(manifest.read_text())
for entry in entries:
 file=folder/entry['file']
 entry['bytes']=file.stat().st_size;entry['sha256']=hashlib.sha256(file.read_bytes()).hexdigest()
 if 'external WEBP textures, original bytes preserved' not in entry['modifications']:entry['modifications'].append('external WEBP textures, original bytes preserved')
manifest.write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'models':reports,'imageFiles':len(urls),'imageBytes':sum(p.stat().st_size for p in urls.values())},indent=2))
