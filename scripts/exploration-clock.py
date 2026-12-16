#!/usr/bin/env python3
"""持续探索的时间账本：区分心跳覆盖、无人确认间隔与暂停。不会自动唤醒代理。"""
import argparse
import datetime as dt
import fcntl
import json
from pathlib import Path
import time

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / 'docs' / 'exploration' / 'clock.json'
LEASE = 180.0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['resume', 'heartbeat', 'pause', 'status'])
    parser.add_argument('--phase', default='探索与实现')
    parser.add_argument('--note', default='')
    args = parser.parse_args()
    STATE.parent.mkdir(parents=True, exist_ok=True)
    now = time.time()
    monotonic = time.monotonic()
    with (STATE.parent / '.clock.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(STATE.read_text()) if STATE.exists() else {
            'version': 1, 'started_utc': dt.datetime.now(dt.timezone.utc).isoformat(),
            'heartbeat_covered_seconds': 0, 'unconfirmed_seconds': 0,
            'state': 'paused', 'events': [],
            'note': '心跳覆盖时长含推理及工具执行，不能等同纯编码时间或无人值守保障。',
        }
        if args.action == 'status':
            print(json.dumps(state, ensure_ascii=False, indent=2))
            return
        previous = state.get('last_monotonic', monotonic)
        # monotonic 重置意味着宿主重启；不把离线时间记作工作。
        interval = max(0, monotonic - previous) if monotonic >= previous else 0
        if state['state'] == 'running':
            state['heartbeat_covered_seconds'] += min(interval, LEASE)
            state['unconfirmed_seconds'] += max(0, interval - LEASE)
        state.update(state='paused' if args.action == 'pause' else 'running',
                     last_monotonic=monotonic, last_epoch=now, phase=args.phase)
        state['events'].append({'utc': dt.datetime.now(dt.timezone.utc).isoformat(),
                                'action': args.action, 'phase': args.phase, 'note': args.note,
                                'covered_seconds': round(state['heartbeat_covered_seconds'], 1),
                                'unconfirmed_seconds': round(state['unconfirmed_seconds'], 1)})
        temporary = STATE.with_suffix('.tmp')
        temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2) + '\n')
        temporary.replace(STATE)
        print(json.dumps({key: state[key] for key in ['state', 'phase', 'heartbeat_covered_seconds',
                                                     'unconfirmed_seconds']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
