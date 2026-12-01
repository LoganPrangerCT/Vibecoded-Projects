"""Read scoreboard metadata only; never modify or upload replay files."""
import struct


class Reader:
    def __init__(self, data):
        self.data, self.pos = data, 0

    def number(self, fmt):
        value = struct.unpack_from('<' + fmt, self.data, self.pos)[0]
        self.pos += struct.calcsize('<' + fmt)
        return value

    def string(self):
        length = self.number('i')
        if abs(length) > 100000:
            raise ValueError('Invalid replay string length')
        size = abs(length) * (2 if length < 0 else 1)
        raw = self.data[self.pos:self.pos + size]
        if len(raw) != size:
            raise ValueError('Truncated replay string')
        self.pos += size
        return raw.decode('utf-16-le' if length < 0 else 'utf8').rstrip('\0')

    def properties(self):
        result = {}
        for _ in range(10000):
            name = self.string()
            if name == 'None':
                return result
            kind = self.string()
            size, index = self.number('i'), self.number('i')
            if size < 0 or self.pos + size > len(self.data):
                raise ValueError('Invalid replay property size')
            end = self.pos + size
            value = None
            if kind in ('IntProperty', 'FloatProperty', 'QWordProperty'):
                value = self.number({'IntProperty': 'i', 'FloatProperty': 'f', 'QWordProperty': 'Q'}[kind])
            elif kind in ('StrProperty', 'NameProperty'):
                value = self.string()
            elif kind == 'BoolProperty':
                value = bool(self.number('B'))
                end = self.pos
            elif kind == 'ByteProperty':
                tag = self.string()
                value = self.number('B') if tag == 'None' else self.string()
                end = self.pos
            elif kind == 'StructProperty':
                self.string()
                end = self.pos + size
            elif kind == 'ArrayProperty' and name in ('PlayerStats', 'Goals'):
                count = self.number('i')
                if not 0 <= count <= 1000:
                    raise ValueError('Invalid replay array count')
                value = [self.properties() for _ in range(count)]
            self.pos = end
            result[name] = value
        raise ValueError('Replay properties missing terminator')


def read_header(path):
    with open(path, 'rb') as stream:
        size, crc = struct.unpack('<II', stream.read(8))
        if not 16 <= size <= 2_000_000:
            raise ValueError('Invalid replay header size')
        data = stream.read(size)
    if len(data) != size:
        raise ValueError('Truncated replay header')
    reader = Reader(data)
    engine, licensee = reader.number('i'), reader.number('i')
    if engine >= 868 and licensee >= 18:
        reader.number('i')
    reader.string()
    return reader.properties()
