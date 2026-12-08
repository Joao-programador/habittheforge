import asyncio
import base64
from collections import OrderedDict
from contextlib import asynccontextmanager
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import threading
import time
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Form, HTTPException, Request, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

from utils.anti_habits_router import create_anti_habits_router
from utils.ascend_service import (
    BADGE_LIST,
    cached_get_anti_habits_snapshot,
    cached_get_user_badges,
    cached_get_user_completions,
    cached_get_user_habits,
    cached_get_user_planner_events,
    cached_get_user_todos,
    compute_wojak_summary,
    create_auth_client,
    evaluate_and_unlock_habit_badges,
    get_db_client,
    get_user_completions,
    get_user_habits,
    invalidate_user_cache,
)
from utils.reading_router import create_reading_router

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

_STATIC_V = (os.environ.get("VERCEL_GIT_COMMIT_SHA") or "")[:8] or str(int(time.time()))

_AUTH_CACHE_LOCK = threading.Lock()
_AUTH_TOKEN_CACHE: "OrderedDict[str, tuple[float, str, str]]" = OrderedDict()
_MAX_AUTH_CACHE = 512
_AUTH_CACHE_TTL_SECONDS = 180.0


def _extract_jwt_exp(token: str) -> Optional[float]:
    try:
        parts = token.split(".")
        if len(parts) < 2:
            return None
        payload_b64 = parts[1] + ("=" * ((4 - len(parts[1]) % 4) % 4))
        payload = json.loads(base64.urlsafe_b64decode(payload_b64.encode("ascii")).decode("utf-8"))
        exp = payload.get("exp")
        return float(exp) if exp is not None else None
    except Exception:
        return None


def _token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _lookup_cached_auth(token: str) -> Optional[tuple[str, str]]:
    if not token:
        return None
    digest = _token_digest(token)
    now = time.time()
    with _AUTH_CACHE_LOCK:
        entry = _AUTH_TOKEN_CACHE.get(digest)
        if entry is None:
            return None
        expires_at, user_id, email = entry
        if expires_at > now:
            _AUTH_TOKEN_CACHE.move_to_end(digest)
            return user_id, email
        _AUTH_TOKEN_CACHE.pop(digest, None)
    return None


def _cache_auth_token(token: str, user_id: str, email: str = "") -> None:
    if not token or not user_id:
        return
    now = time.time()
    exp = _extract_jwt_exp(token)
    if exp is not None:
        expires_at = min(now + _AUTH_CACHE_TTL_SECONDS, exp - 10.0)
        if expires_at <= now:
            return
    else:
        expires_at = now + 120.0
    digest = _token_digest(token)
    with _AUTH_CACHE_LOCK:
        _AUTH_TOKEN_CACHE[digest] = (expires_at, user_id, email or "")
        _AUTH_TOKEN_CACHE.move_to_end(digest)
        while len(_AUTH_TOKEN_CACHE) > _MAX_AUTH_CACHE:
            _AUTH_TOKEN_CACHE.popitem(last=False)


