"""从当前家具网格生成可导入建模工具的 GLB；不修改网站资源。

运行：python3 scripts/export-handoff-furniture.py
落地灯 ORM 处理需要 Pillow。几何、节点变换与色图来自当前源码；
暖色 PBR 响应按 ImportedFurniture.ts 映射。场景灯光与附加软垫留在源码。
"""
from pathlib import Path
import base64
import copy
import hashlib
import io
import json
import math
import struct

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'src/assets/models/home'
OUTPUT = ROOT / 'modeling-inputs'
WIDTHS = {'modern-sofa': 2.55, 'modern-lounge': .94, 'modern-armchair': .86,
          'modern-coffee-table': 1.4, 'modern-sideboard': 2.4,
          'modern-ottoman': .64, 'modern-floor-lamp': .52}


def export_model(path):
    original = json.loads(path.read_text())
    doc = {'asset': {'version': '2.0', 'generator': 'Christmas Atelier modeling handoff'},
           'scene': 0, 'scenes': [{'nodes': original['roots']}],
           'nodes': copy.deepcopy(original['nodes']), 'meshes': [],
           'materials': copy.deepcopy(original['materials']),
           'bufferViews': [], 'accessors': [], 'images': [], 'textures': [], 'samplers': [],
           'extras': {'sourceAsset': path.name,
                     'scope': 'Current asset geometry; scene placement, lighting and extra cushions remain in source.'}}
    binary = bytearray()
    digest = hashlib.sha256()

    def append(data, target=None):
        binary.extend(b'\0' * (-len(binary) % 4))
        view = {'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data)}
        if target:
            view['target'] = target
        doc['bufferViews'].append(view)
        binary.extend(data)
        return len(doc['bufferViews']) - 1

    def accessor(raw, size, component_type, is_position=False, is_index=False):
        assert len(raw) % (size * 4) == 0
        count = len(raw) // (size * 4)
        item = {'bufferView': append(raw, 34963 if is_index else 34962),
                'componentType': component_type, 'count': count,
                'type': {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}[size]}
        if is_position:
            values = list(struct.iter_unpack('<fff', raw))
            assert all(math.isfinite(value) for row in values for value in row)
            item['min'] = [min(row[i] for row in values) for i in range(3)]
            item['max'] = [max(row[i] for row in values) for i in range(3)]
        doc['accessors'].append(item)
        digest.update(raw)
        return len(doc['accessors']) - 1

    for mesh in original['meshes']:
        result = {'name': mesh.get('name', ''), 'primitives': []}
        for primitive in mesh['primitives']:
            attributes = {key: accessor(base64.b64decode(value['data']), value['size'], 5126, key == 'POSITION')
                          for key, value in primitive['attributes'].items()}
            result_primitive = {'attributes': attributes, 'material': primitive['material'], 'mode': 4}
            if primitive['indices'] is not None:
                result_primitive['indices'] = accessor(base64.b64decode(primitive['indices']), 1, 5125, is_index=True)
            result['primitives'].append(result_primitive)
        doc['meshes'].append(result)

    lamp_orm = {original['textures'][material['pbrMetallicRoughness']['metallicRoughnessTexture']['index']]['source']
                for material in original['materials']
                if path.stem == 'modern-floor-lamp' and 'metallicRoughnessTexture' in material.get('pbrMetallicRoughness', {})}
    for index, image in enumerate(original['images']):
        raw = base64.b64decode(image.split(',', 1)[1]) if image.startswith('data:') else (ASSETS / 'textures' / image).read_bytes()
        if index in lamp_orm:
            from PIL import Image
            source_image = Image.open(io.BytesIO(raw)).convert('RGB')
            red, green, blue = source_image.split()
            green = Image.new('L', source_image.size, 255)
            buffer = io.BytesIO()
            Image.merge('RGB', (red, green, blue)).save(buffer, format='WEBP', lossless=True)
            raw = buffer.getvalue()
        assert raw.startswith(b'RIFF') and raw[8:12] == b'WEBP'
        doc['images'].append({'name': f'{path.stem}-{index}', 'mimeType': 'image/webp', 'bufferView': append(raw)})
    for texture in original['textures']:
        sampler = copy.deepcopy(texture.get('sampler', {}))
        doc['samplers'].append(sampler)
        doc['textures'].append({'sampler': len(doc['samplers']) - 1,
                                'extensions': {'EXT_texture_webp': {'source': texture['source']}}})

    for material in doc['materials']:
        pbr = material.setdefault('pbrMetallicRoughness', {})
        roughness = {'modern-sofa': .93, 'modern-lounge': .93, 'modern-armchair': .93,
                     'modern-coffee-table': .84, 'modern-ottoman': .88, 'modern-floor-lamp': .8}.get(path.stem)
        if roughness is not None:
            pbr['metallicFactor'] = .12 if path.stem == 'modern-floor-lamp' else 0
            pbr['roughnessFactor'] = roughness
            if path.stem != 'modern-floor-lamp':
                pbr.pop('metallicRoughnessTexture', None)
        if path.stem in {'modern-sofa', 'modern-lounge', 'modern-armchair'}:
            def linear(channel):
                value = channel / 255
                return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4
            material.setdefault('extensions', {})['KHR_materials_sheen'] = {
                'sheenColorFactor': [linear(c) * .18 for c in (221, 208, 187)],
                'sheenRoughnessFactor': .92}
    extensions = {'EXT_texture_webp'}
    def collect(value):
        if isinstance(value, dict):
            extensions.update(value.get('extensions', {}))
            for item in value.values():
                collect(item)
        elif isinstance(value, list):
            for item in value:
                collect(item)
    collect(doc)
    doc['extensionsUsed'] = sorted(extensions)
    doc['extensionsRequired'] = ['EXT_texture_webp']
    doc['buffers'] = [{'byteLength': len(binary)}]
    encoded = json.dumps(doc, separators=(',', ':')).encode()
    encoded += b' ' * (-len(encoded) % 4)
    binary.extend(b'\0' * (-len(binary) % 4))
    glb = struct.pack('<III', 0x46546C67, 2, 28 + len(encoded) + len(binary))
    glb += struct.pack('<II', len(encoded), 0x4E4F534A) + encoded
    glb += struct.pack('<II', len(binary), 0x004E4942) + binary
    destination = OUTPUT / f'{path.stem}.glb'
    destination.write_bytes(glb)
    return {'file': destination.name, 'sourceAsset': str(path.relative_to(ROOT)),
            'triangles': sum(p['triangles'] for m in original['meshes'] for p in m['primitives']),
            'geometrySHA256': digest.hexdigest(), 'glbSHA256': hashlib.sha256(glb).hexdigest(),
            'bytes': len(glb), 'sceneReferenceWidthMeters': WIDTHS[path.stem],
            'coordinateNote': 'glTF Y-up，原资产坐标；网站按实际包围盒等比缩放、居中并贴地。宽度为默认工厂参数，可由调用点覆盖。'}


if __name__ == '__main__':
    OUTPUT.mkdir(exist_ok=True)
    records = [export_model(ASSETS / f'{name}.json') for name in WIDTHS]
    (OUTPUT / 'manifest.json').write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'models': len(records), 'bytes': sum(r['bytes'] for r in records)}, ensure_ascii=False))
