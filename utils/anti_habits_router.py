from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from utils.ascend_service import (
    evaluate_and_unlock_anti_habit_badges,
    get_anti_habits_snapshot,
    get_db_client,
)


class AntiHabitCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    emoji: str = Field(default="🛡️", max_length=16)
    color: str = Field(default="#10b981", max_length=32)


class AntiHabitUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    emoji: Optional[str] = Field(default=None, max_length=16)
    color: Optional[str] = Field(default=None, max_length=32)


class AntiHabitToggle(BaseModel):
    date: str = Field(..., min_length=10, max_length=10)
    status: str = Field(..., pattern="^(clean|relapse)$")


def create_anti_habits_router(get_auth_context: Callable[[Request], Any]) -> APIRouter:
    router = APIRouter()

    @router.get("/api/anti-habits")
    async def list_anti_habits(auth=Depends(get_auth_context)):
        if not auth:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(auth.access_token)
        return get_anti_habits_snapshot(db, auth.user_id)

    @router.post("/api/anti-habits")
    async def create_anti_habit(payload: AntiHabitCreate, auth=Depends(get_auth_context)):
        if not auth:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(auth.access_token)

        existing = (
            db.table("anti_habits")
            .select("position")
            .eq("user_id", auth.user_id)
            .execute()
        )
        max_pos = max((int(r.get("position") or 0) for r in (existing.data or [])), default=-1)

        res = (
            db.table("anti_habits")
            .insert({
                "user_id": auth.user_id,
                "name": payload.name.strip(),
                "emoji": payload.emoji or "🛡️",
                "color": payload.color or "#10b981",
                "position": max_pos + 1,
            })
            .execute()
        )
        row = res.data[0]
        return {
            "id": row["id"],
            "name": row["name"],
            "emoji": row.get("emoji") or "🛡️",
            "color": row.get("color") or "#10b981",
            "position": int(row.get("position") or 0),
            "created_at": str(row.get("created_at") or ""),
        }

    @router.put("/api/anti-habits/{anti_habit_id}")
    async def update_anti_habit(
        anti_habit_id: str,
        payload: AntiHabitUpdate,
        auth=Depends(get_auth_context),
    ):
        if not auth:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(auth.access_token)
        patch = {}
        if payload.name is not None:
            patch["name"] = payload.name.strip()
        if payload.emoji is not None:
            patch["emoji"] = payload.emoji
        if payload.color is not None:
            patch["color"] = payload.color

        if not patch:
            return {"success": True}

        res = (
            db.table("anti_habits")
            .update(patch)
            .eq("id", anti_habit_id)
            .eq("user_id", auth.user_id)
            .execute()
        )
        return res.data[0] if res.data else {"success": True}

    @router.delete("/api/anti-habits/{anti_habit_id}")
    async def delete_anti_habit(anti_habit_id: str, auth=Depends(get_auth_context)):
        if not auth:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(auth.access_token)
        db.table("anti_habit_logs").delete().eq("anti_habit_id", anti_habit_id).eq("user_id", auth.user_id).execute()
        db.table("anti_habits").delete().eq("id", anti_habit_id).eq("user_id", auth.user_id).execute()
        return {"success": True}

    @router.post("/api/anti-habits/{anti_habit_id}/toggle")
    async def toggle_anti_habit_status(
        anti_habit_id: str,
        payload: AntiHabitToggle,
        auth=Depends(get_auth_context),
    ):
        if not auth:
            raise HTTPException(status_code=401, detail="Não autenticado.")
        db = get_db_client(auth.access_token)
        date_str = payload.date[:10]

        existing_res = (
            db.table("anti_habit_logs")
            .select("*")
            .eq("user_id", auth.user_id)
            .eq("anti_habit_id", anti_habit_id)
            .eq("date", date_str)
            .execute()
        )
        rows = existing_res.data or []
        next_status: Optional[str] = payload.status

        if rows:
            primary = rows[0]
            if primary.get("status") == payload.status:
                # Toggle off -> neutral (delete all matching rows)
                for row in rows:
                    db.table("anti_habit_logs").delete().eq("id", row["id"]).eq("user_id", auth.user_id).execute()
                next_status = None
            else:
                db.table("anti_habit_logs").update({"status": payload.status}).eq("id", primary["id"]).eq("user_id", auth.user_id).execute()
                for dup in rows[1:]:
                    db.table("anti_habit_logs").delete().eq("id", dup["id"]).eq("user_id", auth.user_id).execute()
        else:
            db.table("anti_habit_logs").insert({
                "user_id": auth.user_id,
                "anti_habit_id": anti_habit_id,
                "date": date_str,
                "status": payload.status,
            }).execute()

        snapshot = get_anti_habits_snapshot(db, auth.user_id)
        unlocked = []
        if next_status == "clean":
            unlocked = evaluate_and_unlock_anti_habit_badges(
                db, auth.user_id, snapshot["antiHabits"], snapshot["logs"]
            )

        return {
            "status": next_status,
            "logs": snapshot["logs"],
            "unlockedBadges": unlocked,
        }

    return router
