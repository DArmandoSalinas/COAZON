"""Remove metadata (EXIF, GPS, XMP, IPTC, comments) from uploaded images.

Prescription photos can carry the phone's location and device details. The app
re-encodes photos before upload, and this module strips whatever still arrives
before the image goes to the AI provider. Pixels are not re-encoded, so no
dependency (Pillow) and no quality loss.

Supported: JPEG, PNG, WebP, HEIC/HEIF. Anything else is refused.
"""

from __future__ import annotations

import struct

# JPEG APPn and COM markers that hold metadata. APP0 (JFIF) and APP2 (ICC
# colour profile) are kept so colours stay right; APP14 (Adobe, colour
# transform flag) is kept because decoders need it.
_JPEG_DROP = {0xE1, 0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xEB, 0xEC, 0xED, 0xEF, 0xFE}
_PNG_DROP = {b"eXIf", b"tEXt", b"zTXt", b"iTXt", b"tIME"}
_WEBP_DROP = {b"EXIF", b"XMP "}


class UnsupportedImage(ValueError):
    pass


def sniff(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[4:8] == b"ftyp" and data[8:12] in (b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1", b"heim", b"heis"):
        return "heif"
    return None


def strip_jpeg(data: bytes) -> bytes:
    out = bytearray(data[:2])
    i = 2
    n = len(data)
    while i < n:
        if data[i] != 0xFF:
            raise UnsupportedImage("bad jpeg marker")
        marker = data[i + 1]
        if marker == 0xFF:  # fill byte
            i += 1
            continue
        if marker == 0xDA:  # start of scan: copy the rest (entropy data + EOI)
            out += data[i:]
            break
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            out += data[i:i + 2]
            i += 2
            continue
        if i + 4 > n:
            raise UnsupportedImage("truncated jpeg")
        seg_len = struct.unpack(">H", data[i + 2:i + 4])[0]
        seg_end = i + 2 + seg_len
        if seg_len < 2 or seg_end > n:
            raise UnsupportedImage("truncated jpeg segment")
        if marker not in _JPEG_DROP:
            out += data[i:seg_end]
        i = seg_end
    return bytes(out)


def strip_png(data: bytes) -> bytes:
    out = bytearray(data[:8])
    i = 8
    n = len(data)
    while i + 8 <= n:
        length = struct.unpack(">I", data[i:i + 4])[0]
        ctype = data[i + 4:i + 8]
        end = i + 12 + length
        if end > n:
            raise UnsupportedImage("truncated png chunk")
        if ctype not in _PNG_DROP:
            out += data[i:end]
        i = end
        if ctype == b"IEND":
            break
    return bytes(out)


def strip_webp(data: bytes) -> bytes:
    body = bytearray()
    i = 12
    n = len(data)
    has_vp8x = False
    while i + 8 <= n:
        fourcc = data[i:i + 4]
        size = struct.unpack("<I", data[i + 4:i + 8])[0]
        end = i + 8 + size + (size & 1)
        chunk = bytearray(data[i:end])
        if fourcc in _WEBP_DROP:
            i = end
            continue
        if fourcc == b"VP8X" and size >= 1:
            has_vp8x = True
            # Clear EXIF (0x08) and XMP (0x04) flags in the VP8X feature byte.
            chunk[8] &= ~0x0C
        body += chunk
        i = end
    if not has_vp8x and len(body) == n - 12:
        return data
    riff_size = 4 + len(body)
    return b"RIFF" + struct.pack("<I", riff_size) + b"WEBP" + bytes(body)


# --- HEIF (ISO BMFF) -----------------------------------------------------------
#
# HEIC metadata is stored as items listed by meta > iinf (Exif, XMP/"mime"),
# located by meta > iloc: in the file (construction_method 0), inside meta >
# idat (1), or inside another item (2). The bytes of those extents are
# overwritten with zeros in place. Nothing moves, so every offset, the image
# data, and thumbnails stay valid; only the metadata content is gone.

_HEIF_META_TYPES = (b"Exif", b"mime")


def _boxes(data: bytes, start: int, end: int):
    i = start
    while i + 8 <= end:
        size = struct.unpack(">I", data[i:i + 4])[0]
        btype = data[i + 4:i + 8]
        header = 8
        if size == 1:
            size = struct.unpack(">Q", data[i + 8:i + 16])[0]
            header = 16
        elif size == 0:
            size = end - i
        if size < header or i + size > end:
            raise UnsupportedImage("bad heif box")
        yield i, size, header, btype
        i += size


def _rd(buf: bytes, pos: int, size: int) -> int:
    return int.from_bytes(buf[pos:pos + size], "big") if size else 0


def _iloc_items(data: bytes, start: int, size: int) -> list[dict]:
    size_field = struct.unpack(">I", data[start:start + 4])[0]
    header = 16 if size_field == 1 else 8
    version = data[start + header]
    p = start + header + 4
    b = data[p]
    offset_size, length_size = b >> 4, b & 0x0F
    b2 = data[p + 1]
    base_offset_size = b2 >> 4
    index_size = (b2 & 0x0F) if version in (1, 2) else 0
    p += 2
    clen = 2 if version < 2 else 4
    count = _rd(data, p, clen)
    p += clen
    items = []
    for _ in range(count):
        ilen = 2 if version < 2 else 4
        item_id = _rd(data, p, ilen)
        p += ilen
        method = 0
        if version in (1, 2):
            method = _rd(data, p, 2) & 0x0F
            p += 2
        p += 2  # data_reference_index
        base = _rd(data, p, base_offset_size)
        p += base_offset_size
        extent_count = _rd(data, p, 2)
        p += 2
        extents = []
        for _e in range(extent_count):
            p += index_size
            off = _rd(data, p, offset_size)
            p += offset_size
            ln = _rd(data, p, length_size)
            p += length_size
            extents.append((base + off, ln))
        items.append({"item_id": item_id, "method": method, "extents": extents})
    return items


def _iinf_meta_ids(data: bytes, start: int, end: int) -> set[int]:
    ids: set[int] = set()
    for i, csize, header, btype in _boxes(data, start, end):
        if btype != b"iinf":
            continue
        version = data[i + header]
        for k, ksize, kheader, ktype in _boxes(data, i + header + 4 + (2 if version == 0 else 4), i + csize):
            if ktype != b"infe":
                continue
            ver = data[k + kheader]
            if ver < 2:
                continue
            p = k + kheader + 4
            ilen = 2 if ver == 2 else 4
            item_id = _rd(data, p, ilen)
            p += ilen + 2  # + item_protection_index
            if data[p:p + 4] in _HEIF_META_TYPES:
                ids.add(item_id)
    return ids


def strip_heif(data: bytes) -> bytes:
    top = list(_boxes(data, 0, len(data)))
    meta = next((b for b in top if b[3] == b"meta"), None)
    if meta is None:
        return data
    ms, msz, mh, _ = meta
    children_start = ms + mh + 4
    children = list(_boxes(data, children_start, ms + msz))
    drop = _iinf_meta_ids(data, children_start, ms + msz)
    iloc = next((c for c in children if c[3] == b"iloc"), None)
    if not drop or iloc is None:
        return data
    idat = next((c for c in children if c[3] == b"idat"), None)
    out = bytearray(data)
    for it in _iloc_items(data, iloc[0], iloc[1]):
        if it["item_id"] not in drop:
            continue
        for off, ln in it["extents"]:
            if not ln:
                continue
            if it["method"] == 0:
                a = off
            elif it["method"] == 1 and idat is not None:
                a = idat[0] + idat[2] + off
            else:
                raise UnsupportedImage("unsupported heif metadata location")
            if a < 0 or a + ln > len(out):
                raise UnsupportedImage("bad heif metadata extent")
            out[a:a + ln] = b"\x00" * ln
    return bytes(out)


def strip_metadata(data: bytes) -> tuple[bytes, str]:
    kind = sniff(data)
    if kind == "jpeg":
        return strip_jpeg(data), kind
    if kind == "png":
        return strip_png(data), kind
    if kind == "webp":
        return strip_webp(data), kind
    if kind == "heif":
        return strip_heif(data), kind
    raise UnsupportedImage("unsupported image format")
