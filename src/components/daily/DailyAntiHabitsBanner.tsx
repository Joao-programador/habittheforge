import { useMemo } from "react";
import { Shield, ShieldCheck, ShieldAlert, ChevronRight, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAntiHabitsData } from "@/hooks/useAntiHabitsData";
import { useAntiHabitsModal } from "@/context/AntiHabitsContext";

interface DailyAntiHabitsBannerProps {
  selectedDate: Date;
}

export function DailyAntiHabitsBanner({ selectedDate }: DailyAntiHabitsBannerProps) {
  const { antiHabits, getDaySummary, getStatus } = useAntiHabitsData();
  const { openModal } = useAntiHabitsModal();

  const summary = useMemo(
    () => getDaySummary(selectedDate),
    [getDaySummary, selectedDate]
  );

  return (
    <button
      type="button"
      onClick={() => openModal(selectedDate)}
      className={cn(
        "w-full surface-card p-3.5 sm:p-4 flex items-center justify-between gap-3 text-left transition-all cursor-pointer group hover:border-emerald-500/45 active:scale-[0.99]",
        summary.allClean && "border-emerald-500/40 bg-emerald-500/[0.05]",
        summary.relapseCount > 0 && "border-rose-500/40 bg-rose-500/[0.04]"
      )}
    >
      <span className="flex items-center gap-3 min-w-0">
        <span
          className={cn(
            "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors",
            summary.relapseCount > 0
              ? "bg-rose-500/15 border-rose-500/35 text-rose-400"
              : summary.allClean
                ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-400"
                : "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
          )}
        >
          {summary.relapseCount > 0 ? (
            <ShieldAlert className="w-5 h-5" />
          ) : summary.allClean ? (
            <ShieldCheck className="w-5 h-5" />
          ) : (
            <Shield className="w-5 h-5" />
          )}
        </span>

        <span className="block min-w-0">
          <span className="flex items-center gap-2 flex-wrap">
            <span className="font-display text-sm tracking-tight text-foreground">
              Anti-hábitos
            </span>
            <span
              className={cn(
                "font-mono text-[11px] px-2 py-0.5 rounded-md border font-semibold",
                summary.total === 0
                  ? "bg-secondary/70 border-border/40 text-muted-foreground"
                  : summary.allClean
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : summary.relapseCount > 0
                      ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                      : "bg-secondary border-border/50 text-foreground"
              )}
            >
              {summary.total === 0
                ? "Sem regras"
                : `${summary.cleanCount}/${summary.total} invictos`}
            </span>
          </span>

          <span className="block text-xs text-muted-foreground mt-0.5 truncate">
            {summary.total === 0 ? (
              "Toque para blindar seus impulsos com 1 clique"
            ) : (
              <span className="inline-flex items-center gap-1.5 flex-wrap">
                {antiHabits.slice(0, 4).map((item) => {
                  const st = getStatus(item.id, selectedDate);
                  return (
                    <span
                      key={item.id}
                      className={cn(
                        "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] border",
                        st === "clean"
                          ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                          : st === "relapse"
                            ? "bg-rose-500/15 border-rose-500/35 text-rose-300"
                            : "bg-background/50 border-border/40 text-muted-foreground"
                      )}
                    >
                      <span>{item.emoji}</span>
                      <span className="max-w-[95px] truncate hidden sm:inline">
                        {item.name}
                      </span>
                    </span>
                  );
                })}
                {antiHabits.length > 4 && (
                  <span className="text-[11px] font-mono text-muted-foreground">
                    +{antiHabits.length - 4}
                  </span>
                )}
              </span>
            )}
          </span>
        </span>
      </span>

      <span className="flex items-center gap-1 text-xs font-mono text-emerald-400 shrink-0 group-hover:translate-x-0.5 transition-transform">
        {summary.total === 0 ? (
          <>
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Configurar</span>
          </>
        ) : (
          <>
            <span className="hidden sm:inline">Abrir</span>
            <ChevronRight className="w-4 h-4" />
          </>
        )}
      </span>
    </button>
  );
}