def _evict_auth_token(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    digest = _token_digest(token)
    with _AUTH_CACHE_LOCK:
        entry = _AUTH_TOKEN_CACHE.pop(digest, None)
        return entry[1] if entry else None


try:
    supabase = create_auth_client()
except Exception:
    supabase = None


@dataclass
class AuthContext:
    user_id: str
    email: str = ""
    access_token: Optional[str] = None


def _is_https_request(request: Request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or "").lower()
    return request.url.scheme == "https" or proto == "https"


def _set_auth_cookies(
    response: Response,
    request: Request,
    access_token: str,
    refresh_token: Optional[str] = None,
) -> None:
    secure_cookie = _is_https_request(request)
    max_age = 60 * 60 * 24 * 30
    response.set_cookie(
        key="sb-access-token",
        value=access_token,
        httponly=True,
        secure=secure_cookie,
        samesite="lax",
        max_age=max_age,
        path="/",
    )
    if refresh_token:
        response.set_cookie(
            key="sb-refresh-token",
            value=refresh_token,
            httponly=True,
            secure=secure_cookie,
            samesite="lax",
            max_age=max_age,
            path="/",
        )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie("sb-access-token", path="/")
    response.delete_cookie("sb-refresh-token", path="/")


async def get_user_id(request: Request) -> Optional[str]:
    cached = getattr(request.state, "user_id", None)
    if cached:
        return cached

    if supabase is None:
        return None

    token = request.cookies.get("sb-access-token")
    refresh_token = request.cookies.get("sb-refresh-token")

    if token:
        hit = _lookup_cached_auth(token)
        if hit is not None:
            uid, email = hit
            request.state.user_id = uid
            request.state.user_email = email
            request.state.access_token = token
            return uid

        try:
            user_res = await asyncio.to_thread(supabase.auth.get_user, token)
            if user_res and user_res.user:
                uid = user_res.user.id
                email = user_res.user.email or ""
                request.state.user_id = uid
                request.state.user_email = email
                request.state.access_token = token
                _cache_auth_token(token, uid, email)
                return uid
        except Exception:
            pass

    if refresh_token:
        try:
            auth_client = create_auth_client()
            refreshed = await asyncio.to_thread(auth_client.auth.refresh_session, refresh_token)
            if refreshed and refreshed.user and refreshed.session:
                uid = refreshed.user.id
                email = refreshed.user.email or ""
                request.state.user_id = uid
                request.state.user_email = email
                request.state.access_token = refreshed.session.access_token
                request.state.refreshed_session = refreshed.session
                _cache_auth_token(refreshed.session.access_token, uid, email)
                return uid
        except Exception:
            pass

    return None


async def get_auth_context(
    request: Request,
    user_id: Optional[str] = Depends(get_user_id),
) -> Optional[AuthContext]:
    if not user_id:
        return None
    return AuthContext(
        user_id=user_id,
        email=getattr(request.state, "user_email", "") or "",
        access_token=getattr(request.state, "access_token", None),
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield


app = FastAPI(lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def refresh_cookie_and_cache_middleware(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/static/") and response.status_code == 200 and "cache-control" not in response.headers:
        if path.startswith("/static/js/"):
            response.headers["Cache-Control"] = "public, max-age=3600, stale-while-revalidate=86400"
        elif path.startswith("/static/css/"):
            response.headers["Cache-Control"] = "public, max-age=604800, immutable"
        else:
            response.headers["Cache-Control"] = "public, max-age=604800, stale-while-revalidate=2592000"

    refreshed = getattr(request.state, "refreshed_session", None)
    if refreshed and getattr(refreshed, "access_token", None):
        _set_auth_cookies(
            response,
            request,
            refreshed.access_token,
            getattr(refreshed, "refresh_token", None),
        )
    return response


app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))
templates.env.globals["static_v"] = _STATIC_V


async def build_shell_context(
    request: Request,
    user_id: str,
    habits: Optional[List[Dict[str, Any]]] = None,
    completions: Optional[List[Dict[str, Any]]] = None,
    anti_habits: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    db = get_db_client(getattr(request.state, "access_token", None))

    async def load_h():
        return habits if habits is not None else await asyncio.to_thread(cached_get_user_habits, db, user_id)

    async def load_c():
        return completions if completions is not None else await asyncio.to_thread(cached_get_user_completions, db, user_id)

    async def load_ah():
        return anti_habits if anti_habits is not None else await asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id)

    h_list, c_list, ah_snap = await asyncio.gather(load_h(), load_c(), load_ah())
    wojak = compute_wojak_summary(h_list, c_list)

    return {
        "user_email": getattr(request.state, "user_email", "") or "",
        "wojak_init_json": wojak,
        "anti_habits_init_json": ah_snap,
    }


# ---------------------------------------------------------------------------
# Auth Pages & Endpoints
# ---------------------------------------------------------------------------

@app.get("/auth", response_class=HTMLResponse)
async def auth(request: Request):
    return templates.TemplateResponse(
        request=request,
        name="pages/auth.html",
        context={"title": "Login - Habit Forge"},
    )


@app.post("/login", response_class=HTMLResponse)
async def login(request: Request, email: str = Form(...), password: str = Form(...)):
    try:
        auth_client = create_auth_client()
        auth_response = await asyncio.to_thread(
            auth_client.auth.sign_in_with_password, {"email": email, "password": password}
        )
        if auth_response.user and auth_response.session:
            _cache_auth_token(
                auth_response.session.access_token,
                auth_response.user.id,
                auth_response.user.email or email,
            )
            res = Response(status_code=200)
            _set_auth_cookies(
                res,
                request,
                auth_response.session.access_token,
                auth_response.session.refresh_token,
            )
            res.headers["HX-Redirect"] = "/"
            return res
    except Exception as exc:
        return f'<div id="auth-error" class="text-destructive text-sm text-center mt-2">Erro: {str(exc)}</div>'
    return '<div id="auth-error" class="text-destructive text-sm text-center mt-2">Credenciais inválidas.</div>'


@app.post("/signup", response_class=HTMLResponse)
async def signup(request: Request, email: str = Form(...), password: str = Form(...)):
    try:
        auth_client = create_auth_client()
        auth_response = await asyncio.to_thread(
            auth_client.auth.sign_up, {"email": email, "password": password}
        )
        if auth_response.user and auth_response.session:
            _cache_auth_token(
                auth_response.session.access_token,
                auth_response.user.id,
                auth_response.user.email or email,
            )
            res = Response(status_code=200)
            _set_auth_cookies(
                res,
                request,
                auth_response.session.access_token,
                auth_response.session.refresh_token,
            )
            res.headers["HX-Redirect"] = "/"
            return res
        return '<div id="auth-error" class="text-emerald-400 text-sm text-center mt-2">Conta criada! Confirme seu e-mail para entrar.</div>'
    except Exception as exc:
        return f'<div id="auth-error" class="text-destructive text-sm text-center mt-2">Erro: {str(exc)}</div>'


@app.post("/logout")
@app.get("/logout")
async def logout(request: Request):
    evicted_uid = _evict_auth_token(request.cookies.get("sb-access-token"))
    if evicted_uid:
        invalidate_user_cache(evicted_uid)
    res = RedirectResponse(url="/auth", status_code=302)
    _clear_auth_cookies(res)
    return res


# ---------------------------------------------------------------------------
# Authenticated Pages
# ---------------------------------------------------------------------------

@app.get("/", response_class=HTMLResponse)
async def dashboard(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)

    db = get_db_client(getattr(request.state, "access_token", None))
    habits, completions, todos_data, anti_habits = await asyncio.gather(
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
        asyncio.to_thread(cached_get_user_todos, db, user_id),
        asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id),
    )
    shell = await build_shell_context(
        request, user_id, habits=habits, completions=completions, anti_habits=anti_habits
    )

    return templates.TemplateResponse(
        request=request,
        name="pages/dashboard.html",
        context={
            "title": "Dashboard - Habit Forge",
            "habits_json": habits,
            "completions_json": completions,
            "todos_json": todos_data,
            **shell,
        },
    )


@app.get("/habits", response_class=HTMLResponse)
async def habits_page(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)

    db = get_db_client(getattr(request.state, "access_token", None))
    habits, completions, badges, anti_habits = await asyncio.gather(
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
        asyncio.to_thread(cached_get_user_badges, db, user_id),
        asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id),
    )
    shell = await build_shell_context(
        request, user_id, habits=habits, completions=completions, anti_habits=anti_habits
    )

    return templates.TemplateResponse(
        request=request,
        name="pages/habits.html",
        context={
            "title": "Hábitos - Habit Forge",
            "habits_json": habits,
            "completions_json": completions,
            "badges_json": badges,
            "badge_list_json": BADGE_LIST,
            **shell,
        },
    )


