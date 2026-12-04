"""Uploaded prescription photos lose EXIF/GPS before they reach the AI provider."""

from __future__ import annotations

import base64
import struct
import zlib

import pytest


def _tiff_exif(make: bytes = b"TestMake", with_gps: bool = True) -> bytes:
    """Minimal little-endian TIFF with Make and a GPS IFD."""
    # Header
    out = bytearray(b"II*\x00")
    # IFD0 at offset 8 with 2 entries: Make, GPS IFD pointer
    ifd0_off = 8
    n = 2
    ifd0 = bytearray(struct.pack("<H", n))
    # data area after IFD0 (2 + 12*n + 4)
    data_off = ifd0_off + 2 + 12 * n + 4
    make_val = make + b"\x00"
    gps_ifd_off = data_off + len(make_val)
    ifd0 += struct.pack("<HHI", 0x010F, 2, len(make_val)) + struct.pack("<I", data_off)
    ifd0 += struct.pack("<HHII", 0x8825, 4, 1, gps_ifd_off)
    ifd0 += struct.pack("<I", 0)
    gps = struct.pack("<H", 1)
    gps += struct.pack("<HH", 0x0001, 2) + struct.pack("<I", 2) + b"N\x00\x00\x00"
    gps += struct.pack("<I", 0)
    out += struct.pack("<I", ifd0_off) + ifd0 + make_val + gps
    return bytes(out)


def _jpeg_with_exif() -> bytes:
    exif = b"Exif\x00\x00" + _tiff_exif()
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif) + 2) + exif
    xmp = b"http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>SECRET-XMP</x:xmpmeta>"
    app1x = b"\xff\xe1" + struct.pack(">H", len(xmp) + 2) + xmp
    com = b"\xff\xfe" + struct.pack(">H", 12) + b"comment123"
    # tiny valid-ish jpeg: SOI, APP1 exif, APP1 xmp, COM, SOS + data, EOI
    sos = b"\xff\xda" + struct.pack(">H", 8) + b"\x01\x01\x00\x00\x3f\x00" + b"\x12\x34\x56"
    return b"\xff\xd8" + app1 + app1x + com + sos + b"\xff\xd9"


def _png_chunk(t: bytes, d: bytes) -> bytes:
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)


def _png_with_exif() -> bytes:
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"eXIf", _tiff_exif())
            + _png_chunk(b"tEXt", b"Comment\x00hello") + _png_chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00"))
            + _png_chunk(b"IEND", b""))


def _webp_with_exif() -> bytes:
    vp8x = b"VP8X" + struct.pack("<I", 10) + bytes([0x08 | 0x04]) + b"\x00\x00\x00" + b"\x00\x00\x00" + b"\x00\x00\x00"
    exif = _tiff_exif()
    exif_chunk = b"EXIF" + struct.pack("<I", len(exif)) + exif + (b"\x00" if len(exif) & 1 else b"")
    xmp = b"<x:xmpmeta>SECRET-XMP</x:xmpmeta>"
    xmp_chunk = b"XMP " + struct.pack("<I", len(xmp)) + xmp + (b"\x00" if len(xmp) & 1 else b"")
    vp8 = b"VP8 " + struct.pack("<I", 4) + b"\x00\x00\x00\x00"
    body = b"WEBP" + vp8x + vp8 + exif_chunk + xmp_chunk
    return b"RIFF" + struct.pack("<I", len(body)) + body



