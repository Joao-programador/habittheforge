import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from api.index import app as vercel_app
from main import get_user_id
from utils.ascend_service import BADGE_LIST, compute_wojak_summary, evaluate_and_unlock_habit_badges


class InMemoryQuery:
    def __init__(self, store: dict, table_name: str):
        self.store = store
        self.table_name = table_name
        self.op = None
        self.payload = None
        self.filters = {}

    def select(self, *args, **kwargs):
        self.op = "select"
        return self

    def insert(self, payload):
        self.op = "insert"
        self.payload = payload
        return self

    def update(self, payload):
        self.op = "update"
        self.payload = payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, col, val):
        self.filters[col] = val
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

        if self.op == "insert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            inserted = []
            for idx, item in enumerate(items):
                row = dict(item)
                row.setdefault("id", f"{self.table_name}_{len(rows) + idx + 1}")
                row.setdefault("created_at", "2026-12-01T10:00:00Z")
                row.setdefault("unlocked_at", "2026-12-08T10:00:00Z")
                rows.append(row)
                inserted.append(row)
            return SimpleNamespace(data=inserted)

        if self.op == "update":
            updated = []
            for r in rows:
                if all(r.get(k) == v for k, v in self.filters.items()):
                    r.update(self.payload)
                    updated.append(r)
            return SimpleNamespace(data=updated)

        if self.op == "delete":
            kept = [r for r in rows if not all(r.get(k) == v for k, v in self.filters.items())]
            self.store[self.table_name] = kept
            return SimpleNamespace(data=[])

        return SimpleNamespace(data=[])


class InMemorySupabase:
    def __init__(self):
        self.store = {
            "habits": [
                {
                    "id": "hab-1",
                    "user_id": "user-test-123",
                    "title": "Ler 20 páginas",
                    "description": json.dumps({"emoji": "📚", "color": "#10b981"}),
                    "created_at": "2026-12-01T08:00:00Z",
                }
            ],
            "completions": [],
            "badges": [],
            "planner_events": [],
            "todos": [],
            "anti_habits": [],
            "anti_habit_logs": [],
            "reading_books": [],
            "reading_preferences": [],
        }

    def table(self, name: str):
        return InMemoryQuery(self.store, name)


def run_tests():
    # 1. Vercel config & requirements sanity
    vercel_cfg = json.loads(Path("vercel.json").read_text(encoding="utf-8"))
    if "builds" in vercel_cfg:
        assert vercel_cfg["builds"][0]["src"] == "api/index.py"
        assert vercel_cfg["builds"][0]["use"] == "@vercel/python"
        assert vercel_cfg["routes"][0]["dest"] == "api/index.py"
    else:
        assert "rewrites" in vercel_cfg and Path("api/index.py").exists()
    reqs = Path("requirements.txt").read_text(encoding="utf-8")
    for pkg in ("fastapi", "Jinja2", "supabase", "google-genai", "pydantic"):
        assert pkg in reqs, f"Missing {pkg} in requirements.txt"
    print("[PASS] 1. vercel.json, api/index.py, and requirements.txt verified")

    client = TestClient(vercel_app)

    # 2. All protected page routes redirect to /auth when unauthenticated
    for path in ("/", "/habits", "/planner", "/todos", "/journal", "/reading", "/achievements", "/settings"):
        resp = client.get(path, follow_redirects=False)
        assert resp.status_code == 302 and resp.headers["location"] == "/auth", f"{path} returned {resp.status_code}"
    assert client.get("/auth").status_code == 200
    assert client.get("/logout", follow_redirects=False).status_code == 302
    print("[PASS] 2. Auth guards across all 8 protected routes + /auth + /logout")

    # 3. Authenticated rendering & API roundtrips with in-memory Supabase
    fake_db = InMemorySupabase()
    vercel_app.dependency_overrides[get_user_id] = lambda: "user-test-123"
    try:
        with (
            patch("main.get_db_client", return_value=fake_db),
            patch("utils.anti_habits_router.get_db_client", return_value=fake_db),
            patch("utils.reading_router.get_db_client", return_value=fake_db),
        ):
            # All 8 pages render 200 without Jinja errors
            for path in ("/", "/habits", "/planner", "/todos", "/journal", "/reading", "/achievements", "/settings"):
                resp = client.get(path)
                assert resp.status_code == 200, f"{path} failed with {resp.status_code}"
            assert "Protocolo de Blindagem" in client.get("/").text
            assert "Caderno de Leitura" in client.get("/reading").text
            assert f"0 de {len(BADGE_LIST)}" in client.get("/achievements").text
            print("[PASS] 3. All 8 authenticated Jinja2 templates render 200 OK")

            # Completions toggle + badge unlock
            t_res = client.post("/api/completions/toggle", json={"habit_id": "hab-1", "date": "2026-12-08"})
            assert t_res.status_code == 200
            t_data = t_res.json()
            assert t_data["completed"] is True
            assert len(t_data["completions"]) == 1
            unlocked_keys = {b["key"] for b in t_data["unlockedBadges"]}
            assert "first_check" in unlocked_keys
            assert "zero_consoom" in unlocked_keys
            assert "perfect_day" in unlocked_keys
            assert f"3 de {len(BADGE_LIST)}" in client.get("/achievements").text
            print("[PASS] 4. /api/completions/toggle & automatic badge evaluation")

            # Anti-habits CRUD + 3-state toggle + anti_first_win badge
            ah_create = client.post("/api/anti-habits", json={"name": "Zero Reels", "emoji": "📵", "color": "#10b981"})
            assert ah_create.status_code == 200
            ah_id = ah_create.json()["id"]

            ah_toggle = client.post(f"/api/anti-habits/{ah_id}/toggle", json={"date": "2026-12-08", "status": "clean"})
            assert ah_toggle.status_code == 200
            assert ah_toggle.json()["status"] == "clean"
            assert any(b["key"] == "anti_first_win" for b in ah_toggle.json()["unlockedBadges"])

            # Toggle clean again -> neutral (None)
            ah_neutral = client.post(f"/api/anti-habits/{ah_id}/toggle", json={"date": "2026-12-08", "status": "clean"})
            assert ah_neutral.status_code == 200 and ah_neutral.json()["status"] is None

            ah_del = client.delete(f"/api/anti-habits/{ah_id}")
            assert ah_del.status_code == 200
            print("[PASS] 5. /api/anti-habits CRUD, 3-state toggle & anti-habit badges")

            # Planner events CRUD
            ev_create = client.post("/api/planner/events", json={
                "title": "Leitura focada",
                "emoji": "📚",
                "color": "#10b981",
                "date": "2026-12-08",
                "startMinutes": 480,
                "durationMinutes": 45,
            })
            assert ev_create.status_code == 200
            ev_id = ev_create.json()["id"]
            ev_upd = client.put(f"/api/planner/events/{ev_id}", json={"durationMinutes": 60})
            assert ev_upd.status_code == 200 and ev_upd.json()["durationMinutes"] == 60
            assert client.delete(f"/api/planner/events/{ev_id}").status_code == 200
            print("[PASS] 6. /api/planner/events CRUD")

            # Beto Penalty logic check
            wojak_pen = compute_wojak_summary(fake_db.store["habits"], [], today_date=__import__("datetime").date(2026, 12, 8))
            assert wojak_pen["isPenaltyActive"] is True and wojak_pen["stageId"] == "doomer"
            print("[PASS] 7. Wojak & Beto Penalty logic verified")
    finally:
        vercel_app.dependency_overrides.clear()


if __name__ == "__main__":
    run_tests()
