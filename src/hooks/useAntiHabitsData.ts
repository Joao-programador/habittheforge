import { useCallback, useMemo } from "react";
import { differenceInCalendarDays, format, parseISO, subDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { createCloudStore } from "@/lib/cloudStore";

export type AntiHabitStatus = "clean" | "relapse";

export interface AntiHabit {
  id: string;
  name: string;
  emoji: string;
  color: string;
  position: number;
  created_at: string;
}

export interface AntiHabitLog {
  id: string;
  anti_habit_id: string;
  date: string; // YYYY-MM-DD
  status: AntiHabitStatus;
  created_at: string;
}

export interface AntiHabitPreset {
  name: string;
  emoji: string;
  color: string;
}

export interface AntiHabitDayCell {
  date: Date;
  dateStr: string;
  shortLabel: string;
  status: AntiHabitStatus | null;
  isToday: boolean;
}

export interface AntiHabitDaySummary {
  total: number;
  cleanCount: number;
  relapseCount: number;
  neutralCount: number;
  allClean: boolean;
}

export const ANTI_HABIT_PRESETS: AntiHabitPreset[] = [
  { name: "Zero Doomscrolling / Reels", emoji: "📵", color: "#10b981" },
  { name: "Zero Açúcar / Ultraprocessados", emoji: "🍬", color: "#f59e0b" },
  { name: "Zero Soneca (Snooze)", emoji: "⏰", color: "#06b6d4" },
  { name: "Zero Dopamina Barata", emoji: "🚫", color: "#ef4444" },
  { name: "Zero Pornografia", emoji: "🛡️", color: "#8b5cf6" },
];

export const ANTI_HABIT_EMOJIS = [
  "🛡️", "📵", "🚫", "🍬", "⏰", "🍔", "🎮", "🚬", "🍺", "☕", "💸", "⚡",
];

export const ANTI_HABIT_COLORS = [
  "#10b981",
  "#06b6d4",
  "#8b5cf6",
  "#f59e0b",
  "#ef4444",
  "#ec4899",
];

function mapAntiHabit(r: Record<string, unknown>): AntiHabit {
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    emoji: String(r.emoji ?? "🛡️"),
    color: String(r.color ?? "#10b981"),
    position: Number(r.position ?? 0),
    created_at: String(r.created_at ?? new Date().toISOString()),
  };
}

function mapAntiHabitLog(r: Record<string, unknown>): AntiHabitLog {
  const raw = String(r.status ?? "clean");
  const status: AntiHabitStatus = raw === "relapse" ? "relapse" : "clean";
  return {
    id: String(r.id ?? ""),
    anti_habit_id: String(r.anti_habit_id ?? ""),
    date: String(r.date ?? "").slice(0, 10),
    status,
    created_at: String(r.created_at ?? new Date().toISOString()),
  };
}

export const antiHabitsStore = createCloudStore<AntiHabit>(
  "anti_habits",
  mapAntiHabit,
  { column: "position", ascending: true },
  (a, b) => a.position - b.position || (a.created_at > b.created_at ? 1 : -1)
);

export const antiHabitLogsStore = createCloudStore<AntiHabitLog>(
  "anti_habit_logs",
  mapAntiHabitLog,
  { column: "date", ascending: false },
  (a, b) => (a.date < b.date ? 1 : -1)
);

export function toAntiHabitDateKey(date: Date | string): string {
  return typeof date === "string" ? date.slice(0, 10) : format(date, "yyyy-MM-dd");
}

function buildStatusMap(logs: AntiHabitLog[], antiHabitId: string): Map<string, AntiHabitStatus> {
  const map = new Map<string, AntiHabitStatus>();
  for (const log of logs) {
    if (log.anti_habit_id !== antiHabitId) continue;
    if (!map.has(log.date)) {
      map.set(log.date, log.status);
    }
  }
  return map;
}

export function computeUndefeatedStreak(
  logs: AntiHabitLog[],
  antiHabitId: string,
  refDate: Date = new Date()
): number {
  const statusMap = buildStatusMap(logs, antiHabitId);
  const todayStr = format(refDate, "yyyy-MM-dd");
  const todayStatus = statusMap.get(todayStr) ?? null;

  if (todayStatus === "relapse") return 0;

  let cursor = todayStatus === "clean" ? refDate : subDays(refDate, 1);
  let streak = 0;

  while (true) {
    const key = format(cursor, "yyyy-MM-dd");
    const st = statusMap.get(key);
    if (st !== "clean") break;
    streak += 1;
    cursor = subDays(cursor, 1);
  }

  return streak;
}

