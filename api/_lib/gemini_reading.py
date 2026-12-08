import json
import os
import time
import urllib.error
import urllib.request
from typing import Any

GEMINI_MODEL = "gemini-3-flash-preview"
ALLOWED_MIME_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
MAX_PHOTOS = 6
MAX_BASE64_CHARS = 8_000_000

TOC_PROMPT = "\n".join([
    "Analise cuidadosamente a(s) foto(s) do sumário / índice de um livro.",
    "Extraia TODAS as entradas de capítulos, partes ou seções na ordem em que aparecem, com o número exato da página inicial de cada uma.",
    "Regras importantes:",
    '- Em "label", coloque o marcador curto da divisão (ex: "Parte I", "Cap. 1", "1", "Prólogo", "Prefácio", "Posfácio"). Se não houver número explícito, use um marcador curto apropriado.',
    '- Em "title", coloque o título exato do capítulo ou parte (sem repetir o número se já estiver em label, ou vazio se o livro só tiver números como "Capítulo I").',
    '- Em "startPage", informe o número inteiro da página inicial impresso no sumário. Ignore entradas que não tenham número de página arábico claro.',
    '- Em "subchaptersCount", se o sumário agrupar por Partes e indicar quantos capítulos há dentro de cada parte, informe o número; caso contrário, informe 0.',
    '- Em "isMainContent", marque true para o miolo principal da obra (capítulos, partes, prólogo, epílogo) e false para elementos pré/pós-textuais acessórios (ex: agradecimentos, índice remissivo, bibliografia, sobre o autor, créditos, apresentações editoriais).',
    '- Se o título do livro, autor ou editora estiverem visíveis ou claramente identificáveis na imagem, preencha "bookTitle", "author" e "editionNotes"; caso contrário, deixe string vazia.',
    '- Em "suggestedLastPage", se houver alguma pista (como um pós-textual após o último capítulo indicando onde o texto termina), informe o número inteiro da última página do texto principal; caso contrário, informe 0.',
])

TOC_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "bookTitle": {"type": "STRING"},
        "author": {"type": "STRING"},
        "editionNotes": {"type": "STRING"},
        "suggestedLastPage": {"type": "INTEGER"},
        "sections": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "label": {"type": "STRING"},
                    "title": {"type": "STRING"},
                    "startPage": {"type": "INTEGER"},
                    "subchaptersCount": {"type": "INTEGER"},
                    "isMainContent": {"type": "BOOLEAN"},
                },
                "required": ["label", "title", "startPage", "isMainContent"],
            },
        },
    },
    "required": ["sections"],
}


class ReadingApiError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _extract_bearer(auth_header: str) -> str:
    if not auth_header:
        return ""
    parts = auth_header.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return ""


