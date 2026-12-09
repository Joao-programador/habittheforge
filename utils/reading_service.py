import asyncio
import json
import os
import re
import uuid
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator
from supabase import Client

from utils.ascend_service import _QUERY_POOL, get_cached_user_data, invalidate_user_cache


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------

class TocPhotoInput(BaseModel):
    base64: str = Field(..., min_length=8)
    mimeType: str = Field(default="image/jpeg")

    @field_validator("base64")
    @classmethod
    def clean_base64(cls, value: str) -> str:
        cleaned = value.strip()
        if "," in cleaned and cleaned.lower().startswith("data:"):
            cleaned = cleaned.split(",", 1)[1]
        return cleaned

    @field_validator("mimeType")
    @classmethod
    def validate_mime(cls, value: str) -> str:
        allowed = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
        normalized = value.strip().lower()
        if normalized == "image/jpg":
            return "image/jpeg"
        if normalized not in allowed:
            return "image/jpeg"
        return normalized


class TocExtractRequest(BaseModel):
    photos: List[TocPhotoInput] = Field(..., min_length=1, max_length=6)


class TocSectionExtracted(BaseModel):
    label: str = ""
    title: str = ""
    startPage: int = 0
    subchaptersCount: int = 0
    isMainContent: bool = True


class TocExtractionResponse(BaseModel):
    bookTitle: str = ""
    author: str = ""
    editionNotes: str = ""
    suggestedLastPage: int = 0
    sections: List[TocSectionExtracted] = Field(default_factory=list)


class BookSectionPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    label: str = ""
    shortLabel: str = ""
    title: str = ""
    startPage: int = Field(ge=1)
    endPage: Optional[int] = None
    subchaptersCount: int = Field(default=0, ge=0)
    included: bool = True


class BookSessionPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    date: str
    startPage: int = Field(ge=1)
    endPage: int = Field(ge=1)
    pagesRead: int = Field(ge=1)
    note: str = ""
    createdAt: Optional[int] = None


class BookPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(..., min_length=1, max_length=120)
    title: str = Field(..., min_length=1, max_length=300)
    author: str = ""
    edition: str = ""
    quote: str = ""
    firstPage: int = Field(default=1, ge=1, le=20000)
    lastPage: int = Field(default=200, ge=2, le=25000)
    startDate: str
    targetDate: str
    sections: List[BookSectionPayload] = Field(default_factory=list)
    sessions: List[BookSessionPayload] = Field(default_factory=list)


_VALID_INPUT_MODES = {"page", "delta"}
_VALID_TABS = {"pace", "toc", "log", "calendar"}


def _ensure_uuid(raw_id: Optional[str]) -> Optional[str]:
    if not raw_id:
        return None
    cleaned = str(raw_id).strip()
    if not cleaned:
        return None
    try:
        return str(uuid.UUID(cleaned))
    except ValueError:
        return str(uuid.uuid5(uuid.NAMESPACE_URL, f"habit-forge-book:{cleaned}"))


class ReadingStatePayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    activeBookId: Optional[str] = None
    darkMode: bool = False
    inputMode: str = "page"
    activeTab: str = "pace"
    books: List[BookPayload] = Field(default_factory=list)

    @field_validator("inputMode")
    @classmethod
    def validate_input_mode(cls, value: str) -> str:
        return value if value in _VALID_INPUT_MODES else "page"

    @field_validator("activeTab")
    @classmethod
    def validate_active_tab(cls, value: str) -> str:
        return value if value in _VALID_TABS else "pace"


# ---------------------------------------------------------------------------
# Gemini Vision TOC Extraction (Backend-only)
# ---------------------------------------------------------------------------

TOC_EXTRACTION_PROMPT = "\n".join([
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

TOC_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "bookTitle": {"type": "string"},
        "author": {"type": "string"},
        "editionNotes": {"type": "string"},
        "suggestedLastPage": {"type": "integer"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "label": {"type": "string"},
                    "title": {"type": "string"},
                    "startPage": {"type": "integer"},
                    "subchaptersCount": {"type": "integer"},
                    "isMainContent": {"type": "boolean"},
                },
                "required": ["label", "title", "startPage", "isMainContent"],
            },
        },
    },
    "required": ["sections"],
}


