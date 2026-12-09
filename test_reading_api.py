import base64
import json
import os
import struct
import zlib
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app, get_user_id
from utils.reading_service import (
    ReadingStatePayload,
    TocPhotoInput,
    extract_toc_from_photos,
    load_reading_state,
    save_reading_state,
)


def _make_synthetic_toc_png_base64() -> str:
    """Gera um PNG valido com texto de sumario em pixels 5x7 usando apenas stdlib."""
    font = {
        "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
        "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
        "M": ["10001", "11011", "10101", "10001", "10001", "10001", "10001"],
        "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
        "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
        "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
        "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
        "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
        "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
        "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
        "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
        "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
        "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
        "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
        "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
        "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
        "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
        "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
        "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
        ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
        " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    }
    lines = [
        "SUMARIO",
        "CAP 1 INTRODUCAO .... 15",
        "CAP 2 METODOS ....... 42",
        "CAP 3 CONCLUSAO ..... 125",
    ]
    scale = 3
    w, h = 480, 180
    buf = bytearray([255] * (w * h))

    for row_idx, line in enumerate(lines):
        y0 = 20 + row_idx * 36
        x0 = 20
        for ch in line:
            glyph = font.get(ch, font[" "])
            for gy, g_row in enumerate(glyph):
                for gx, bit in enumerate(g_row):
                    if bit == "1":
                        for sy in range(scale):
                            for sx in range(scale):
                                px = x0 + gx * scale + sx
                                py = y0 + gy * scale + sy
                                if 0 <= px < w and 0 <= py < h:
                                    buf[py * w + px] = 15
            x0 += 6 * scale

    raw_rows = b"".join(b"\x00" + bytes(buf[y * w : (y + 1) * w]) for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack("!IIBBBBB", w, h, 8, 0, 0, 0, 0)
    png_bytes = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw_rows)) + chunk(b"IEND", b"")
    return base64.b64encode(png_bytes).decode("ascii")


