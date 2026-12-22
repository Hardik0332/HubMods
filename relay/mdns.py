"""Announces the dock, so that the Stream Deck app finds it without an address.

Real docks announce themselves over multicast DNS (RFC 6762) as "_elg._tcp".
This does the same from inside WSL. It cannot be done on the Windows side: the
app looks the name up in a way that ignores answers from its own computer.
Only this PC hears it, because WSL has a network of its own.

Needs only the Python standard library.
"""

import asyncio
import socket
import struct

GROUP, PORT = "224.0.0.251", 5353
SERVICE = "_elg._tcp.local"
A, PTR, TXT, AAAA, SRV, ANY = 1, 12, 16, 28, 33, 255
ONLY_ONE = 0x8000  # "replaces what you knew", for records that only we have
MINUTES_2, MINUTES_75 = 120, 4500  # lifetimes the standard recommends


def encode_name(name):
    return b"".join(bytes([len(part)]) + part for part in name.encode().split(b".")) + b"\0"


def read_name(data, at):
    """(name in lower case, position after it)"""
    parts, end = [], None
    for _ in range(64):  # a damaged packet can point in circles
        size = data[at]
        if size >= 0xC0:
            end = end or at + 2
            at = struct.unpack_from("!H", data, at)[0] & 0x3FFF
        elif size:
            parts.append(data[at + 1 : at + 1 + size])
            at += 1 + size
        else:
            return b".".join(parts).decode("utf-8", "replace").lower(), end or at + 1
    raise ValueError("endless name")


def questions(data):
    """The (name, type) pairs a packet asks for; none if it is an answer or damaged."""
    try:
        _, flags, count = struct.unpack_from("!HHH", data)
        if flags & 0x8000:
            return []
        found, at = [], 12
        for _ in range(count):
            name, at = read_name(data, at)
            found.append((name, struct.unpack_from("!H", data, at)[0]))
            at += 4
        return found
    except (struct.error, IndexError, ValueError):
        return []


class Announcer(asyncio.DatagramProtocol):
    def __init__(self, address, port, serial, firmware):
        self.address = address
        host = f"hubmods-{serial.lower()}.local"
        name = f"HubMods.{SERVICE}"  # one word: the app shows only the last one
        # The app ignores docks that leave out the firmware and hardware versions.
        details = {"dt": "215", "md": "HubMods", "pv": "1.0", "sn": serial, "fw": firmware, "hwrev": "0200"}
        text = b"".join(bytes([len(item)]) + item for item in (f"{k}={v}".encode() for k, v in details.items()))
        number = socket.inet_aton(address)
        self.records = [  # name, type, class, lifetime, content
            (SERVICE, PTR, 1, MINUTES_75, encode_name(name)),
            (name, SRV, 1 | ONLY_ONE, MINUTES_2, struct.pack("!HHH", 0, 0, port) + encode_name(host)),
            (name, TXT, 1 | ONLY_ONE, MINUTES_75, text),
            (host, A, 1 | ONLY_ONE, MINUTES_2, number),
            # Windows asks for this as well, and waits seconds if nobody answers.
            (host, AAAA, 1 | ONLY_ONE, MINUTES_2, bytes(10) + b"\xff\xff" + number),
        ]
        self.transport = None

    def packet(self, gone=False):
        body = b"".join(
            encode_name(name) + struct.pack("!HHIH", kind, cls, 0 if gone else life, len(content)) + content
            for name, kind, cls, life, content in self.records
        )
        return struct.pack("!HHHHHH", 0, 0x8400, 0, len(self.records), 0, 0) + body

    def asked(self, data):
        ours = {(name.lower(), kind) for name, kind, *_ in self.records}
        names = {name for name, _ in ours}
        return any(pair in ours or (pair[1] == ANY and pair[0] in names) for pair in questions(data))

    def send(self, gone=False):
        self.transport.sendto(self.packet(gone), (GROUP, PORT))

    # ---- asyncio

    def connection_made(self, transport):
        self.transport = transport

    def datagram_received(self, data, sender):
        if sender[0] != self.address and self.asked(data):
            self.send()

    def error_received(self, error):
        pass

    async def run(self):
        """Until cancelled."""
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)  # next to avahi
        own = socket.inet_aton(self.address)
        try:
            sock.bind(("", PORT))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(GROUP) + own)
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, own)
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)
            sock.setblocking(False)
            await asyncio.get_running_loop().create_datagram_endpoint(lambda: self, sock=sock)
        except OSError:
            sock.close()
            raise
        try:
            for pause in (0, 1, 2):  # packets can get lost
                await asyncio.sleep(pause)
                self.send()
            await asyncio.Event().wait()
        finally:
            self.send(gone=True)
            self.transport.close()
