#!/usr/bin/env python3
"""把已验源码检查点同步到精简副本；只清除旧清单中未被修改的过期文件。"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import tempfile


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destination', required=True, type=Path)
    parser.add_argument('--checkpoint', required=True)
    parser.add_argument('--status', default='exploration-in-progress',
                        choices=['exploration-in-progress', 'review-ready'])
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    destination = args.destination.resolve()
    if destination == root or destination.is_relative_to(root) or root.is_relative_to(destination):
        raise SystemExit('精简副本必须位于主工程之外，且不能覆盖主工程父目录。')
    spec = importlib.util.spec_from_file_location('source_package', root / 'scripts/package-source.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    sources = [(name, path) for name, path in module.collect(root)
               if not (name.startswith('dist/qa-') or name.startswith('dist/__qa-'))]
    included = {name for name, _ in sources}
    missing = module.required_files() - included
    if missing:
        raise SystemExit('副本缺少必要内容：' + ', '.join(sorted(missing)))
    destination.mkdir(parents=True, exist_ok=True)
    manifest_path = destination / 'snapshot-manifest.json'
    previous = json.loads(manifest_path.read_text()) if manifest_path.exists() else {'files': []}
    entries = []
    for name, source in sources:
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        digest = sha(source)
        if not target.is_file() or sha(target) != digest:
            descriptor, temporary = tempfile.mkstemp(prefix='.snapshot-', dir=target.parent)
            os.close(descriptor)
            try:
                shutil.copy2(source, temporary)
                if sha(Path(temporary)) != digest:
                    raise RuntimeError('复制校验失败：' + name)
                Path(temporary).replace(target)
            finally:
                Path(temporary).unlink(missing_ok=True)
        entries.append({'path': name, 'bytes': source.stat().st_size, 'sha256': digest})
    removed, retained = [], []
    for old in previous.get('files', []):
        name = old['path']
        if name in included:
            continue
        target = destination / name
        if not target.resolve().is_relative_to(destination):
            raise RuntimeError('旧清单包含越界路径。')
        if target.is_file():
            if sha(target) == old['sha256']:
                target.unlink(); removed.append(name)
            else:
                retained.append(name)
    for entry in entries:
        if sha(destination / entry['path']) != entry['sha256']:
            raise RuntimeError('副本最终校验失败：' + entry['path'])
    manifest = {'checkpoint': args.checkpoint, 'status': args.status,
                'policy': '保留全部素材和已构建程序；排除依赖、历史大图、临时qa bundle。只删除旧清单中内容未变的过期文件。',
                'files': entries, 'removedStaleFiles': removed, 'retainedChangedFiles': retained}
    temporary = manifest_path.with_suffix('.tmp')
    temporary.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(manifest_path)
    print(json.dumps({'checkpoint': args.checkpoint, 'files': len(entries),
                      'mib': round(sum(e['bytes'] for e in entries) / 2**20, 2),
                      'removedStale': len(removed), 'retainedChanged': retained}, ensure_ascii=False))


if __name__ == '__main__':
    main()
