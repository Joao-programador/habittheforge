import json
import os
import sys
from http.server import BaseHTTPRequestHandler

_CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
_PROJECT_ROOT = os.path.abspath(os.path.join(_CURRENT_DIR, "..", ".."))
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)

from api._lib.gemini_reading import (
    ReadingApiError,
    extract_toc_from_photos,
    verify_supabase_token,
)

MAX_REQUEST_BYTES = 25 * 1024 * 1024


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status_code: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self) -> None:
        try:
            length_raw = self.headers.get("Content-Length") or "0"
            content_length = int(length_raw)
            if content_length <= 0:
                self._send_json(400, {"error": "Corpo da requisição vazio."})
                return
            if content_length > MAX_REQUEST_BYTES:
                self._send_json(413, {"error": "Payload excede o limite permitido."})
                return

            auth_header = self.headers.get("Authorization", "")
            verify_supabase_token(auth_header)

            raw_body = self.rfile.read(content_length)
            body = json.loads(raw_body.decode("utf-8"))
            photos = body.get("photos") if isinstance(body, dict) else None
            result = extract_toc_from_photos(photos)
            self._send_json(200, result)
        except ReadingApiError as exc:
            self._send_json(exc.status_code, {"error": exc.message})
        except json.JSONDecodeError:
            self._send_json(400, {"error": "JSON inválido na requisição."})
        except Exception:
            self._send_json(500, {"error": "Erro interno ao analisar o sumário."})
