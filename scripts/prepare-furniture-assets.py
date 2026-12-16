"""把获授权的静态 GLB 转为同步几何与异步贴图，保留原模型结构。

几何在收集碰撞体之前就存在；贴图无需从第三方网站实时下载。
仅接受静态、不压缩的 glTF，遇到不支持的结构明确失败。
"""
import argparse
import base64
import io
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image


def convert(source, destination):
    raw = source.read_bytes()
    magic, version, length = struct.unpack_from('<III', raw)
    assert magic == 0x46546C67 and version == 2 and length == len(raw), 'GLB 下载不完整'
    json_length = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + json_length])
    offset = 20 + json_length
    binary_length, kind = struct.unpack_from('<II', raw, offset)
    assert kind == 0x004E4942
    binary = raw[offset + 8:offset + 8 + binary_length]
    assert not doc.get('skins') and not doc.get('animations'), '仅支持静态家具'
    for extension in doc.get('extensionsRequired', []):
        assert extension in ['KHR_materials_sheen', 'KHR_materials_specular', 'KHR_texture_transform', 'EXT_texture_webp'], extension

    def accessor(index):
        a = doc['accessors'][index]
        assert 'sparse' not in a
        v = doc['bufferViews'][a['bufferView']]
        dtype = {5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]
        count = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
        dt = np.dtype(dtype)
        at = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride', count * dt.itemsize)
        values = np.ndarray((a['count'], count), dtype=dt, buffer=binary, offset=at,
                            strides=(stride, dt.itemsize)).copy()
        if a.get('normalized'):
            info = np.iinfo(dt)
            values = np.maximum(values.astype(float) / info.max, -1)
        return values

    images = []
    for source_image in doc.get('images', []):
        view = doc['bufferViews'][source_image['bufferView']]
        start = view.get('byteOffset', 0)
        data = binary[start:start + view['byteLength']]
        image = Image.open(io.BytesIO(data))
        if max(image.size) > 1024 or source_image['mimeType'] != 'image/webp':
            image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            image.save(output, format='WEBP', quality=94, method=6)
            data, mime = output.getvalue(), 'image/webp'
        else:
            mime = source_image['mimeType']
        images.append('data:' + mime + ';base64,' + base64.b64encode(data).decode())

    nodes = []
    for n in doc['nodes']:
        assert 'skin' not in n
        nodes.append({k:n[k] for k in ['name','mesh','children','matrix','translation','rotation','scale'] if k in n})
    meshes = []
    for mesh in doc['meshes']:
        parts = []
        for primitive in mesh['primitives']:
            assert primitive.get('mode', 4) == 4 and not primitive.get('targets')
            attributes = {}
            for name, index in primitive['attributes'].items():
                values = accessor(index)
                attributes[name] = {'size':values.shape[1], 'data':base64.b64encode(values.astype('<f4').tobytes()).decode()}
            indices = accessor(primitive['indices']).flatten() if 'indices' in primitive else None
            parts.append({'attributes':attributes, 'indices':base64.b64encode(indices.astype('<u4').tobytes()).decode()
                          if indices is not None else None, 'triangles':len(indices) // 3 if indices is not None
                          else len(values) // 3, 'material':primitive.get('material', 0)})
        meshes.append({'name':mesh.get('name', ''), 'primitives':parts})
    textures = [{'source':t.get('extensions', {}).get('EXT_texture_webp', {}).get('source', t.get('source')),
                 'sampler':doc.get('samplers', [{}])[t.get('sampler', 0)] if doc.get('samplers') else {}}
                for t in doc.get('textures', [])]
    result = {'generator':'prepare-furniture-assets.py', 'source':source.name,
              'nodes':nodes, 'roots':doc['scenes'][doc.get('scene', 0)]['nodes'],
              'meshes':meshes, 'materials':doc.get('materials', []), 'textures':textures, 'images':images}
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    triangles = sum(p['triangles'] for m in meshes for p in m['primitives'])
    print(json.dumps({'source':source.name, 'triangles':triangles, 'bytes':destination.stat().st_size}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    convert(args.source, args.destination)
