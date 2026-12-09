from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import os
import threading
import time
from typing import Any, Callable, Dict, Iterable, List, Optional, TypeVar

from supabase import Client, create_client

T = TypeVar("T")

_CLIENT_LOCK = threading.Lock()
_SERVICE_CLIENT: Optional[Client] = None
_SERVICE_CLIENT_URL: str = ""
_SERVICE_CLIENT_KEY: str = ""
_TOKEN_CLIENTS: "OrderedDict[str, tuple[float, Client]]" = OrderedDict()
_MAX_CACHED_CLIENTS = 128
_CLIENT_TTL_SECONDS = 600.0

_DATA_CACHE_LOCK = threading.Lock()
_USER_DATA_CACHE: "OrderedDict[tuple[str, str], tuple[float, Any]]" = OrderedDict()
_MAX_DATA_CACHE_ENTRIES = 512
_DEFAULT_DATA_TTL_SECONDS = 25.0

_QUERY_POOL = ThreadPoolExecutor(max_workers=8)


def _is_real_supabase_client(db: Any) -> bool:
    return isinstance(db, Client)


def get_cached_user_data(
    db: Any,
    user_id: str,
    scope: str,
    loader: Callable[[], T],
    ttl: float = _DEFAULT_DATA_TTL_SECONDS,
) -> T:
    if not user_id or not _is_real_supabase_client(db):
        return loader()

    key = (user_id, scope)
    now = time.monotonic()
    with _DATA_CACHE_LOCK:
        entry = _USER_DATA_CACHE.get(key)
        if entry is not None:
            expires_at, value = entry
            if expires_at > now:
                _USER_DATA_CACHE.move_to_end(key)
                return value
            _USER_DATA_CACHE.pop(key, None)

    value = loader()
    with _DATA_CACHE_LOCK:
        _USER_DATA_CACHE[key] = (time.monotonic() + ttl, value)
        _USER_DATA_CACHE.move_to_end(key)
        while len(_USER_DATA_CACHE) > _MAX_DATA_CACHE_ENTRIES:
            _USER_DATA_CACHE.popitem(last=False)
    return value


def invalidate_user_cache(user_id: str, scopes: Optional[Iterable[str]] = None) -> None:
    if not user_id:
        return
    scope_set = set(scopes) if scopes is not None else None
    with _DATA_CACHE_LOCK:
        keys_to_remove = [
            k for k in _USER_DATA_CACHE.keys()
            if k[0] == user_id and (scope_set is None or k[1] in scope_set)
        ]
        for k in keys_to_remove:
            _USER_DATA_CACHE.pop(k, None)


# ---------------------------------------------------------------------------
# Environment & Supabase Client Helpers
# ---------------------------------------------------------------------------

def get_supabase_url() -> str:
    return (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("VITE_SUPABASE_URL")
        or ""
    ).strip()


