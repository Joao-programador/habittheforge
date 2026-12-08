import os
from typing import Awaitable, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from supabase import Client

from utils.reading_service import (
    ReadingStatePayload,
    TocExtractRequest,
    extract_toc_from_photos,
    load_reading_state,
    save_reading_state,
)


def create_reading_router(
    supabase: Client,
    templates: Jinja2Templates,
    get_user_id: Callable[[Request], Awaitable[Optional[str]]],
) -> APIRouter:
    router = APIRouter()

    @router.get("/reading", response_class=HTMLResponse)
    async def reading_page(request: Request, user_id: Optional[str] = Depends(get_user_id)):
        if not user_id:
            return RedirectResponse(url="/auth", status_code=302)

        try:
            initial_state = load_reading_state(supabase, user_id)
        except Exception:
            initial_state = {
                "dbReady": False,
                "activeBookId": None,
                "darkMode": False,
                "books": [],
            }

        return templates.TemplateResponse(
            request=request,
            name="pages/reading.html",
            context={
                "title": "Caderno de Leitura - Habit Forge",
                "initial_state_json": initial_state,
            },
        )

    @router.get("/api/reading/state")
    async def get_reading_state(user_id: Optional[str] = Depends(get_user_id)):
        if not user_id:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        return load_reading_state(supabase, user_id)

    @router.put("/api/reading/state")
    async def put_reading_state(
        payload: ReadingStatePayload,
        user_id: Optional[str] = Depends(get_user_id),
    ):
        if not user_id:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        return save_reading_state(supabase, user_id, payload)

    @router.post("/api/reading/extract-toc")
    async def extract_toc_endpoint(
        payload: TocExtractRequest,
        user_id: Optional[str] = Depends(get_user_id),
    ):
        if not user_id:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        if not (os.environ.get("GEMINI_API_KEY") or "").strip():
            raise HTTPException(
                status_code=503,
                detail="GEMINI_API_KEY não configurada no servidor.",
            )
        try:
            return await extract_toc_from_photos(payload.photos)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Erro ao analisar foto(s) do sumário: {exc}",
            ) from exc

    return router