export function computeBestUndefeatedStreak(logs: AntiHabitLog[], antiHabitId: string): number {
  const cleanDates = Array.from(
    new Set(
      logs
        .filter((l) => l.anti_habit_id === antiHabitId && l.status === "clean")
        .map((l) => l.date)
    )
  ).sort();

  if (cleanDates.length === 0) return 0;

  let best = 1;
  let current = 1;

  for (let i = 1; i < cleanDates.length; i += 1) {
    const diff = differenceInCalendarDays(parseISO(cleanDates[i]), parseISO(cleanDates[i - 1]));
    if (diff === 1) {
      current += 1;
      if (current > best) best = current;
    } else if (diff > 1) {
      current = 1;
    }
  }

  return best;
}

export function evaluateAntiHabitBadges(
  antiHabits: AntiHabit[],
  logs: AntiHabitLog[]
): string[] {
  const unlocked: string[] = [];
  const hasAnyClean = logs.some((l) => l.status === "clean");
  if (hasAnyClean) unlocked.push("anti_first_win");

  const activeIds = new Set(antiHabits.map((a) => a.id));
  const idsToCheck = new Set<string>([
    ...Array.from(activeIds),
    ...logs.map((l) => l.anti_habit_id),
  ]);

  let maxBest = 0;
  for (const id of idsToCheck) {
    const b = computeBestUndefeatedStreak(logs, id);
    if (b > maxBest) maxBest = b;
  }

  if (maxBest >= 7) unlocked.push("anti_streak_7");
  if (maxBest >= 30) unlocked.push("anti_streak_30");

  return unlocked;
}

