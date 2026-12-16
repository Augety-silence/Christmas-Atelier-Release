"""仅供本地审阅的静态预览及逐帧接收，不发布、不修改站点文件。"""
import argparse
import json
import re
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--directory', required=True)
parser.add_argument('--output', required=True)
parser.add_argument('--port', type=int, default=8765)
args = parser.parse_args()
output = Path(args.output).resolve()
output.mkdir(parents=True, exist_ok=True)
video_lock = threading.Lock()
videos = {}


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        video = re.fullmatch(r'/film-video/([a-z0-9][a-z0-9-]{0,50})\.h264\?chunk=(\d{1,5})', self.path)
        if video:
            self.save_video(video[1], int(video[2]))
            return
        match = re.fullmatch(r'/film-frames/(tour|sample|expanded)/(\d{4})', self.path)
        if not match:
            self.send_error(404)
            return
        try:
            length = int(self.headers.get('Content-Length', 0))
        except ValueError:
            self.send_error(400)
            return
        if not 4 <= length <= 8_000_000 or int(match[2]) >= 10000:
            self.send_error(413)
            return
        data = self.rfile.read(length)
        if len(data) != length or not data.startswith(b'\xff\xd8') or not data.endswith(b'\xff\xd9'):
            self.send_error(400)
            return
        folder = output / match[1]
        folder.mkdir(exist_ok=True)
        (folder / f'{match[2]}.jpg').write_bytes(data)
        self.respond({'saved': match[2], 'bytes': length})

    def save_video(self, name, sequence):
        try:
            length = int(self.headers.get('Content-Length', 0))
        except ValueError:
            self.send_error(400)
            return
        if not 4 <= length <= 8_000_000:
            self.send_error(413)
            return
        data = self.rfile.read(length)
        if len(data) != length or not data.startswith((b'\x00\x00\x01', b'\x00\x00\x00\x01')):
            self.send_error(400)
            return
        folder = output / 'video'
        folder.mkdir(exist_ok=True)
        path = folder / f'{name}.h264'
        with video_lock:
            current = videos.get(name)
            if sequence == 0:
                if current is not None or path.exists():
                    self.send_error(409)
                    return
                current = {'next': 0, 'bytes': 0}
            elif current is None or current['next'] != sequence or not path.is_file() or path.stat().st_size != current['bytes']:
                self.send_error(409)
                return
            if current['bytes'] + length > 512_000_000:
                self.send_error(413)
                return
            try:
                with path.open('xb' if sequence == 0 else 'ab') as stream:
                    stream.write(data)
            except OSError:
                self.send_error(500)
                return
            current['bytes'] += length
            current['next'] += 1
            videos[name] = current
            response = {'saved': name, 'chunk': sequence, 'bytes': length, 'totalBytes': current['bytes']}
        self.respond(response)

    def respond(self, value):
        response = json.dumps(value).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def log_message(self, format, *args):
        if args and str(args[0]).startswith(('POST /film-frames/', 'POST /film-video/')):
            return
        super().log_message(format, *args)


ThreadingHTTPServer(('0.0.0.0', args.port), partial(Handler, directory=args.directory)).serve_forever()
