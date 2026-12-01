"""The Wii's replays and problem reports, over the network (SlippWii's file service, port 51442;
Nintendont/kernel/slippi_online/so_fileserve.h has the protocol).

    python tools/wii_files.py --wii-ip IP list [replays|logs]
    python tools/wii_files.py --wii-ip IP get replays NAME [--out DIR]
    python tools/wii_files.py --wii-ip IP get-all replays [--out DIR]   (each one not already in DIR)
    python tools/wii_files.py --wii-ip IP delete replays NAME

A request in a match is answered "busy" and is asked again until the match is over (unless the
kernel was built or set with fileserve_in_match=1). Each download says how fast it went.
"""
import argparse
import socket
import struct
import sys
import time
from pathlib import Path

PORT = 51442
FOLDERS = {'replays': 0, 'logs': 1}
LIST, READ, DELETE, SPACE = 10, 11, 12, 13
STATUS = {0: 'ok', 1: 'busy (a match: asking again)', 2: 'refused', 3: 'not found', 4: 'the card failed'}


class Wii:
    def __init__(self, ip, timeout=10):
        self.s = socket.create_connection((ip, PORT), timeout=timeout)
        self.busy_waits = 0

    def _recv(self, n):
        b = b''
        while len(b) < n:
            c = self.s.recv(n - len(b))
            if not c:
                raise ConnectionError('the Wii hung up')
            b += c
        return b

    def ask(self, kind, folder, number=0, name=''):
        nb = name.encode('ascii')
        body = bytes([kind, folder]) + struct.pack('>I', number) + bytes([len(nb)]) + nb
        while True:
            self.s.sendall(struct.pack('>I', len(body)) + body)
            n = struct.unpack('>I', self._recv(4))[0]
            r = self._recv(n)
            status = r[1]
            if status == 1:
                self.busy_waits += 1
                time.sleep(0.5)
                continue
            nl = r[7]
            return status, r[8 + nl:]

    def list(self, folder):
        out, start = [], 0
        while True:
            st, p = self.ask(LIST, folder, start)
            if st:
                raise RuntimeError(STATUS.get(st, st))
            total, count = struct.unpack('>I', p[:4])[0], p[4]
            i = 5
            for _ in range(count):
                nl = p[i]
                name = p[i + 1:i + 1 + nl].decode('ascii')
                size = struct.unpack('>I', p[i + 1 + nl:i + 5 + nl])[0]
                in_progress = bool(p[i + 5 + nl] & 1)
                out.append((name, size, in_progress))
                i += 6 + nl
            start += count
            if not count or start >= total:
                return out

    def space(self, folder):
        st, p = self.ask(SPACE, folder)
        if st:
            raise RuntimeError(STATUS.get(st, st))
        return struct.unpack('>II', p[:8])

    def get(self, folder, name, dest, progress=None):
        data, off, size = bytearray(), 0, None
        t0 = time.time()
        while size is None or off < size:
            st, p = self.ask(READ, folder, off, name)
            if st:
                raise RuntimeError(f'{name}: {STATUS.get(st, st)}')
            size, n = struct.unpack('>II', p[:8])
            if n == 0:
                break
            data += p[8:8 + n]
            off += n
            if progress:
                progress(name, off, size, time.time() - t0, self.busy_waits)
        if len(data) != size:
            raise RuntimeError(f'{name}: got {len(data)} of {size} bytes')
        dest.write_bytes(bytes(data))
        return size, time.time() - t0

    def delete(self, folder, name):
        st, _ = self.ask(DELETE, folder, 0, name)
        return STATUS.get(st, st)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--wii-ip', required=True)
    ap.add_argument('--out', default='.')
    ap.add_argument('cmd', choices=['list', 'get', 'get-all', 'delete', 'space'])
    ap.add_argument('folder', nargs='?', default='replays', choices=list(FOLDERS))
    ap.add_argument('name', nargs='?')
    a = ap.parse_args()
    w = Wii(a.wii_ip)
    f = FOLDERS[a.folder]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    if a.cmd == 'space':
        free, total = w.space(f)
        print(f'{a.folder} drive: {free / 1024:.0f} MB free of {total / 1024:.0f} MB')
    elif a.cmd == 'list':
        files = w.list(f)
        for name, size, busy in files:
            print(f'{size:>10}  {name}{"   (being written: the game being played)" if busy else ""}')
        print(f'{len(files)} files, {sum(s for _, s, _ in files) / 1e6:.1f} MB')
    elif a.cmd in ('get', 'get-all'):
        names = [(a.name, None)] if a.cmd == 'get' else [
            (n, s) for n, s, busy in w.list(f) if not busy and not (out / n).exists()]
        total_b = total_t = 0

        def progress(name, done, size, took, busy):
            print(f'\r  {name}: {done * 100 // max(size, 1):3d}%  {done / 1e6:6.2f}/{size / 1e6:.2f} MB  '
                  f'{done / max(took, 1e-6) / 1e6:5.2f} MB/s  busy waits {busy}', end='', flush=True)

        for name, _ in names:
            size, took = w.get(f, name, out / name, progress)
            print()
            total_b += size
            total_t += took
            print(f'{name}: {size} bytes in {took:.2f} s ({size / max(took, 1e-6) / 1e6:.2f} MB/s)', flush=True)
        if names:
            print(f'{len(names)} files, {total_b / 1e6:.1f} MB in {total_t:.1f} s '
                  f'({total_b / max(total_t, 1e-6) / 1e6:.2f} MB/s); busy waits: {w.busy_waits}')
    else:
        print(w.delete(f, a.name))


if __name__ == '__main__':
    sys.exit(main())
