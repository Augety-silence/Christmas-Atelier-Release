"""从 Poly Haven 公开 API 下载低分辨率静态家具并打包为 GLB。"""
import argparse
import copy
import json
from pathlib import Path
import struct
import subprocess


def request(url):
    result = subprocess.run(['curl', '-fL', '--max-time', '90', '--retry', '1', '-sS', url],
                            check=True, capture_output=True)
    return result.stdout


def fetch(name, destination):
    info = json.loads(request('https://api.polyhaven.com/info/' + name))
    files = json.loads(request('https://api.polyhaven.com/files/' + name))
    source = files['gltf']['1k']['gltf']
    doc = json.loads(request(source['url']))
    assert not doc.get('skins'), '蒙皮家具需使用完整动画加载器'
    # 固定家具先使用设计师默认静止姿态，原动画不参与本次导入。
    animation_count = len(doc.pop('animations', []))
    binary = bytearray()
    def append(data):
        while len(binary) % 4: binary.append(0)
        offset = len(binary)
        binary.extend(data)
        return offset
    buffer_offsets = []
    for b in doc['buffers']:
        url = source['include'][b['uri']]['url']
        data = request(url)
        assert len(data) == b['byteLength'], '二进制下载不完整'
        buffer_offsets.append(append(data))
    for view in doc['bufferViews']:
        view['byteOffset'] = view.get('byteOffset', 0) + buffer_offsets[view.get('buffer', 0)]
        view['buffer'] = 0
    for image in doc.get('images', []):
        uri = image.pop('uri')
        data = request(source['include'][uri]['url'])
        assert len(data) == source['include'][uri]['size'], '贴图下载不完整'
        at = append(data)
        image['bufferView'] = len(doc['bufferViews'])
        image['mimeType'] = 'image/png' if uri.endswith('.png') else 'image/jpeg'
        doc['bufferViews'].append({'buffer':0, 'byteOffset':at, 'byteLength':len(data)})
    doc['buffers'] = [{'byteLength':len(binary)}]
    while len(binary) % 4: binary.append(0)
    serialized = json.dumps(doc, separators=(',', ':')).encode()
    serialized += b' ' * (-len(serialized) % 4)
    length = 12 + 8 + len(serialized) + 8 + len(binary)
    glb = struct.pack('<III', 0x46546C67, 2, length)
    glb += struct.pack('<II', len(serialized), 0x4E4F534A) + serialized
    glb += struct.pack('<II', len(binary), 0x004E4942) + binary
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(glb)
    destination.with_suffix('.source.json').write_text(json.dumps({'source':source['url'], 'info':info,
        'license':'CC0-1.0', 'omittedAnimations':animation_count,
        'modification':'packed original 1k glTF and textures into GLB, default node pose'}, indent=2) + '\n')
    print(json.dumps({'name':name, 'bytes':length, 'triangles':info['polycount']}), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('name')
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    fetch(args.name, args.destination)