@app.get("/planner", response_class=HTMLResponse)
async def planner(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)

    db = get_db_client(getattr(request.state, "access_token", None))
    habits, completions, events, anti_habits = await asyncio.gather(
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
        asyncio.to_thread(cached_get_user_planner_events, db, user_id),
        asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id),
    )
    shell = await build_shell_context(
        request, user_id, habits=habits, completions=completions, anti_habits=anti_habits
    )

    return templates.TemplateResponse(
        request=request,
        name="pages/planner.html",
        context={
            "title": "Planner - Habit Forge",
            "habits_json": habits,
            "completions_json": completions,
            "events_json": events,
            **shell,
        },
    )


@app.get("/todos", response_class=HTMLResponse)
async def todos(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)

    db = get_db_client(getattr(request.state, "access_token", None))
    todos_data, habits, completions, anti_habits = await asyncio.gather(
        asyncio.to_thread(cached_get_user_todos, db, user_id),
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
        asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id),
    )

    shell = await build_shell_context(
        request, user_id, habits=habits, completions=completions, anti_habits=anti_habits
    )
    return templates.TemplateResponse(
        request=request,
        name="pages/todos.html",
        context={"title": "Tarefas - Habit Forge", "todos_json": todos_data, **shell},
    )


@app.get("/journal", response_class=HTMLResponse)
async def journal(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)
    shell = await build_shell_context(request, user_id)
    return templates.TemplateResponse(
        request=request,
        name="pages/journal.html",
        context={"title": "Diário - Habit Forge", **shell},
    )


