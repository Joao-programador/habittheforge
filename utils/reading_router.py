import asyncio
import os
from typing import Awaitable, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates

from utils.ascend_service import get_db_client
from utils.reading_service import (
    ReadingStatePayload,
    TocExtractRequest,
    extract_toc_from_photos,
    load_reading_state,
    save_reading_state,
)


def create_reading_router(
    templates: Jinja2Templates,
    get_user_id: Callable[[Request], Awaitable[Optional[str]]],
    build_shell_context: Optional[Callable[..., Awaitable[dict]]] = None,
) -> APIRouter:
    router = APIRouter()

    @router.get("/reading", response_class=HTMLResponse)
    async def reading_page(request: Request, user_id: Optional[str] = Depends(get_user_id)):
        if not user_id:
            return RedirectResponse(url="/auth", status_code=302)

        async def _load_state():
            try:
                db = get_db_client(getattr(request.state, "access_token", None))
                return await asyncio.to_thread(load_reading_state, db, user_id)
            except Exception:
                return {
                    "dbReady": False,
                    "activeBookId": None,
                    "darkMode": False,
                    "inputMode": "page",
                    "activeTab": "pace",
                    "books": [],
                }

        context = {
            "title": "Caderno de Leitura - Habit Forge",
        }
        if build_shell_context:
            initial_state, shell = await asyncio.gather(
                _load_state(),
                build_shell_context(request, user_id),
            )
            context["initial_state_json"] = initial_state
            context.update(shell)
        else:
            context["initial_state_json"] = await _load_state()

        return templates.TemplateResponse(
            request=request,
            name="pages/reading.html",
            context=context,
        )

    @router.get("/api/reading/state")
    async def get_reading_state(request: Request, user_id: Optional[str] = Depends(get_user_id)):
        if not user_id:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(getattr(request.state, "access_token", None))
        return await asyncio.to_thread(load_reading_state, db, user_id)

    @router.put("/api/reading/state")
    async def put_reading_state(
        request: Request,
        payload: ReadingStatePayload,
        user_id: Optional[str] = Depends(get_user_id),
    ):
        if not user_id:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(getattr(request.state, "access_token", None))
        return await asyncio.to_thread(save_reading_state, db, user_id, payload)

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
