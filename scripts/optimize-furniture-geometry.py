"""按全部顶点属性的原始位模式去重；逐三角形验证，不减面或改变造型。"""
import argparse
import base64
import json
from pathlib import Path
import numpy as np


def optimize(path):
    doc = json.loads(path.read_text())
    old_bytes = path.stat().st_size
    original_vertices = final_vertices = triangles = 0
    for mesh in doc['meshes']:
        for primitive in mesh['primitives']:
            arrays = {name: np.frombuffer(base64.b64decode(attr['data']), dtype='<u4')
                      .reshape(-1, attr['size']) for name, attr in primitive['attributes'].items()}
            count = len(arrays['POSITION'])
            assert all(len(array) == count for array in arrays.values())
            indices = np.frombuffer(base64.b64decode(primitive['indices']), dtype='<u4') \
                if primitive['indices'] else np.arange(count, dtype='<u4')
            assert len(indices) == primitive['triangles'] * 3
            bits = np.concatenate(list(arrays.values()), axis=1)
            _, first, inverse = np.unique(bits, axis=0, return_index=True, return_inverse=True)
            # 按首现顺序组织索引，提高连续三角形访问的缓存局部性。
            order = np.argsort(first)
            remap = np.empty(len(order), dtype='<u4')
            remap[order] = np.arange(len(order), dtype='<u4')
            kept = first[order]
            new_indices = remap[inverse[indices]]
            saved = (count - len(kept)) * bits.shape[1] * 4
            index_cost = 0 if primitive['indices'] else new_indices.nbytes
            if saved > index_cost:
                for name, array in arrays.items():
                    compact = array[kept]
                    assert np.array_equal(array[indices], compact[new_indices]), name + '逐三角形属性完全一致'
                    primitive['attributes'][name]['data'] = base64.b64encode(compact.tobytes()).decode()
                primitive['indices'] = base64.b64encode(new_indices.tobytes()).decode()
                final_vertices += len(kept)
            else:
                final_vertices += count
            original_vertices += count
            triangles += primitive['triangles']
    path.write_text(json.dumps(doc, separators=(',', ':')) + '\n')
    return dict(file=path.name, beforeBytes=old_bytes, afterBytes=path.stat().st_size,
                originalVertices=original_vertices, storedVertices=final_vertices,
                triangles=triangles, triangleAttributesBitwiseIdentical=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('paths', nargs='+', type=Path)
    args = parser.parse_args()
    print(json.dumps([optimize(path) for path in args.paths], indent=2))