class FakeQuery:
    def __init__(self, store: dict, table_name: str):
        self.store = store
        self.table_name = table_name
        self.op = None
        self.payload = None
        self.filters = {}
        self.in_filters = {}

    def select(self, *args, **kwargs):
        self.op = "select"
        return self

    def upsert(self, payload, on_conflict=None):
        self.op = "upsert"
        self.payload = payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, col, val):
        self.filters[col] = val
        return self

    def in_(self, col, vals):
        self.in_filters[col] = set(vals)
        return self

    def order(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def execute(self):
        rows = self.store.setdefault(self.table_name, [])
        if self.op == "select":
            matched = [r for r in rows if all(r.get(k) == v for k, v in self.filters.items())]
            return SimpleNamespace(data=matched)

        if self.op == "upsert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            for item in items:
                key_cols = ("id",) if self.table_name == "reading_books" else ("user_id",)
                idx = next(
                    (i for i, existing in enumerate(rows) if all(existing.get(k) == item.get(k) for k in key_cols)),
                    None,
                )
                if idx is not None:
                    rows[idx] = dict(item)
                else:
                    rows.append(dict(item))
            return SimpleNamespace(data=items)

        if self.op == "delete":
            kept = []
            for r in rows:
                eq_match = all(r.get(k) == v for k, v in self.filters.items())
                in_match = all(r.get(k) in vals for k, vals in self.in_filters.items())
                if eq_match and in_match:
                    continue
                kept.append(r)
            self.store[self.table_name] = kept
            return SimpleNamespace(data=[])

        return SimpleNamespace(data=[])


class FakeSupabase:
    def __init__(self):
        self.store = {"reading_books": [], "reading_preferences": []}

    def table(self, name: str):
        return FakeQuery(self.store, name)


def run_all_tests():
    client = TestClient(app)

    # 1. Auth guards (sem cookie)
    r_page = client.get("/reading", follow_redirects=False)
    assert r_page.status_code == 302 and r_page.headers["location"] == "/auth", f"Unexpected /reading status: {r_page.status_code}"
    assert client.get("/api/reading/state").status_code == 401
    assert client.put("/api/reading/state", json={"books": []}).status_code == 401
    assert client.post("/api/reading/extract-toc", json={"photos": [{"base64": "aaaaaaaaaa"}]}).status_code == 401
    print("[PASS] 1. Auth guards (302 on /reading, 401 on API endpoints)")

    # 2. Authenticated HTML & zero secret exposure
    app.dependency_overrides[get_user_id] = lambda: "user-test-123"
    try:
        with patch("utils.reading_router.load_reading_state", return_value={"dbReady": True, "activeBookId": None, "darkMode": False, "books": []}):
            r_auth = client.get("/reading")
            assert r_auth.status_code == 200
            html = r_auth.text
            assert "reading-notebook" in html
            assert "Cormorant Garamond" in html
            assert "--bg-paper: hsl(var(--background))" in html
            assert "--crimson: hsl(var(--primary))" in html
            assert "/static/js/reading_notebook.js" in html

        secret = os.environ.get("GEMINI_API_KEY", "")
        if secret:
            assert secret not in html, "GEMINI_API_KEY leaked in /reading HTML!"
            js_text = Path("static/js/reading_notebook.js").read_text(encoding="utf-8")
            assert secret not in js_text, "GEMINI_API_KEY leaked in reading_notebook.js!"
            tpl_text = Path("templates/pages/reading.html").read_text(encoding="utf-8")
            assert secret not in tpl_text, "GEMINI_API_KEY leaked in reading.html!"
        print("[PASS] 2. /reading HTML, editorial variables, fonts, and secret isolation")

        # 3. Payload validation on /api/reading/extract-toc
        assert client.post("/api/reading/extract-toc", json={"photos": []}).status_code == 422
        too_many = [{"base64": "abcdefghij", "mimeType": "image/jpeg"} for _ in range(7)]
        assert client.post("/api/reading/extract-toc", json={"photos": too_many}).status_code == 422
        print("[PASS] 3. Request validation on /api/reading/extract-toc")

        # 4. Persistence roundtrip (save_reading_state & load_reading_state + UUID schema parity)
        fake_sb = FakeSupabase()
        payload = ReadingStatePayload.model_validate({
            "activeBookId": "b-1",
            "darkMode": True,
            "inputMode": "delta",
            "activeTab": "toc",
            "books": [
                {
                    "id": "b-1",
                    "title": "Dom Casmurro",
                    "author": "Machado de Assis",
                    "edition": "Principis",
                    "quote": "",
                    "firstPage": 10,
                    "lastPage": 208,
                    "startDate": "2026-12-01",
                    "targetDate": "2026-12-31",
                    "sections": [{"id": "s-1", "label": "Cap. 1", "shortLabel": "1", "title": "Do título", "startPage": 10, "subchaptersCount": 0, "included": True}],
                    "sessions": [{"id": "ses-1", "date": "2026-12-08", "startPage": 10, "endPage": 34, "pagesRead": 25, "note": "Excelente início", "createdAt": 1700000000000}],
                }
            ],
        })
        saved = save_reading_state(fake_sb, "user-test-123", payload)
        assert saved["saved"] is True and saved["bookCount"] == 1
        mapped_id = saved["activeBookId"]
        assert mapped_id and len(mapped_id) == 36
        loaded = load_reading_state(fake_sb, "user-test-123")
        assert loaded["dbReady"] is True
        assert loaded["inputMode"] == "delta"
        assert loaded["activeTab"] == "toc"
        assert loaded["activeBookId"] == mapped_id
        assert len(loaded["books"]) == 1
        assert loaded["books"][0]["title"] == "Dom Casmurro"
        assert loaded["books"][0]["sessions"][0]["note"] == "Excelente início"

        # Delete book via empty sync
        save_reading_state(fake_sb, "user-test-123", ReadingStatePayload(activeBookId=None, darkMode=False, books=[]))
        loaded_after_del = load_reading_state(fake_sb, "user-test-123")
        assert loaded_after_del["books"] == [] and loaded_after_del["activeBookId"] is None

        # Graceful fallback when Supabase migration hasn't been applied yet (PGRST205)
        class MissingTableSupabase:
            def table(self, name: str):
                raise Exception("{'message': \"Could not find the table 'public.reading_books'\", 'code': 'PGRST205'}")

        missing_sb = MissingTableSupabase()
        missing_load = load_reading_state(missing_sb, "user-test-123")
        assert missing_load == {"dbReady": False, "activeBookId": None, "darkMode": False, "inputMode": "page", "activeTab": "pace", "books": []}
        missing_save = save_reading_state(missing_sb, "user-test-123", payload)
        assert missing_save["saved"] is False and missing_save["dbReady"] is False
        print("[PASS] 4. Database persistence roundtrip, deletion sync & missing-table fallback")
    finally:
        app.dependency_overrides.clear()

    # 5. Real Gemini API Vision OCR test with synthetic TOC PNG
    import asyncio
    b64_png = _make_synthetic_toc_png_base64()
    toc_result = asyncio.run(extract_toc_from_photos([TocPhotoInput(base64=b64_png, mimeType="image/png")]))
    print("Gemini TOC OCR raw result:", json.dumps(toc_result, ensure_ascii=False))
    pages = [s["startPage"] for s in toc_result["sections"]]
    assert 15 in pages and 42 in pages and 125 in pages, f"Expected [15, 42, 125] in {pages}"
    print("[PASS] 5. Real Gemini Vision TOC extraction with synthetic image")


if __name__ == "__main__":
    run_all_tests()
