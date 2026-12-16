#!/usr/bin/env python3
"""将完整1080p场景帧编码为H264介绍片，源帧率较低时使用运动补偿补帧。"""

import argparse
import math
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


def ffmpeg_binary():
    installed = shutil.which('ffmpeg')
    if installed:
        return installed
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError as error:
        raise ValueError('需要已安装的 ffmpeg，或可选的 imageio_ffmpeg') from error


def jpeg_dimensions(path):
    with path.open('rb') as stream:
        data = stream.read(65536)
        stream.seek(-2, 2)
        complete = stream.read(2) == b'\xff\xd9'
    if not complete or not data.startswith(b'\xff\xd8'):
        raise ValueError(f'帧不是完整JPEG：{path.name}')
    offset = 2
    while offset < len(data):
        if data[offset] != 0xff:
            raise ValueError(f'JPEG头格式无效：{path.name}')
        while offset < len(data) and data[offset] == 0xff:
            offset += 1
        if offset >= len(data):
            break
        marker = data[offset]
        offset += 1
        if marker in {0xd8, 0xd9, 0x01} or 0xd0 <= marker <= 0xd7:
            continue
        if offset + 2 > len(data):
            break
        length = int.from_bytes(data[offset:offset + 2], 'big')
        if length < 2 or offset + length > len(data):
            break
        if marker in {0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf}:
            if length < 8:
                break
            height = int.from_bytes(data[offset + 3:offset + 5], 'big')
            width = int.from_bytes(data[offset + 5:offset + 7], 'big')
            return width, height
        if marker == 0xda:
            break
        offset += length
    raise ValueError(f'无法读取JPEG尺寸：{path.name}')


def validate_frames(folder, fps, duration):
    total = math.ceil(duration * fps) + 1
    if not folder.is_dir():
        raise ValueError('帧目录不存在')
    for index in range(total):
        path = folder / f'{index:04d}.jpg'
        if not path.is_file() or path.stat().st_size < 12:
            raise ValueError(f'帧序列缺失或尚未完成：{path.name}')
        if jpeg_dimensions(path) != (1920, 1080):
            raise ValueError(f'画面须为1920×1080：{path.name}')
    return total


def encoding_command(ffmpeg, args, total, temporary_output):
    duration = f'{args.duration:g}'
    command = [ffmpeg, '-hide_banner', '-nostdin', '-n',
               '-filter_complex_threads', '4',
               '-framerate', str(args.input_fps), '-start_number', '0',
               '-i', str(args.frames / '%04d.jpg')]
    # 浏览器JPEG是全范围601矩阵；转换矩阵后明确使用HD视频709标签。
    video = (f'[0:v]trim=end_frame={total},'
             'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,'
             'format=yuv420p,'
             'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709,'
             'tpad=stop_mode=clone:stop_duration=0.5,')
    if args.input_fps < args.output_fps:
        # FFmpeg的mb_size上限为16；保留切镜检测，避免跨镜头估计运动。
        video += (f'minterpolate=fps={args.output_fps}:mi_mode=mci:mc_mode=obmc:'
                  'mb_size=16:search_param=8:vsbmc=0:scd=fdiff,')
    else:
        video += f'fps={args.output_fps},'
    video += f'trim=duration={duration},setpts=PTS-STARTPTS[video]'
    filters = [video]
    if not args.no_audio:
        audio = Path(__file__).resolve().parent.parent / 'src/assets/audio'
        warm, fire = audio / 'warm-cabin.mp3', audio / 'fireplace-soft.ogg'
        if not warm.is_file() or not fire.is_file():
            raise ValueError('工程原有室内音轨或柴火音轨缺失')
        command += ['-stream_loop', '-1', '-i', str(warm),
                    '-stream_loop', '-1', '-i', str(fire)]
        fade = min(1.0, args.duration / 2)
        filters += [
            f'[1:a]volume=0.12,afade=t=in:st=0:d={fade:g},'
            f'afade=t=out:st={args.duration - fade:g}:d={fade:g}[warm]',
            "[2:a]volume='if(between(t,5,25),0.18,0)':eval=frame,"
            'afade=t=in:st=5:d=0.5,afade=t=out:st=24.5:d=0.5[fire]',
            f'[warm][fire]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,'
            f'atrim=duration={duration},asetpts=PTS-STARTPTS[audio]',
        ]
    command += ['-filter_complex', ';'.join(filters), '-map', '[video]']
    if not args.no_audio:
        command += ['-map', '[audio]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000']
    command += ['-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-threads', '8',
                '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709',
                '-colorspace', 'bt709', '-color_range', 'tv',
                '-r', str(args.output_fps), '-t', duration, '-movflags', '+faststart',
                '-metadata', 'title=圣诞木屋 · 场景介绍审阅片', str(temporary_output)]
    return command


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--frames', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--input-fps', type=int, default=30)
    parser.add_argument('--output-fps', type=int, default=30)
    parser.add_argument('--duration', type=float, default=30)
    parser.add_argument('--no-audio', action='store_true')
    args = parser.parse_args()
    try:
        if not 1 <= args.input_fps <= 60 or not 1 <= args.output_fps <= 60:
            raise ValueError('输入和输出帧率须为1–60的整数')
        if not math.isfinite(args.duration) or not 0 < args.duration <= 30:
            raise ValueError('片长须大于0且不超过30秒')
        args.frames, args.output = args.frames.resolve(), args.output.resolve()
        if args.output.suffix.lower() != '.mp4':
            raise ValueError('输出须为MP4文件')
        if args.output.exists():
            raise ValueError('输出已存在，请使用新的文件名')
        total = validate_frames(args.frames, args.input_fps, args.duration)
        ffmpeg = ffmpeg_binary()
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='.cinematic-', dir=args.output.parent) as temporary:
            encoded = Path(temporary) / 'film.mp4'
            subprocess.run(encoding_command(ffmpeg, args, total, encoded), check=True)
            if not encoded.is_file() or encoded.stat().st_size == 0:
                raise ValueError('编码未生成有效文件')
            # 同目录硬链接发布成品，最终文件即使同时出现也不会被覆盖。
            os.link(encoded, args.output)
        print(f'已生成 {args.output.name}：1920×1080，{args.output_fps}fps，{args.duration:g}秒；'
              f'源帧率{args.input_fps}fps，验证{total}张连续JPEG。')
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'编码失败：{error}\n')


if __name__ == '__main__':
    main()