export function useAntiHabitsData() {
  const antiHabits = antiHabitsStore.useItems();
  const logs = antiHabitLogsStore.useItems();
  const loading = !antiHabitsStore.loaded() || !antiHabitLogsStore.loaded();

  const logIndex = useMemo(() => {
    const byHabitAndDate = new Map<string, AntiHabitLog>();
    for (const log of logs) {
      const key = `${log.anti_habit_id}::${log.date}`;
      if (!byHabitAndDate.has(key)) {
        byHabitAndDate.set(key, log);
      }
    }
    return byHabitAndDate;
  }, [logs]);

  const getStatus = useCallback(
    (antiHabitId: string, date: Date | string): AntiHabitStatus | null => {
      const dateStr = toAntiHabitDateKey(date);
      return logIndex.get(`${antiHabitId}::${dateStr}`)?.status ?? null;
    },
    [logIndex]
  );

  const setStatusForDate = useCallback(
    async (
      antiHabitId: string,
      date: Date | string,
      nextStatus: AntiHabitStatus | null
    ) => {
      const dateStr = toAntiHabitDateKey(date);
      const matching = antiHabitLogsStore
        .get()
        .filter((l) => l.anti_habit_id === antiHabitId && l.date === dateStr);

      if (nextStatus === null) {
        await Promise.all(matching.map((m) => antiHabitLogsStore.remove(m.id)));
        return;
      }

      if (matching.length > 0) {
        const [primary, ...duplicates] = matching;
        if (primary.status !== nextStatus) {
          await antiHabitLogsStore.update(
            primary.id,
            { status: nextStatus },
            { status: nextStatus }
          );
        }
        if (duplicates.length > 0) {
          await Promise.all(duplicates.map((d) => antiHabitLogsStore.remove(d.id)));
        }
        return;
      }

      await antiHabitLogsStore.insert({
        anti_habit_id: antiHabitId,
        date: dateStr,
        status: nextStatus,
      });
    },
    []
  );

  const toggleStatusForDate = useCallback(
    async (
      antiHabitId: string,
      date: Date | string,
      targetStatus: AntiHabitStatus
    ) => {
      const current = getStatus(antiHabitId, date);
      const next = current === targetStatus ? null : targetStatus;
      await setStatusForDate(antiHabitId, date, next);
    },
    [getStatus, setStatusForDate]
  );

  const getUndefeatedStreak = useCallback(
    (antiHabitId: string, refDate: Date = new Date()): number => {
      return computeUndefeatedStreak(logs, antiHabitId, refDate);
    },
    [logs]
  );

  const getBestUndefeatedStreak = useCallback(
    (antiHabitId: string): number => {
      return computeBestUndefeatedStreak(logs, antiHabitId);
    },
    [logs]
  );

  const getLastNDaysHistory = useCallback(
    (antiHabitId: string, endDate: Date = new Date(), days = 7): AntiHabitDayCell[] => {
      const todayKey = format(new Date(), "yyyy-MM-dd");
      const cells: AntiHabitDayCell[] = [];
      for (let offset = days - 1; offset >= 0; offset -= 1) {
        const d = subDays(endDate, offset);
        const dateStr = format(d, "yyyy-MM-dd");
        const dayLetter = format(d, "EEEEE", { locale: ptBR }).toUpperCase();
        cells.push({
          date: d,
          dateStr,
          shortLabel: dayLetter,
          status: getStatus(antiHabitId, dateStr),
          isToday: dateStr === todayKey,
        });
      }
      return cells;
    },
    [getStatus]
  );

  const getDaySummary = useCallback(
    (date: Date | string = new Date()): AntiHabitDaySummary => {
      const total = antiHabits.length;
      if (total === 0) {
        return {
          total: 0,
          cleanCount: 0,
          relapseCount: 0,
          neutralCount: 0,
          allClean: false,
        };
      }
      let cleanCount = 0;
      let relapseCount = 0;
      for (const item of antiHabits) {
        const st = getStatus(item.id, date);
        if (st === "clean") cleanCount += 1;
        else if (st === "relapse") relapseCount += 1;
      }
      const neutralCount = Math.max(0, total - cleanCount - relapseCount);
      return {
        total,
        cleanCount,
        relapseCount,
        neutralCount,
        allClean: cleanCount === total,
      };
    },
    [antiHabits, getStatus]
  );

  const addAntiHabit = useCallback(
    async (data: { name: string; emoji?: string; color?: string }) => {
      const trimmed = data.name.trim();
      if (!trimmed) return null;
      const current = antiHabitsStore.get();
      const maxPos = current.reduce((acc, item) => Math.max(acc, item.position), -1);
      return antiHabitsStore.insert({
        name: trimmed,
        emoji: data.emoji || "🛡️",
        color: data.color || "#10b981",
        position: maxPos + 1,
      });
    },
    []
  );

  const addPresetAntiHabit = useCallback(
    async (preset: AntiHabitPreset) => {
      const normalized = preset.name.trim().toLowerCase();
      const alreadyExists = antiHabitsStore
        .get()
        .some((item) => item.name.trim().toLowerCase() === normalized);
      if (alreadyExists) return null;
      return addAntiHabit(preset);
    },
    [addAntiHabit]
  );

  const updateAntiHabit = useCallback(
    async (
      id: string,
      patch: { name?: string; emoji?: string; color?: string }
    ) => {
      const dbPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) dbPatch.name = patch.name.trim();
      if (patch.emoji !== undefined) dbPatch.emoji = patch.emoji;
      if (patch.color !== undefined) dbPatch.color = patch.color;
      if (Object.keys(dbPatch).length === 0) return;
      await antiHabitsStore.update(id, dbPatch, dbPatch as Partial<AntiHabit>);
    },
    []
  );

  const deleteAntiHabit = useCallback(async (id: string) => {
    const relatedLogs = antiHabitLogsStore.get().filter((l) => l.anti_habit_id === id);
    await Promise.all(relatedLogs.map((l) => antiHabitLogsStore.remove(l.id)));
    await antiHabitsStore.remove(id);
  }, []);

  return {
    antiHabits,
    logs,
    loading,
    getStatus,
    setStatusForDate,
    toggleStatusForDate,
    getUndefeatedStreak,
    getBestUndefeatedStreak,
    getLastNDaysHistory,
    getDaySummary,
    addAntiHabit,
    addPresetAntiHabit,
    updateAntiHabit,
    deleteAntiHabit,
  };
}