def get_supabase_service_key() -> str:
    return (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()


def get_supabase_anon_key() -> str:
    return (
        os.environ.get("SUPABASE_ANON_KEY")
        or os.environ.get("VITE_SUPABASE_ANON_KEY")
        or os.environ.get("VITE_SUPABASE_PUBLISHABLE_KEY")
        or ""
    ).strip()


def create_auth_client() -> Client:
    url = get_supabase_url()
    key = get_supabase_service_key() or get_supabase_anon_key()
    if not url or not key:
        raise RuntimeError("Variáveis SUPABASE_URL e SUPABASE_ANON_KEY / SERVICE_ROLE_KEY não configuradas.")
    return create_client(url, key)


def get_db_client(access_token: Optional[str] = None) -> Client:
    """Retorna cliente Supabase reutilizavel usando Service Role se presente, ou Anon + JWT do usuario (RLS)."""
    global _SERVICE_CLIENT, _SERVICE_CLIENT_URL, _SERVICE_CLIENT_KEY

    url = get_supabase_url()
    service_key = get_supabase_service_key()
    if service_key:
        with _CLIENT_LOCK:
            if (
                _SERVICE_CLIENT is None
                or _SERVICE_CLIENT_URL != url
                or _SERVICE_CLIENT_KEY != service_key
            ):
                _SERVICE_CLIENT = create_client(url, service_key)
                _SERVICE_CLIENT_URL = url
                _SERVICE_CLIENT_KEY = service_key
            return _SERVICE_CLIENT

    anon_key = get_supabase_anon_key()
    if not url or not anon_key:
        raise RuntimeError("Credenciais Supabase ausentes.")

    token_str = access_token or ""
    token_hash = hashlib.sha256(f"{url}|{anon_key}|{token_str}".encode("utf-8")).hexdigest()
    now = time.monotonic()

    with _CLIENT_LOCK:
        cached = _TOKEN_CLIENTS.get(token_hash)
        if cached is not None:
            expires_at, client = cached
            if expires_at > now:
                _TOKEN_CLIENTS.move_to_end(token_hash)
                return client
            _TOKEN_CLIENTS.pop(token_hash, None)

        client = create_client(url, anon_key)
        if token_str:
            client.postgrest.auth(token_str)

        _TOKEN_CLIENTS[token_hash] = (now + _CLIENT_TTL_SECONDS, client)
        _TOKEN_CLIENTS.move_to_end(token_hash)
        while len(_TOKEN_CLIENTS) > _MAX_CACHED_CLIENTS:
            _TOKEN_CLIENTS.popitem(last=False)
        return client


# ---------------------------------------------------------------------------
# Official Badges Registry (15 Badges — matches src/data/badges.ts)
# ---------------------------------------------------------------------------

BADGE_LIST: List[Dict[str, Any]] = [
    {
        "key": "first_check",
        "name": "Primeiro Passo",
        "description": "Sua primeira conclusão. A ascensão começou.",
        "icon": "sparkles",
        "color": "#a78bfa",
    },
    {
        "key": "cura_do_beto",
        "name": "Cura do Beto",
        "description": "Concluiu pelo menos 1 hábito por 3 dias seguidos.",
        "icon": "shield-check",
        "color": "#10b981",
    },
    {
        "key": "bloomer_grass",
        "name": "Tocou na Grama (Bloomer)",
        "description": "Atingiu 80%+ de conclusão em 5 dias do mês.",
        "icon": "sprout",
        "color": "#06b6d4",
    },
    {
        "key": "zero_consoom",
        "name": "Zero Consoom",
        "description": "Completou um dia inteiro em 100% pela primeira vez.",
        "icon": "ban",
        "color": "#8b5cf6",
    },
    {
        "key": "gigachad_supremo",
        "name": "GigaChad Supremo",
        "description": "Manteve 100% de conclusão por 7 dias seguidos.",
        "icon": "gem",
        "color": "#f59e0b",
    },
    {
        "key": "streak_7",
        "name": "Uma Semana Locked-In",
        "description": "7 dias consecutivos. O protocolo está criando raiz.",
        "icon": "flame",
        "color": "#f59e0b",
        "threshold": 7,
    },
    {
        "key": "streak_14",
        "name": "Quinzena Blindada",
        "description": "14 dias seguidos. A inércia não te alcança mais.",
        "icon": "zap",
        "color": "#facc15",
        "threshold": 14,
    },
    {
        "key": "streak_21",
        "name": "21 Dias: Fora da Matrix",
        "description": "A neurociência confirma: a rotina agora faz parte de quem você é.",
        "icon": "target",
        "color": "#fb923c",
        "threshold": 21,
    },
    {
        "key": "streak_30",
        "name": "Mês de Ascensão",
        "description": "30 dias seguidos. Disciplina inabalável.",
        "icon": "trophy",
        "color": "#fbbf24",
        "threshold": 30,
    },
    {
        "key": "streak_60",
        "name": "Lenda Viva",
        "description": "60 dias. Menos de 1% chegam neste nível.",
        "icon": "crown",
        "color": "#fde047",
        "threshold": 60,
    },
    {
        "key": "perfect_day",
        "name": "Dia Perfeito",
        "description": "Todos os hábitos concluídos em um único dia.",
        "icon": "star",
        "color": "#4f46e5",
    },
    {
        "key": "month_warrior",
        "name": "Dominador do Mês",
        "description": "100 checks registrados em um único mês.",
        "icon": "award",
        "color": "#06b6d4",
    },
    {
        "key": "anti_first_win",
        "name": "Escudo Erguido",
        "description": "Passou o primeiro dia invicto em um anti-hábito.",
        "icon": "shield-check",
        "color": "#10b981",
    },
    {
        "key": "anti_streak_7",
        "name": "Monk Mode 7d",
        "description": "7 dias seguidos sem recair em um anti-hábito.",
        "icon": "flame",
        "color": "#059669",
    },
    {
        "key": "anti_streak_30",
        "name": "Blindagem 30d",
        "description": "30 dias seguidos invicto. Controle absoluto sobre seus impulsos.",
        "icon": "crown",
        "color": "#14b8a6",
    },
]

BADGE_BY_KEY: Dict[str, Dict[str, Any]] = {b["key"]: b for b in BADGE_LIST}


# ---------------------------------------------------------------------------
# Anti-Habits Constants
# ---------------------------------------------------------------------------

ANTI_HABIT_PRESETS: List[Dict[str, str]] = [
    {"name": "Zero Doomscrolling / Reels", "emoji": "📵", "color": "#10b981"},
    {"name": "Zero Açúcar / Ultraprocessados", "emoji": "🍬", "color": "#f59e0b"},
    {"name": "Zero Soneca (Snooze)", "emoji": "⏰", "color": "#06b6d4"},
    {"name": "Zero Dopamina Barata", "emoji": "🚫", "color": "#ef4444"},
    {"name": "Zero Pornografia", "emoji": "🛡️", "color": "#8b5cf6"},
]

ANTI_HABIT_EMOJIS: List[str] = [
    "🛡️", "📵", "🚫", "🍬", "⏰", "🍔", "🎮", "🚬", "🍺", "☕", "💸", "⚡",
]

ANTI_HABIT_COLORS: List[str] = [
    "#10b981", "#06b6d4", "#8b5cf6", "#f59e0b", "#ef4444", "#ec4899",
]


# ---------------------------------------------------------------------------
# Habits, Completions & Badges Queries + Evaluation
# ---------------------------------------------------------------------------

def get_user_habits(db: Client, user_id: str) -> List[Dict[str, Any]]:
    try:
        res = (
            db.table("habits")
            .select("*")
            .eq("user_id", user_id)
            .order("created_at")
            .execute()
        )
    except Exception:
        return []

    habits: List[Dict[str, Any]] = []
    for idx, row in enumerate(res.data or []):
        meta: Dict[str, Any] = {}
        if row.get("description"):
            try:
                meta = json.loads(row["description"])
            except Exception:
                meta = {}
        habits.append({
            "id": row["id"],
            "name": row.get("name") or row.get("title") or "",
            "emoji": row.get("emoji") or meta.get("emoji") or "🚀",
            "color": row.get("color") or meta.get("color") or "#4f46e5",
            "position": row.get("position", idx),
            "created_at": str(row.get("created_at") or ""),
        })
    habits.sort(key=lambda h: (h.get("position", 0), h.get("created_at", "")))
    return habits


def get_user_completions(db: Client, user_id: str) -> List[Dict[str, Any]]:
    try:
        res = (
            db.table("completions")
            .select("id, habit_id, date, created_at")
            .eq("user_id", user_id)
            .order("date")
            .execute()
        )
        return [
            {
                "id": row["id"],
                "habit_id": row["habit_id"],
                "date": str(row["date"])[:10],
            }
            for row in (res.data or [])
        ]
    except Exception:
        return []


def get_user_badges(db: Client, user_id: str) -> List[Dict[str, Any]]:
    try:
        res = (
            db.table("badges")
            .select("id, badge_key, habit_id, unlocked_at")
            .eq("user_id", user_id)
            .order("unlocked_at")
            .execute()
        )
        return list(res.data or [])
    except Exception:
        return []


def _parse_iso_date(date_str: str) -> Optional[date]:
    try:
        return date.fromisoformat(str(date_str)[:10])
    except Exception:
        return None


def compute_longest_streak(habit_id: str, completions: List[Dict[str, Any]]) -> int:
    dates = sorted({
        d for d in (
            _parse_iso_date(c["date"])
            for c in completions
            if c.get("habit_id") == habit_id
        )
        if d is not None
    })
    if not dates:
        return 0
    best = 1
    current = 1
    for i in range(1, len(dates)):
        if (dates[i] - dates[i - 1]).days == 1:
            current += 1
            if current > best:
                best = current
        else:
            current = 1
    return best


def _unlock_badges_batch(
    db: Client,
    user_id: str,
    candidate_keys: List[str],
    existing_keys: set[str],
) -> List[Dict[str, Any]]:
    unlocked_now: List[Dict[str, Any]] = []
    for key in candidate_keys:
        if key in existing_keys:
            continue
        try:
            db.table("badges").insert({
                "user_id": user_id,
                "badge_key": key,
                "habit_id": None,
            }).execute()
            existing_keys.add(key)
            badge_def = BADGE_BY_KEY.get(key)
            if badge_def:
                unlocked_now.append({
                    "key": key,
                    "name": badge_def["name"],
                    "description": badge_def["description"],
                })
        except Exception:
            # Ignore unique conflicts or missing permissions gracefully
            pass
    if unlocked_now:
        invalidate_user_cache(user_id, {"badges"})
    return unlocked_now


def evaluate_and_unlock_habit_badges(
    db: Client,
    user_id: str,
    habits: List[Dict[str, Any]],
    completions: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    if not habits or not completions:
        return []

    existing_rows = cached_get_user_badges(db, user_id)
    unlocked_keys = {b["badge_key"] for b in existing_rows}
    candidates: List[str] = []

    if "first_check" not in unlocked_keys and len(completions) > 0:
        candidates.append("first_check")

    habit_ids = {h["id"] for h in habits}
    by_date: Dict[str, set[str]] = {}
    for c in completions:
        hid = c.get("habit_id")
        if hid in habit_ids:
            d_str = str(c["date"])[:10]
            by_date.setdefault(d_str, set()).add(hid)

    active_dates = sorted(d for d in (_parse_iso_date(ds) for ds in by_date.keys()) if d is not None)

    if "cura_do_beto" not in unlocked_keys and len(active_dates) >= 3:
        streak = 1
        for i in range(1, len(active_dates)):
            if (active_dates[i] - active_dates[i - 1]).days == 1:
                streak += 1
                if streak >= 3:
                    candidates.append("cura_do_beto")
                    break
            else:
                streak = 1

    if "bloomer_grass" not in unlocked_keys:
        import math
        threshold_80 = math.ceil(len(habits) * 0.8)
        month_high_days: Dict[str, int] = {}
        for d_str, hset in by_date.items():
            if len(hset) >= threshold_80:
                mk = d_str[:7]
                month_high_days[mk] = month_high_days.get(mk, 0) + 1
        if any(cnt >= 5 for cnt in month_high_days.values()):
            candidates.append("bloomer_grass")

    perfect_dates = sorted(
        d for d in (
            _parse_iso_date(ds)
            for ds, hset in by_date.items()
            if len(hset) >= len(habits)
        )
        if d is not None
    )
    if perfect_dates:
        if "zero_consoom" not in unlocked_keys:
            candidates.append("zero_consoom")
        if "perfect_day" not in unlocked_keys:
            candidates.append("perfect_day")

    if "gigachad_supremo" not in unlocked_keys and len(perfect_dates) >= 7:
        p_streak = 1
        for i in range(1, len(perfect_dates)):
            if (perfect_dates[i] - perfect_dates[i - 1]).days == 1:
                p_streak += 1
                if p_streak >= 7:
                    candidates.append("gigachad_supremo")
                    break
            else:
                p_streak = 1

    max_any_streak = 0
    for h in habits:
        s = compute_longest_streak(h["id"], completions)
        if s > max_any_streak:
            max_any_streak = s

    for key, threshold in (
        ("streak_7", 7),
        ("streak_14", 14),
        ("streak_21", 21),
        ("streak_30", 30),
        ("streak_60", 60),
    ):
        if key not in unlocked_keys and max_any_streak >= threshold:
            candidates.append(key)

    if "month_warrior" not in unlocked_keys:
        month_totals: Dict[str, int] = {}
        for c in completions:
            if c.get("habit_id") in habit_ids:
                mk = str(c["date"])[:7]
                month_totals[mk] = month_totals.get(mk, 0) + 1
        if any(total >= 100 for total in month_totals.values()):
            candidates.append("month_warrior")

    return _unlock_badges_batch(db, user_id, candidates, unlocked_keys)


# ---------------------------------------------------------------------------
# Wojak & Beto Penalty Snapshot
# ---------------------------------------------------------------------------

def compute_wojak_summary(
    habits: List[Dict[str, Any]],
    completions: List[Dict[str, Any]],
    today_date: Optional[date] = None,
) -> Dict[str, Any]:
    ref_day = today_date or datetime.now(timezone(timedelta(hours=-3))).date()
    today_str = ref_day.isoformat()
    total = len(habits)
    if total == 0:
        return {
            "completedCount": 0,
            "totalHabits": 0,
            "percentage": 0,
            "isPenaltyActive": False,
            "stageId": "doomer",
            "stageTitle": "Withered Doomer",
        }

    habit_ids = {h["id"] for h in habits}
    done_today = sum(
        1
        for c in completions
        if str(c.get("date", ""))[:10] == today_str and c.get("habit_id") in habit_ids
    )
    pct = round((done_today / total) * 100)

    d1 = (ref_day - timedelta(days=1)).isoformat()
    d2_date = ref_day - timedelta(days=2)
    d2 = d2_date.isoformat()

    has_older_habits = False
    for h in habits:
        raw_created = str(h.get("created_at") or "")
        c_date = _parse_iso_date(raw_created)
        if c_date and c_date <= d2_date:
            has_older_habits = True
            break

    d1_count = sum(1 for c in completions if str(c.get("date", ""))[:10] == d1 and c.get("habit_id") in habit_ids)
    d2_count = sum(1 for c in completions if str(c.get("date", ""))[:10] == d2 and c.get("habit_id") in habit_ids)

    has_penalty = (has_older_habits or len(completions) > 0) and d1_count == 0 and d2_count == 0
    is_penalty_active = has_penalty and pct < 50

    if is_penalty_active or pct < 20:
        stage_id, stage_title = "doomer", "Withered Doomer"
    elif pct < 50:
        stage_id, stage_title = "soyjak", "Crying Soyjak"
    elif pct < 80:
        stage_id, stage_title = "wojak", "Locked-In Wojak"
    elif pct < 100:
        stage_id, stage_title = "bloomer", "Sunlit Bloomer"
    else:
        stage_id, stage_title = "gigachad", "Nordic GigaChad"

    return {
        "completedCount": done_today,
        "totalHabits": total,
        "percentage": pct,
        "isPenaltyActive": is_penalty_active,
        "stageId": stage_id,
        "stageTitle": stage_title,
    }


# ---------------------------------------------------------------------------
# Anti-Habits Helpers
# ---------------------------------------------------------------------------

def get_anti_habits_snapshot(db: Client, user_id: str) -> Dict[str, Any]:
    def _load_anti_habits():
        return (
            db.table("anti_habits")
            .select("*")
            .eq("user_id", user_id)
            .order("position")
            .order("created_at")
            .execute()
        )

    def _load_anti_logs():
        return (
            db.table("anti_habit_logs")
            .select("*")
            .eq("user_id", user_id)
            .order("date", desc=True)
            .execute()
        )

    try:
        f_habits = _QUERY_POOL.submit(_load_anti_habits)
        f_logs = _QUERY_POOL.submit(_load_anti_logs)
        habits_res = f_habits.result()
        logs_res = f_logs.result()
    except Exception:
        return {
            "antiHabits": [],
            "logs": [],
            "presets": ANTI_HABIT_PRESETS,
            "emojis": ANTI_HABIT_EMOJIS,
            "colors": ANTI_HABIT_COLORS,
        }

    anti_habits = [
        {
            "id": r["id"],
            "name": r.get("name") or "",
            "emoji": r.get("emoji") or "🛡️",
            "color": r.get("color") or "#10b981",
            "position": int(r.get("position") or 0),
            "created_at": str(r.get("created_at") or ""),
        }
        for r in (habits_res.data or [])
    ]
    anti_habits.sort(key=lambda a: (a["position"], a["created_at"]))

    logs = [
        {
            "id": r["id"],
            "anti_habit_id": r["anti_habit_id"],
            "date": str(r.get("date") or "")[:10],
            "status": "relapse" if r.get("status") == "relapse" else "clean",
            "created_at": str(r.get("created_at") or ""),
        }
        for r in (logs_res.data or [])
    ]

    return {
        "antiHabits": anti_habits,
        "logs": logs,
        "presets": ANTI_HABIT_PRESETS,
        "emojis": ANTI_HABIT_EMOJIS,
        "colors": ANTI_HABIT_COLORS,
    }


def _compute_best_anti_streak(logs: List[Dict[str, Any]], anti_habit_id: str) -> int:
    clean_dates = sorted({
        d for d in (
            _parse_iso_date(l["date"])
            for l in logs
            if l.get("anti_habit_id") == anti_habit_id and l.get("status") == "clean"
        )
        if d is not None
    })
    if not clean_dates:
        return 0
    best = 1
    current = 1
    for i in range(1, len(clean_dates)):
        diff = (clean_dates[i] - clean_dates[i - 1]).days
        if diff == 1:
            current += 1
            if current > best:
                best = current
        elif diff > 1:
            current = 1
    return best


def evaluate_and_unlock_anti_habit_badges(
    db: Client,
    user_id: str,
    anti_habits: List[Dict[str, Any]],
    logs: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    existing_rows = cached_get_user_badges(db, user_id)
    unlocked_keys = {b["badge_key"] for b in existing_rows}
    candidates: List[str] = []

    if "anti_first_win" not in unlocked_keys and any(l.get("status") == "clean" for l in logs):
        candidates.append("anti_first_win")

    ids_to_check = {a["id"] for a in anti_habits} | {l.get("anti_habit_id") for l in logs if l.get("anti_habit_id")}
    max_best = 0
    for aid in ids_to_check:
        b = _compute_best_anti_streak(logs, aid)
        if b > max_best:
            max_best = b

    if "anti_streak_7" not in unlocked_keys and max_best >= 7:
        candidates.append("anti_streak_7")
    if "anti_streak_30" not in unlocked_keys and max_best >= 30:
        candidates.append("anti_streak_30")

    return _unlock_badges_batch(db, user_id, candidates, unlocked_keys)


# ---------------------------------------------------------------------------
# Planner Events & Todos Queries + Cached Wrappers
# ---------------------------------------------------------------------------

def get_user_todos(db: Client, user_id: str) -> List[Dict[str, Any]]:
    try:
        res = db.table("todos").select("*").eq("user_id", user_id).execute()
        return list(res.data or [])
    except Exception:
        return []


def get_user_planner_events(db: Client, user_id: str) -> List[Dict[str, Any]]:
    try:
        res = (
            db.table("planner_events")
            .select("*")
            .eq("user_id", user_id)
            .order("date")
            .order("start_minutes")
            .execute()
        )
        return [
            {
                "id": r["id"],
                "title": r.get("title") or "",
                "emoji": r.get("emoji") or "🗓️",
                "color": r.get("color") or "#818cf8",
                "date": str(r.get("date") or "")[:10],
                "startMinutes": int(r.get("start_minutes") or 0),
                "durationMinutes": int(r.get("duration_minutes") or 60),
                "habit_id": r.get("habit_id"),
                "notes": r.get("notes") or "",
            }
            for r in (res.data or [])
        ]
    except Exception:
        return []


def cached_get_user_habits(db: Client, user_id: str) -> List[Dict[str, Any]]:
    return get_cached_user_data(db, user_id, "habits", lambda: get_user_habits(db, user_id))


def cached_get_user_completions(db: Client, user_id: str) -> List[Dict[str, Any]]:
    return get_cached_user_data(db, user_id, "completions", lambda: get_user_completions(db, user_id))


def cached_get_user_badges(db: Client, user_id: str) -> List[Dict[str, Any]]:
    return get_cached_user_data(db, user_id, "badges", lambda: get_user_badges(db, user_id))


def cached_get_user_todos(db: Client, user_id: str) -> List[Dict[str, Any]]:
    return get_cached_user_data(db, user_id, "todos", lambda: get_user_todos(db, user_id))


def cached_get_user_planner_events(db: Client, user_id: str) -> List[Dict[str, Any]]:
    return get_cached_user_data(db, user_id, "planner_events", lambda: get_user_planner_events(db, user_id))


def cached_get_anti_habits_snapshot(db: Client, user_id: str) -> Dict[str, Any]:
    return get_cached_user_data(db, user_id, "anti_habits", lambda: get_anti_habits_snapshot(db, user_id))