def _get_toc_models() -> list[str]:
    preferred = (os.environ.get("GEMINI_TOC_MODEL") or "").strip()
    candidates = [
        preferred,
        "gemini-3.5-flash-lite",
        "gemini-4-hydrogen",
        "gemini-4-carbon",
    ]
    seen: list[str] = []
    for item in candidates:
        if item and item not in seen:
            seen.append(item)
    return seen


def _is_transient_gemini_error(exc: Exception) -> bool:
    text = str(exc).lower()
    return any(
        code in text
        for code in ("404", "429", "500", "502", "503", "504", "unavailable", "not_found", "rate", "timeout")
    )


def _strip_markdown_fences(raw: str) -> str:
    cleaned = raw.strip()
    match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, re.DOTALL | re.IGNORECASE)
    return match.group(1).strip() if match else cleaned


def _extract_toc_sync(photos: List[TocPhotoInput]) -> dict[str, Any]:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY não configurada no servidor.")

    from google import genai

    client = genai.Client(
        api_key=api_key,
        http_options={
            "retry_options": {
                "attempts": 1,
            }
        },
    )
    input_parts: list[dict[str, Any]] = [{"type": "text", "text": TOC_EXTRACTION_PROMPT}]
    for photo in photos:
        input_parts.append({
            "type": "image",
            "data": photo.base64,
            "mime_type": photo.mimeType,
        })

    models = _get_toc_models()
    last_error: Optional[Exception] = None

    for model_name in models:
        try:
            interaction = client.interactions.create(
                model=model_name,
                input=input_parts,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": TOC_JSON_SCHEMA,
                },
                generation_config={"thinking_level": "low"},
                store=False,
                timeout=25.0,
            )
            raw_text = getattr(interaction, "output_text", None) or ""
            if not raw_text.strip():
                raise ValueError(
                    "A IA não retornou dados legíveis desta imagem. Tente uma foto mais nítida e bem iluminada."
                )

            cleaned_json = _strip_markdown_fences(raw_text)
            parsed_dict = json.loads(cleaned_json)
            validated = TocExtractionResponse.model_validate(parsed_dict)

            valid_sections = [s for s in validated.sections if s.startPage > 0]
            if not valid_sections:
                raise ValueError(
                    "Não foi possível identificar capítulos com números de página nessa foto."
                )

            result = validated.model_dump()
            result["sections"] = [s.model_dump() for s in valid_sections]
            result["modelUsed"] = model_name
            return result

        except ValueError:
            raise
        except Exception as exc:
            last_error = exc
            if _is_transient_gemini_error(exc):
                continue
            raise

    if last_error:
        raise RuntimeError(f"Serviço de visão temporariamente indisponível: {last_error}") from last_error
    raise RuntimeError("Falha ao processar o sumário com Gemini.")


async def extract_toc_from_photos(photos: List[TocPhotoInput]) -> dict[str, Any]:
    return await asyncio.to_thread(_extract_toc_sync, photos)


# ---------------------------------------------------------------------------
# Supabase Persistence
# ---------------------------------------------------------------------------

def _is_missing_table_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return (
        "pgrst205" in msg
        or "42p01" in msg
        or "does not exist" in msg
        or "could not find the table" in msg
    )


def _row_to_book_dict(row: dict[str, Any]) -> dict[str, Any]:
    sections = row.get("sections") or []
    sessions = row.get("sessions") or []
    if isinstance(sections, str):
        sections = json.loads(sections)
    if isinstance(sessions, str):
        sessions = json.loads(sessions)

    return {
        "id": row["id"],
        "title": row.get("title") or "Livro sem título",
        "author": row.get("author") or "",
        "edition": row.get("edition") or "",
        "quote": row.get("quote") or "",
        "firstPage": int(row.get("first_page") or 1),
        "lastPage": int(row.get("last_page") or 200),
        "startDate": str(row.get("start_date") or ""),
        "targetDate": str(row.get("target_date") or ""),
        "sections": sections,
        "sessions": sessions,
    }


