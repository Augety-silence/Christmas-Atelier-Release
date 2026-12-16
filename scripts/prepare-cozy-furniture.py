"""将现成的布艺沙发调整为低坐高，并为布面调暖；保留网格缝线与木脚。"""
from pathlib import Path
import json,base64,io,argparse
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(); parser.add_argument('source_json',type=Path)
source=parser.parse_args().source_json
data=json.loads(source.read_text())
assert len(data['nodes'])==1 and data['nodes'][0].get('mesh')==0
scale=np.array([1,.68,.80],dtype=np.float32)
for mesh in data['meshes']:
 for primitive in mesh['primitives']:
  attrs=primitive['attributes']
  for kind in ['POSITION','NORMAL']:
   attr=attrs[kind];a=np.frombuffer(base64.b64decode(attr['data']),dtype='<f4').reshape(-1,3).copy()
   if kind=='POSITION': a*=scale
   else:
    a/=scale;a/=np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1e-8)
   attr['data']=base64.b64encode(a.astype('<f4').tobytes()).decode()
image=Image.open(io.BytesIO(base64.b64decode(data['images'][0].split(',')[1]))).convert('RGB')
a=np.asarray(image).astype(float)/255
# 原有蓝灰布面换为奶油燕麦；暖棕木脚与暗部不换材质。
mask=np.clip((a[:,:,2]-a[:,:,0]+.025)/.075,0,1)
y=a@np.array([.2126,.7152,.0722]);shade=np.clip(y/.46,0,1.22)
warm=shade[:,:,None]*np.array([.77,.69,.57]);out=a*(1-mask[:,:,None])+warm*mask[:,:,None]
buf=io.BytesIO();Image.fromarray(np.uint8(np.clip(out,0,1)*255)).save(buf,format='WEBP',quality=94,method=6)
data['images'][0]='data:image/webp;base64,'+base64.b64encode(buf.getvalue()).decode()
data['source']='soft-loveseat.glb';data['modifications']=['low seat proportions Y .68 Z .80 with corrected normals','blue-grey fabric changed to warm oatmeal; wood retained']
p=root/'src/assets/models/home/modern-sofa.json';p.write_text(json.dumps(data,separators=(',',':'))+'\n')
manifest=root/'src/assets/models/home/modern-furniture-manifest.json';entries=json.loads(manifest.read_text())
for item in entries:
 if item['file']==p.name:
  item.update(source='https://mint.gg/free-3d-models/fabric-loveseat',author='Mint',triangles=19322,modifications=data['modifications']+['preserve topology, UV and corrected normals','textures capped at 1024px','synchronous geometry for collision'])
manifest.write_text(json.dumps(entries,indent=2)+'\n')
print('布艺沙发：19322 三角形，原拓扑与 UV 保留，暖奶油色、低坐高')