def verify_supabase_token(auth_header: str, fallback_token: str = "") -> str:
    token = _extract_bearer(auth_header) or fallback_token.strip()
    if not token:
        raise ReadingApiError("Sessão expirada ou não autenticada.", 401)

    supabase_url = (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("VITE_SUPABASE_URL")
        or "https://jmutelijbrocmprsucjk.supabase.co"
    ).rstrip("/")
    supabase_key = (
        os.environ.get("SUPABASE_ANON_KEY")
        or os.environ.get("VITE_SUPABASE_PUBLISHABLE_KEY")
        or os.environ.get("VITE_SUPABASE_ANON_KEY")
        or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or ""
    ).strip()

    headers = {"Authorization": f"Bearer {token}"}
    if supabase_key:
        headers["apikey"] = supabase_key

    req = urllib.request.Request(
        f"{supabase_url}/auth/v1/user",
        headers=headers,
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            user_id = str(body.get("id") or "")
            if not user_id:
                raise ReadingApiError("Usuário não identificado na sessão.", 401)
            return user_id
    except ReadingApiError:
        raise
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise ReadingApiError("Sessão inválida ou expirada. Faça login novamente.", 401) from exc
        raise ReadingApiError("Falha ao validar sessão de usuário.", 502) from exc
    except Exception as exc:
        raise ReadingApiError("Não foi possível validar sua autenticação agora.", 502) from exc


def extract_toc_from_photos(
    photos: Any,
    api_key: str | None = None,
) -> dict[str, Any]:
    key = (api_key if api_key is not None else os.environ.get("GEMINI_API_KEY", "")).strip()
    if not key:
        raise ReadingApiError(
            "Variável GEMINI_API_KEY não configurada no servidor.",
            500,
        )

    if not isinstance(photos, list) or len(photos) == 0:
        raise ReadingApiError("Envie ao menos 1 foto do sumário para análise.", 400)
    if len(photos) > MAX_PHOTOS:
        raise ReadingApiError(f"Limite máximo de {MAX_PHOTOS} fotos por análise.", 400)

    parts: list[dict[str, Any]] = [{"text": TOC_PROMPT}]
    for idx, photo in enumerate(photos, start=1):
        if not isinstance(photo, dict):
            raise ReadingApiError(f"Formato inválido na imagem {idx}.", 400)
        mime_raw = str(photo.get("mimeType") or photo.get("mime_type") or "image/jpeg").lower().strip()
        if mime_raw == "image/jpg":
            mime_raw = "image/jpeg"
        if mime_raw not in ALLOWED_MIME_TYPES:
            raise ReadingApiError(f"Tipo de imagem não suportado na foto {idx}.", 400)
        b64 = str(photo.get("base64") or "").strip()
        if not b64:
            raise ReadingApiError(f"Conteúdo da foto {idx} está vazio.", 400)
        if len(b64) > MAX_BASE64_CHARS:
            raise ReadingApiError(f"A foto {idx} excede o tamanho permitido.", 413)
        parts.append({
            "inlineData": {
                "mimeType": mime_raw,
                "data": b64,
            }
        })

    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "thinkingConfig": {"thinkingLevel": "minimal"},
            "responseMimeType": "application/json",
            "responseSchema": TOC_RESPONSE_SCHEMA,
        },
    }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    raw_body = json.dumps(payload).encode("utf-8")

    delay = 0.8
    max_retries = 2
    response_json: dict[str, Any] | None = None

    for attempt in range(max_retries + 1):
        req = urllib.request.Request(
            url,
            data=raw_body,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": key,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                response_json = json.loads(resp.read().decode("utf-8"))
                break
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="ignore")
            except Exception:
                pass
            if exc.code in (429, 500, 502, 503, 504) and attempt < max_retries:
                time.sleep(delay)
                delay *= 2
                continue
            detail = ""
            if err_body:
                try:
                    parsed_err = json.loads(err_body)
                    detail = parsed_err.get("error", {}).get("message", "")
                except Exception:
                    detail = err_body[:140]
            msg = f"Erro no serviço de visão (HTTP {exc.code})"
            if detail:
                msg = f"{msg}: {detail[:180]}"
            status_out = 502 if exc.code >= 500 else (429 if exc.code == 429 else 400)
            raise ReadingApiError(msg, status_out) from exc
        except Exception as exc:
            if attempt < max_retries:
                time.sleep(delay)
                delay *= 2
                continue
            raise ReadingApiError(
                "Tempo limite excedido ao contatar o serviço de visão.",
                504,
            ) from exc

    if not response_json:
        raise ReadingApiError("Resposta vazia do serviço de visão.", 502)

    candidate_parts = (
        response_json.get("candidates", [{}])[0]
        .get("content", {})
        .get("parts", [])
    )
    raw_text = next(
        (
            str(part.get("text", ""))
            for part in candidate_parts
            if isinstance(part, dict) and not part.get("thought") and part.get("text")
        ),
        "",
    )
    if not raw_text and candidate_parts and isinstance(candidate_parts[0], dict):
        raw_text = str(candidate_parts[0].get("text", ""))
    if not raw_text:
        raise ReadingApiError(
            "A IA não retornou dados legíveis desta imagem. Tente uma foto mais nítida e bem iluminada.",
            422,
        )

    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()

    try:
        parsed = json.loads(cleaned)
    except Exception as exc:
        raise ReadingApiError("A IA retornou um formato inesperado para o sumário.", 502) from exc

    sections = parsed.get("sections") if isinstance(parsed, dict) else None
    if not isinstance(sections, list) or len(sections) == 0:
        raise ReadingApiError(
            "Não foi possível identificar capítulos com números de página nessa foto.",
            422,
        )

    return parsed