def _load_reading_state_uncached(supabase: Client, user_id: str) -> dict[str, Any]:
    def _load_books():
        return (
            supabase.table("reading_books")
            .select("*")
            .eq("user_id", user_id)
            .order("updated_at", desc=True)
            .execute()
        )

    def _load_prefs():
        return (
            supabase.table("reading_preferences")
            .select("*")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )

    try:
        f_books = _QUERY_POOL.submit(_load_books)
        f_prefs = _QUERY_POOL.submit(_load_prefs)
        books_res = f_books.result()
        prefs_res = f_prefs.result()
    except Exception as exc:
        if _is_missing_table_error(exc):
            return {
                "dbReady": False,
                "activeBookId": None,
                "darkMode": False,
                "inputMode": "page",
                "activeTab": "pace",
                "books": [],
            }
        raise

    books = [_row_to_book_dict(row) for row in (books_res.data or [])]
    prefs = prefs_res.data[0] if prefs_res.data else {}

    active_book_id = prefs.get("active_book_id")
    if books and active_book_id not in {b["id"] for b in books}:
        active_book_id = books[0]["id"]
    elif not books:
        active_book_id = None

    input_mode = prefs.get("input_mode")
    if input_mode not in _VALID_INPUT_MODES:
        input_mode = "page"
    active_tab = prefs.get("active_tab")
    if active_tab not in _VALID_TABS:
        active_tab = "pace"

    return {
        "dbReady": True,
        "activeBookId": active_book_id,
        "darkMode": bool(prefs.get("paper_dark_mode", False)),
        "inputMode": input_mode,
        "activeTab": active_tab,
        "books": books,
    }


def load_reading_state(supabase: Client, user_id: str) -> dict[str, Any]:
    return get_cached_user_data(
        supabase,
        user_id,
        "reading_state",
        lambda: _load_reading_state_uncached(supabase, user_id),
    )


def save_reading_state(supabase: Client, user_id: str, payload: ReadingStatePayload) -> dict[str, Any]:
    try:
        existing_res = (
            supabase.table("reading_books")
            .select("id")
            .eq("user_id", user_id)
            .execute()
        )
    except Exception as exc:
        if _is_missing_table_error(exc):
            return {
                "saved": False,
                "dbReady": False,
                "error": "Tabelas reading_books / reading_preferences ainda não foram criadas no Supabase.",
            }
        raise

    id_map: dict[str, str] = {}
    for book in payload.books:
        coerced = _ensure_uuid(book.id)
        if coerced:
            id_map[book.id] = coerced

    existing_ids = {str(row["id"]) for row in (existing_res.data or [])}
    incoming_ids = set(id_map.values())
    removed_ids = list(existing_ids - incoming_ids)

    if removed_ids:
        supabase.table("reading_books").delete().eq("user_id", user_id).in_("id", removed_ids).execute()

    if payload.books:
        rows = []
        for book in payload.books:
            coerced_id = id_map.get(book.id) or _ensure_uuid(book.id)
            rows.append({
                "user_id": user_id,
                "id": coerced_id,
                "title": book.title.strip() or "Livro sem título",
                "author": book.author.strip(),
                "edition": book.edition.strip(),
                "quote": book.quote.strip(),
                "first_page": book.firstPage,
                "last_page": max(book.firstPage + 1, book.lastPage),
                "start_date": book.startDate,
                "target_date": book.targetDate,
                "sections": [s.model_dump() for s in book.sections],
                "sessions": [s.model_dump() for s in book.sessions],
            })
        supabase.table("reading_books").upsert(rows, on_conflict="id").execute()

    raw_active = payload.activeBookId
    active_id = id_map.get(raw_active) if raw_active else None
    if active_id is None and raw_active:
        candidate = _ensure_uuid(raw_active)
        if candidate in incoming_ids:
            active_id = candidate
    if payload.books and active_id not in incoming_ids:
        active_id = id_map.get(payload.books[0].id)
    elif not payload.books:
        active_id = None

    supabase.table("reading_preferences").upsert(
        {
            "user_id": user_id,
            "active_book_id": active_id,
            "input_mode": payload.inputMode,
            "active_tab": payload.activeTab,
        },
        on_conflict="user_id",
    ).execute()

    invalidate_user_cache(user_id, {"reading_state"})

    return {
        "saved": True,
        "dbReady": True,
        "bookCount": len(payload.books),
        "activeBookId": active_id,
        "idMap": id_map,
    }