@app.get("/achievements", response_class=HTMLResponse)
async def achievements(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)

    db = get_db_client(getattr(request.state, "access_token", None))
    badges, habits, completions, anti_habits = await asyncio.gather(
        asyncio.to_thread(cached_get_user_badges, db, user_id),
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
        asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id),
    )
    shell = await build_shell_context(
        request, user_id, habits=habits, completions=completions, anti_habits=anti_habits
    )

    return templates.TemplateResponse(
        request=request,
        name="pages/achievements.html",
        context={
            "title": "Conquistas - Habit Forge",
            "badges": badges,
            "BADGE_LIST": BADGE_LIST,
            **shell,
        },
    )


@app.get("/settings", response_class=HTMLResponse)
async def settings(request: Request, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        return RedirectResponse(url="/auth", status_code=302)

    db = get_db_client(getattr(request.state, "access_token", None))
    habits, completions, anti_habits = await asyncio.gather(
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
        asyncio.to_thread(cached_get_anti_habits_snapshot, db, user_id),
    )
    shell = await build_shell_context(
        request, user_id, habits=habits, completions=completions, anti_habits=anti_habits
    )

    return templates.TemplateResponse(
        request=request,
        name="pages/settings.html",
        context={
            "title": "Configurações - Habit Forge",
            "habits_json": habits,
            **shell,
        },
    )


# ---------------------------------------------------------------------------
# APIs: Todos, Habits, Completions & Planner
# ---------------------------------------------------------------------------

class TodoCreate(BaseModel):
    title: str
    notes: Optional[str] = None
    due_date: Optional[str] = None
    color: Optional[str] = None


class TodoUpdate(BaseModel):
    title: Optional[str] = None
    notes: Optional[str] = None
    due_date: Optional[str] = None
    color: Optional[str] = None
    completed: Optional[bool] = None


@app.post("/api/todos")
async def create_todo(request: Request, todo: TodoCreate, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    data = todo.model_dump()
    data["user_id"] = user_id
    if not data["due_date"]:
        del data["due_date"]
    res = await asyncio.to_thread(lambda: db.table("todos").insert(data).execute())
    invalidate_user_cache(user_id, {"todos"})
    return res.data[0]


@app.put("/api/todos/{todo_id}")
async def update_todo(request: Request, todo_id: str, todo: TodoUpdate, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    data = todo.model_dump(exclude_unset=True)
    if "due_date" in data and not data["due_date"]:
        data["due_date"] = None
    res = await asyncio.to_thread(
        lambda: db.table("todos").update(data).eq("id", todo_id).eq("user_id", user_id).execute()
    )
    invalidate_user_cache(user_id, {"todos"})
    return res.data[0] if res.data else {}


@app.delete("/api/todos/{todo_id}")
async def delete_todo(request: Request, todo_id: str, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    await asyncio.to_thread(
        lambda: db.table("todos").delete().eq("id", todo_id).eq("user_id", user_id).execute()
    )
    invalidate_user_cache(user_id, {"todos"})
    return {"success": True}


class HabitCreate(BaseModel):
    name: str
    emoji: Optional[str] = "🚀"
    color: Optional[str] = "#4f46e5"


class HabitUpdate(BaseModel):
    name: Optional[str] = None
    emoji: Optional[str] = None
    color: Optional[str] = None


@app.post("/api/habits")
async def create_habit(request: Request, habit: HabitCreate, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))

    description_json = json.dumps({"emoji": habit.emoji, "color": habit.color})
    data = {
        "title": habit.name,
        "description": description_json,
        "user_id": user_id,
    }
    res = await asyncio.to_thread(lambda: db.table("habits").insert(data).execute())
    invalidate_user_cache(user_id, {"habits"})
    row = res.data[0]

    return {
        "id": row["id"],
        "name": row.get("title") or row.get("name") or habit.name,
        "emoji": habit.emoji,
        "color": habit.color,
        "created_at": str(row.get("created_at") or ""),
    }


@app.put("/api/habits/{habit_id}")
async def update_habit(request: Request, habit_id: str, habit: HabitUpdate, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))

    existing = await asyncio.to_thread(
        lambda: db.table("habits").select("*").eq("id", habit_id).eq("user_id", user_id).execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404)

    try:
        meta = json.loads(existing.data[0].get("description") or "{}")
    except Exception:
        meta = {}

    if habit.emoji:
        meta["emoji"] = habit.emoji
    if habit.color:
        meta["color"] = habit.color

    data: Dict[str, Any] = {"description": json.dumps(meta)}
    if habit.name:
        data["title"] = habit.name

    await asyncio.to_thread(
        lambda: db.table("habits").update(data).eq("id", habit_id).eq("user_id", user_id).execute()
    )
    invalidate_user_cache(user_id, {"habits"})
    return {"success": True}


@app.delete("/api/habits/{habit_id}")
async def delete_habit(request: Request, habit_id: str, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    await asyncio.to_thread(
        lambda: db.table("habits").delete().eq("id", habit_id).eq("user_id", user_id).execute()
    )
    invalidate_user_cache(user_id, {"habits", "completions"})
    return {"success": True}


class CompletionToggle(BaseModel):
    habit_id: str
    date: str


@app.post("/api/completions/toggle")
async def toggle_completion(request: Request, payload: CompletionToggle, user_id: Optional[str] = Depends(get_user_id)):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    date_str = payload.date[:10]

    def _mutate_completion() -> bool:
        existing = (
            db.table("completions")
            .select("id")
            .eq("user_id", user_id)
            .eq("habit_id", payload.habit_id)
            .eq("date", date_str)
            .execute()
        )
        if existing.data:
            for row in existing.data:
                db.table("completions").delete().eq("id", row["id"]).eq("user_id", user_id).execute()
            return False
        db.table("completions").insert({
            "user_id": user_id,
            "habit_id": payload.habit_id,
            "date": date_str,
        }).execute()
        return True

    completed_now = await asyncio.to_thread(_mutate_completion)
    invalidate_user_cache(user_id, {"completions"})

    habits, completions = await asyncio.gather(
        asyncio.to_thread(cached_get_user_habits, db, user_id),
        asyncio.to_thread(cached_get_user_completions, db, user_id),
    )
    unlocked_badges: List[Dict[str, Any]] = []
    if completed_now:
        unlocked_badges = await asyncio.to_thread(
            evaluate_and_unlock_habit_badges, db, user_id, habits, completions
        )
    wojak = compute_wojak_summary(habits, completions)

    return {
        "completed": completed_now,
        "completions": completions,
        "wojak": wojak,
        "unlockedBadges": unlocked_badges,
    }


class PlannerEventCreate(BaseModel):
    title: str
    emoji: Optional[str] = "🗓️"
    color: Optional[str] = "#818cf8"
    date: str
    startMinutes: int = 480
    durationMinutes: int = 60
    habit_id: Optional[str] = None
    notes: Optional[str] = ""


class PlannerEventUpdate(BaseModel):
    title: Optional[str] = None
    emoji: Optional[str] = None
    color: Optional[str] = None
    date: Optional[str] = None
    startMinutes: Optional[int] = None
    durationMinutes: Optional[int] = None
    habit_id: Optional[str] = None
    notes: Optional[str] = None


@app.post("/api/planner/events")
async def create_planner_event(
    request: Request,
    payload: PlannerEventCreate,
    user_id: Optional[str] = Depends(get_user_id),
):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    res = await asyncio.to_thread(
        lambda: db.table("planner_events")
        .insert({
            "user_id": user_id,
            "title": payload.title.strip() or "Bloco",
            "emoji": payload.emoji or "🗓️",
            "color": payload.color or "#818cf8",
            "date": payload.date[:10],
            "start_minutes": payload.startMinutes,
            "duration_minutes": payload.durationMinutes,
            "habit_id": payload.habit_id or None,
            "notes": payload.notes or "",
        })
        .execute()
    )
    invalidate_user_cache(user_id, {"planner_events"})
    r = res.data[0]
    return {
        "id": r["id"],
        "title": r["title"],
        "emoji": r.get("emoji") or "🗓️",
        "color": r.get("color") or "#818cf8",
        "date": str(r["date"])[:10],
        "startMinutes": int(r.get("start_minutes") or 0),
        "durationMinutes": int(r.get("duration_minutes") or 60),
        "habit_id": r.get("habit_id"),
        "notes": r.get("notes") or "",
    }


@app.put("/api/planner/events/{event_id}")
async def update_planner_event(
    request: Request,
    event_id: str,
    payload: PlannerEventUpdate,
    user_id: Optional[str] = Depends(get_user_id),
):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    patch: Dict[str, Any] = {}
    if payload.title is not None:
        patch["title"] = payload.title.strip() or "Bloco"
    if payload.emoji is not None:
        patch["emoji"] = payload.emoji
    if payload.color is not None:
        patch["color"] = payload.color
    if payload.date is not None:
        patch["date"] = payload.date[:10]
    if payload.startMinutes is not None:
        patch["start_minutes"] = payload.startMinutes
    if payload.durationMinutes is not None:
        patch["duration_minutes"] = payload.durationMinutes
    if payload.habit_id is not None:
        patch["habit_id"] = payload.habit_id or None
    if payload.notes is not None:
        patch["notes"] = payload.notes

    res = await asyncio.to_thread(
        lambda: db.table("planner_events").update(patch).eq("id", event_id).eq("user_id", user_id).execute()
    )
    invalidate_user_cache(user_id, {"planner_events"})
    if not res.data:
        return {}
    r = res.data[0]
    return {
        "id": r["id"],
        "title": r["title"],
        "emoji": r.get("emoji") or "🗓️",
        "color": r.get("color") or "#818cf8",
        "date": str(r["date"])[:10],
        "startMinutes": int(r.get("start_minutes") or 0),
        "durationMinutes": int(r.get("duration_minutes") or 60),
        "habit_id": r.get("habit_id"),
        "notes": r.get("notes") or "",
    }


@app.delete("/api/planner/events/{event_id}")
async def delete_planner_event(
    request: Request,
    event_id: str,
    user_id: Optional[str] = Depends(get_user_id),
):
    if not user_id:
        raise HTTPException(status_code=401)
    db = get_db_client(getattr(request.state, "access_token", None))
    await asyncio.to_thread(
        lambda: db.table("planner_events").delete().eq("id", event_id).eq("user_id", user_id).execute()
    )
    invalidate_user_cache(user_id, {"planner_events"})
    return {"success": True}


app.include_router(create_anti_habits_router(get_auth_context))
app.include_router(create_reading_router(templates, get_user_id, build_shell_context))

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