# Real files with EXIF (Make "TestMake", GPS 25.66N 100.3W) written by Pillow/pillow-heif
# and one HEIC written by macOS sips (Apple's HEIF encoder).
SAMPLES = {
    't.jpg': '/9j/4AAQSkZJRgABAQAAAQABAAD/4QC0RXhpZgAATU0AKgAAAAgAAwEPAAIAAAAJAAAAMgEQAAIAAAAKAAAAPIglAAQAAAABAAAARgAAAABUZXN0TWFrZQAAVGVzdE1vZGVsAAAEAAEAAgAAAAJOAAAAAAIABQAAAAMAAAB8AAMAAgAAAAJXAAAAAAQABQAAAAMAAACUAAAAAAAAABkAAAABAAAAKAAAAAEAAAAAAAAAAQAAAGQAAAABAAAAEgAAAAEAAAAAAAAAAf/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIADAAQAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOQooorxT9MCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//2Q==',
    't.png': 'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAArGVYSWZNTQAqAAAACAADAQ8AAgAAAAkAAAAyARAAAgAAAAoAAAA8iCUABAAAAAEAAABGAAAAAFRlc3RNYWtlAABUZXN0TW9kZWwAAAQAAQACAAAAAk4AAAAAAgAFAAAAAwAAAHwAAwACAAAAAlcAAAAABAAFAAAAAwAAAJQAAAAAAAAAGQAAAAEAAAAoAAAAAQAAAAAAAAABAAAAZAAAAAEAAAASAAAAAQAAAAAAAAABdyMIqQAAAGdJREFUeJzVzkERACAMwLBSIfMvBVmI4LFrFOTcGcokTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuIkTuLcDvx6rxcBZPD3erwAAAAASUVORK5CYII=',
    't.webp': 'UklGRhQBAABXRUJQVlA4WAoAAAAIAAAAPwAALwAAVlA4IEIAAACQAwCdASpAADAAPm02mEkkIyKhIqgAgA2JZwB2AAAqszoTaYoAAP7wOEP/4ta3C0sP//tLP/qWf/Us/xiVFKscAABFWElGrAAAAE1NACoAAAAIAAMBDwACAAAACQAAADIBEAACAAAACgAAADyIJQAEAAAAAQAAAEYAAAAAVGVzdE1ha2UAAFRlc3RNb2RlbAAABAABAAIAAAACTgAAAAACAAUAAAADAAAAfAADAAIAAAACVwAAAAAEAAUAAAADAAAAlAAAAAAAAAAZAAAAAQAAACgAAAABAAAAAAAAAAEAAABkAAAAAQAAABIAAAABAAAAAAAAAAE=',
    't.heic': 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAb5tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAAB4gABAAAAAAAAAB0AAgAAAAAB/wABAAAAAAAAALYAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAABppcmVmAAAAAAAAAA5jZHNjAAIAAQABAAAA221kYXQAAAAZKAGvE4D1J4E//+ClR/+61nh+Dwt+efLU8AAAAAZFeGlmAABNTQAqAAAACAADAQ8AAgAAAAkAAAAyARAAAgAAAAoAAAA8iCUABAAAAAEAAABGAAAAAFRlc3RNYWtlAABUZXN0TW9kZWwAAAQAAQACAAAAAk4AAAAAAgAFAAAAAwAAAHwAAwACAAAAAlcAAAAABAAFAAAAAwAAAJQAAAAAAAAAGQAAAAEAAAAoAAAAAQAAAAAAAAABAAAAZAAAAAEAAAASAAAAAQAAAAAAAAAB',
    'multi.heic': 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAoptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAEZpbG9jAAAAAERAAAMAAQAAAAACrgABAAAAAAAAAB0AAgAAAAACywABAAAAAAAAAHAAAwAAAAADOwABAAAAAAAAADMAAABNaWluZgAAAAAAAwAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAABVpbmZlAgAAAAADAABodmMxAAAAAA5waXRtAAAAAAABAAABomlwcnAAAAF6aXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAAHVodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQApQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqrprm4CGgwIAAAAyAAAADAIRiAAEABkQBwXPBiQAAAChjbGFwAAAAIAAAAAEAAAAYAAAAAf///+AAAAAC////2AAAAAIAAAAgaXBtYQAAAAAAAAACAAEFgQIDBYQAAwWGAgMFhwAAABppcmVmAAAAAAAAAA5jZHNjAAIAAQABAAAAyG1kYXQAAAAZKAGvE4D1J4E//+4lRX/q66v+Tzd+efLU8AAAAAZFeGlmAABNTQAqAAAACAACAQ8AAgAAAAkAAAAmiCUABAAAAAEAAAAwAAAAAFRlc3RNYWtlAAAAAgABAAIAAAACTgAAAAACAAUAAAADAAAATgAAAAAAAAAZAAAAAQAAACgAAAABAAAAAAAAAAEAAAAvKAGvEyFkY0D4EPdn/tUl/6iuj/sjsenOyEdAwNIggJtASJNdUAsWEICHdqVW3Pg=',
    'xmp.heic': 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAghtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAEZpbG9jAAAAAERAAAMAAQAAAAACLAABAAAAAAAAAB0AAgAAAAACSQABAAAAAAAAAHAAAwAAAAACuQABAAAAAAAAAGwAAABiaWluZgAAAAAAAwAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAACppbmZlAgAAAQADAABtaW1lAGFwcGxpY2F0aW9uL3JkZit4bWwAAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAChpcmVmAAAAAAAAAA5jZHNjAAIAAQABAAAADmNkc2MAAwABAAEAAAEBbWRhdAAAABkoAa8TgPUngT//7iVFf+rrq/5PN3558tTwAAAABkV4aWYAAE1NACoAAAAIAAIBDwACAAAACQAAACaIJQAEAAAAAQAAADAAAAAAVGVzdE1ha2UAAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABOAAAAAAAAABkAAAABAAAAKAAAAAEAAAAAAAAAATw/eHBhY2tldCBiZWdpbj0iIiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+PHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyI+U0VDUkVULVhNUDwveDp4bXBtZXRhPg==',
    'sips.heic': 'AAAAJGZ0eXBoZWljAAAAAG1pZjFNaVBybWlhZk1pSEJoZWljAAABw21ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAADnBpdG0AAAAAAAEAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAABppcmVmAAAAAAAAAA5jZHNjAAIAAQABAAAA5mlwcnAAAADFaXBjbwAAABNjb2xybmNseAACAAIABoAAAAAMY2xsaQDLAEAAAAAUaXNwZQAAAAAAAABAAAAAMAAAAAlpcm90AAAAABBwaXhpAAAAAAMICAgAAABxaHZjQwEDcAAAALAAAAAAAB7wAPz9+PgAAAsDoAABABdAAQwB//8DcAAAAwCwAAADAAADAB5wJKEAAQAjQgEBA3AAAAMAsAAAAwAAAwAeoBQgQcGMTiHuRZVNwICBgCCiAAEACUQBwGFyyEBTJAAAABlpcG1hAAAAAAAAAAEAAQaBAgMFhoQAAAAsaWxvYwAAAABEAAACAAEAAAABAAACrQAAADAAAgAAAAEAAAH3AAAAtgAAAAFtZGF0AAAAAAAAAPYAAAAGRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAJAAAAMgEQAAIAAAAKAAAAPIglAAQAAAABAAAARgAAAABUZXN0TWFrZQAAVGVzdE1vZGVsAAAEAAEAAgAAAAJOAAAAAAIABQAAAAMAAAB8AAMAAgAAAAJXAAAAAAQABQAAAAMAAACUAAAAAAAAABkAAAABAAAAKAAAAAEAAAAAAAAAZAAAAGQAAAABAAAAEQAAAAEAABdwAAAAZAAAACwoAa+i+kaBfP/9iT//8cfsvuY6PsNrRPgMK+9GZ//fEU/p/9A+bgcJmptUfg==',
}


