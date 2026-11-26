import { useMemo } from "react";
import { Shield, ShieldCheck, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAntiHabitsData } from "@/hooks/useAntiHabitsData";
import { useAntiHabitsModal } from "@/context/AntiHabitsContext";

interface AntiHabitsHeaderButtonProps {
  variant: "mobile" | "desktop";
}

export function AntiHabitsHeaderButton({ variant }: AntiHabitsHeaderButtonProps) {
  const { getDaySummary } = useAntiHabitsData();
  const { openModal } = useAntiHabitsModal();

  const summary = useMemo(() => getDaySummary(new Date()), [getDaySummary]);

  const icon =
    summary.relapseCount > 0 ? (
      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
    ) : summary.allClean ? (
      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
    ) : (
      <Shield className="w-3.5 h-3.5 shrink-0" />
    );

  const toneClass =
    summary.relapseCount > 0
      ? "bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/20"
      : summary.allClean
        ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300 hover:bg-emerald-500/25"
        : "bg-surface/80 border-border/50 text-muted-foreground hover:text-foreground hover:border-emerald-500/40";

  if (variant === "mobile") {
    return (
      <button
        type="button"
        onClick={() => openModal(new Date())}
        title="Protocolo de Blindagem (Anti-hábitos)"
        aria-label="Abrir Anti-hábitos"
        className={cn(
          "min-h-[32px] px-2.5 rounded-full border inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold transition-colors cursor-pointer active:scale-95",
          toneClass
        )}
      >
        {icon}
        <span>
          {summary.total === 0
            ? "Blindar"
            : `${summary.cleanCount}/${summary.total}`}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openModal(new Date())}
      title="Protocolo de Blindagem (Anti-hábitos)"
      className={cn(
        "h-8 px-3 rounded-lg border inline-flex items-center gap-2 text-xs font-mono transition-colors cursor-pointer",
        toneClass
      )}
    >
      {icon}
      <span className="font-medium text-foreground">Anti-hábitos</span>
      <span className="px-1.5 py-0.5 rounded bg-background/60 text-[11px] font-semibold">
        {summary.total === 0
          ? "Novo"
          : `${summary.cleanCount}/${summary.total} invictos`}
      </span>
    </button>
  );
}
