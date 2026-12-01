"""The Wii's log, live: every line the kernel logs, as it logs it, sent to this computer over UDP
(the kernel's log_host setting, port 51450). For watching a test as it runs, e.g. a file transfer
in a match: the game's own timing lines (game pacing, slow polls, PERF rb) show any hitch.

    python tools/wii_live.py [--port 51450] [--save live.log] [--only WORDS]

Needs a kernel with log_host set to this computer (config.ini, or a test build's compiled-in
settings). Lines about file transfers, timing and problems are marked.
"""
import argparse
import socket
import sys
import time

MARK = {
    'files:': '[FILES]',
    'game pacing': '[TIMING]',
    'slow polls': '[TIMING]',
    'PERF rb': '[TIMING]',
    'game over': '[GAME]',
    'freeze': '[PROBLEM]',
    'desync': '[PROBLEM]',
    'crash': '[PROBLEM]',
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=51450)
    ap.add_argument('--save')
    ap.add_argument('--only', help='show only lines with one of these words (comma-separated)')
    a = ap.parse_args()
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(('', a.port))
    only = [w.strip() for w in a.only.split(',')] if a.only else None
    out = open(a.save, 'a') if a.save else None
    print(f'listening for the Wii\'s log on UDP {a.port}...', flush=True)
    while True:
        data, addr = s.recvfrom(65536)
        for line in data.decode('utf-8', 'replace').splitlines():
            if not line.strip() or (only and not any(w in line for w in only)):
                continue
            tag = next((t for k, t in MARK.items() if k in line), '')
            stamp = time.strftime('%H:%M:%S')
            text = f'{stamp} {tag:9} {line}'
            print(text, flush=True)
            if out:
                out.write(text + '\n')
                out.flush()


if __name__ == '__main__':
    sys.exit(main())