def _sample(name: str) -> bytes:
    return base64.b64decode(SAMPLES[name])


def test_jpeg_loses_exif_xmp_comment_keeps_scan():
    from image_meta import strip_metadata

    src = _jpeg_with_exif()
    assert b"TestMake" in src
    out, kind = strip_metadata(src)
    assert kind == "jpeg"
    assert b"TestMake" not in out and b"SECRET-XMP" not in out and b"comment123" not in out
    assert out.startswith(b"\xff\xd8") and out.endswith(b"\x12\x34\x56\xff\xd9")


def test_png_loses_exif_and_text():
    from image_meta import strip_metadata

    out, kind = strip_metadata(_png_with_exif())
    assert kind == "png"
    assert b"TestMake" not in out and b"hello" not in out
    assert b"IDAT" in out and out.endswith(b"IEND\xaeB`\x82")


def test_webp_loses_exif_and_xmp_and_clears_flags():
    from image_meta import strip_metadata

    out, kind = strip_metadata(_webp_with_exif())
    assert kind == "webp"
    assert b"TestMake" not in out and b"SECRET-XMP" not in out
    i = out.index(b"VP8X")
    assert out[i + 8] & 0x0C == 0
    assert struct.unpack("<I", out[4:8])[0] == len(out) - 8


@pytest.mark.parametrize("name", ["t.jpg", "t.png", "t.webp", "t.heic", "multi.heic", "xmp.heic", "sips.heic"])
def test_real_files_lose_metadata_and_keep_pixels(name):
    from image_meta import strip_metadata

    src = _sample(name)
    assert b"TestMake" in src
    out, kind = strip_metadata(src)
    assert b"TestMake" not in out and b"TestModel" not in out and b"SECRET-XMP" not in out
    before = _image_data(src, kind)
    after = _image_data(out, kind)
    assert before == after and before


def _image_data(data: bytes, kind: str) -> bytes:
    """Bytes that carry pixels (no decoding needed, so no image library in the test env)."""
    from image_meta import _boxes

    if kind == "jpeg":
        return data[data.index(b"\xff\xda"):]
    if kind == "png":
        out = b""
        i = 8
        while i + 8 <= len(data):
            ln = struct.unpack(">I", data[i:i + 4])[0]
            if data[i + 4:i + 8] == b"IDAT":
                out += data[i + 8:i + 8 + ln]
            i += 12 + ln
        return out
    if kind == "webp":
        out = b""
        i = 12
        while i + 8 <= len(data):
            ln = struct.unpack("<I", data[i + 4:i + 8])[0]
            if data[i:i + 4] in (b"VP8 ", b"VP8L"):
                out += data[i + 8:i + 8 + ln]
            i += 8 + ln + (ln & 1)
        return out
    # HEIF: the iloc extents of the non-metadata items.
    from image_meta import _iloc_items, _iinf_meta_ids

    top = list(_boxes(data, 0, len(data)))
    ms, msz, mh, _ = next(b for b in top if b[3] == b"meta")
    children = list(_boxes(data, ms + mh + 4, ms + msz))
    drop = _iinf_meta_ids(data, ms + mh + 4, ms + msz)
    iloc = next(c for c in children if c[3] == b"iloc")
    out = b""
    for it in _iloc_items(data, iloc[0], iloc[1]):
        if it["item_id"] in drop or it["method"] != 0:
            continue
        for off, ln in it["extents"]:
            out += data[off:off + ln]
    return out


def test_unknown_format_is_refused():
    from image_meta import UnsupportedImage, strip_metadata

    with pytest.raises(UnsupportedImage):
        strip_metadata(b"%PDF-1.4 not an image")


def test_route_helper_accepts_data_url_and_plain_base64():
    from routes.ai import strip_image_metadata_b64

    b64 = base64.b64encode(_jpeg_with_exif()).decode()
    for value in (b64, "data:image/jpeg;base64," + b64):
        out = strip_image_metadata_b64(value)
        assert out.startswith("data:image/jpeg;base64,")
        assert b"TestMake" not in base64.b64decode(out.split(",", 1)[1])


def test_parse_prescription_sends_stripped_image(auth_client, monkeypatch):
    import ai_service
    from tests.test_image_meta import _sample

    seen = {}

    def fake_parse(image_base64: str):
        seen["b64"] = image_base64
        return []

    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    monkeypatch.setattr(ai_service, "parse_prescription", fake_parse)
    g = auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "granted"})
    assert g.status_code == 200, g.text
    res = auth_client.post("/ai/parse-prescription", json={"image_base64": base64.b64encode(_sample("t.heic")).decode()})
    assert res.status_code == 200, res.text
    assert seen, "AI provider was not called"
    sent = base64.b64decode(seen["b64"].split(",", 1)[1])
    assert b"TestMake" not in sent
    assert seen["b64"].startswith("data:image/heic;base64,")


def test_parse_prescription_refuses_non_image(auth_client, monkeypatch):
    import ai_service

    called = {"n": 0}

    def fake_parse(image_base64: str):
        called["n"] += 1
        return []

    monkeypatch.setattr(ai_service, "is_ai_available", lambda: True)
    monkeypatch.setattr(ai_service, "parse_prescription", fake_parse)
    auth_client.post("/consents", json={"doc_type": "ai_processing", "action": "granted"})
    res = auth_client.post("/ai/parse-prescription", json={"image_base64": base64.b64encode(b"%PDF-1.4 " + b"x" * 64).decode()})
    assert res.status_code == 200
    assert res.json()["medications"] == []
    assert called["n"] == 0
