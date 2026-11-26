import { useEffect, useMemo, useState } from "react";
import { addDays, format, isAfter, isToday, startOfDay, subDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Flame,
  Trophy,
  Plus,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Pencil,
  Trash2,
  Sparkles,
  CalendarDays,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAntiHabitsModal } from "@/context/AntiHabitsContext";
import {
  useAntiHabitsData,
  antiHabitsStore,
  antiHabitLogsStore,
  evaluateAntiHabitBadges,
  ANTI_HABIT_PRESETS,
  ANTI_HABIT_EMOJIS,
  ANTI_HABIT_COLORS,
  type AntiHabit,
  type AntiHabitStatus,
  type AntiHabitPreset,
} from "@/hooks/useAntiHabitsData";
import { useHabitsData } from "@/hooks/useHabitsData";
import { BADGE_DEFS } from "@/data/badges";

type FormMode = "closed" | "create" | "edit";

export function AntiHabitsModal() {
  const { isOpen, activeDate, setActiveDate, closeModal } = useAntiHabitsModal();
  const {
    antiHabits,
    getStatus,
    toggleStatusForDate,
    getUndefeatedStreak,
    getBestUndefeatedStreak,
    getLastNDaysHistory,
    getDaySummary,
    addAntiHabit,
    addPresetAntiHabit,
    updateAntiHabit,
    deleteAntiHabit,
  } = useAntiHabitsData();
  const { badges, unlockBadge } = useHabitsData();

  const [formMode, setFormMode] = useState<FormMode>("closed");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formEmoji, setFormEmoji] = useState("🛡️");
  const [formColor, setFormColor] = useState("#10b981");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setFormMode("closed");
      setEditingId(null);
      setConfirmDeleteId(null);
    }
  }, [isOpen]);

  const summary = useMemo(() => getDaySummary(activeDate), [getDaySummary, activeDate]);
  const isCurrentDay = useMemo(() => isToday(activeDate), [activeDate]);
  const canGoForward = useMemo(() => {
    const nextDay = startOfDay(addDays(activeDate, 1));
    return !isAfter(nextDay, startOfDay(new Date()));
  }, [activeDate]);

  const availablePresets = useMemo(() => {
    const existingNames = new Set(antiHabits.map((h) => h.name.trim().toLowerCase()));
    return ANTI_HABIT_PRESETS.filter(
      (preset) => !existingNames.has(preset.name.trim().toLowerCase())
    );
  }, [antiHabits]);

  const openCreateForm = () => {
    setFormMode("create");
    setEditingId(null);
    setFormName("");
    setFormEmoji("🛡️");
    setFormColor("#10b981");
  };

  const openEditForm = (item: AntiHabit) => {
    setFormMode("edit");
    setEditingId(item.id);
    setFormName(item.name);
    setFormEmoji(item.emoji);
    setFormColor(item.color);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = formName.trim();
    if (!trimmed) return;

    if (formMode === "edit" && editingId) {
      await updateAntiHabit(editingId, {
        name: trimmed,
        emoji: formEmoji,
        color: formColor,
      });
      toast.success("Regra atualizada!");
    } else {
      await addAntiHabit({
        name: trimmed,
        emoji: formEmoji,
        color: formColor,
      });
      toast.success("Nova blindagem adicionada!");
    }

    setFormMode("closed");
    setEditingId(null);
    setFormName("");
  };

  const handleAddPreset = async (preset: AntiHabitPreset) => {
    const created = await addPresetAntiHabit(preset);
    if (created) {
      toast.success(`${preset.emoji} ${preset.name} adicionado!`);
    }
  };

  const handleToggleStatus = async (itemId: string, target: AntiHabitStatus) => {
    const prevStatus = getStatus(itemId, activeDate);
    await toggleStatusForDate(itemId, activeDate, target);

    const becameClean = target === "clean" && prevStatus !== "clean";
    if (!becameClean) return;

    const latestHabits = antiHabitsStore.get();
    const latestLogs = antiHabitLogsStore.get();
    const qualifiedKeys = evaluateAntiHabitBadges(latestHabits, latestLogs);

    for (const key of qualifiedKeys) {
      const alreadyHas = badges.some((b) => b.badge_key === key && b.habit_id === null);
      if (alreadyHas) continue;
      const inserted = await unlockBadge(key, null);
      if (inserted) {
        const badgeName = BADGE_DEFS[key]?.name ?? key;
        toast.success(`Conquista desbloqueada: ${badgeName}!`);
      }
    }
  };

  const handleDelete = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    await deleteAntiHabit(id);
    setConfirmDeleteId(null);
    if (editingId === id) {
      setFormMode("closed");
      setEditingId(null);
    }
    toast.success("Anti-hábito removido.");
  };

  const headerShieldIcon = useMemo(() => {
    if (summary.relapseCount > 0) {
      return <ShieldAlert className="w-5 h-5 text-rose-400" />;
    }
    if (summary.allClean) {
      return <ShieldCheck className="w-5 h-5 text-emerald-400" />;
    }
    return <Shield className="w-5 h-5 text-emerald-400" />;
  }, [summary]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && closeModal()}>
      <DialogContent className="w-[calc(100%-1rem)] sm:w-full max-w-2xl max-h-[90dvh] overflow-y-auto p-0 border-border/60 bg-background/95 backdrop-blur-2xl rounded-2xl gap-0">
        {/* Top Header */}
        <DialogHeader
          className={cn(
            "p-4 sm:p-6 pb-4 border-b border-border/40 text-left space-y-3",
            summary.allClean && "bg-emerald-500/[0.06]",
            summary.relapseCount > 0 && "bg-rose-500/[0.05]"
          )}
        >
          <div className="flex items-start justify-between gap-3 pr-7">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border",
                  summary.relapseCount > 0
                    ? "bg-rose-500/15 border-rose-500/35"
                    : "bg-emerald-500/15 border-emerald-500/35"
                )}
              >
                {headerShieldIcon}
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-display text-base sm:text-lg tracking-tight flex items-center gap-2 flex-wrap">
                  <span>Protocolo de Blindagem</span>
                  {summary.total > 0 && (
                    <span
                      className={cn(
                        "font-mono text-[11px] px-2 py-0.5 rounded-full border font-semibold",
                        summary.allClean
                          ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                          : summary.relapseCount > 0
                            ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                            : "bg-secondary border-border/50 text-foreground"
                      )}
                    >
                      {summary.allClean
                        ? `BLINDADO · ${summary.cleanCount}/${summary.total}`
                        : `${summary.cleanCount}/${summary.total} invictos`}
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Anti-hábitos · Marque o que você NÃO fez hoje
                </DialogDescription>
              </div>
            </div>
          </div>

          {/* Date Selector & Create Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setActiveDate(subDays(activeDate, 1))}
                className="h-9 w-9 shrink-0"
                title="Dia anterior"
                aria-label="Dia anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>

              <div className="px-2.5 py-1 rounded-lg bg-surface/80 border border-border/40 text-center min-w-[138px]">
                <span className="font-display text-xs tracking-tight capitalize block">
                  {format(activeDate, "EEE, dd 'de' MMM", { locale: ptBR })}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground block">
                  {isCurrentDay ? "Hoje" : format(activeDate, "yyyy")}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={!canGoForward}
                onClick={() => setActiveDate(addDays(activeDate, 1))}
                className="h-9 w-9 shrink-0"
                title="Próximo dia"
                aria-label="Próximo dia"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>

              {!isCurrentDay && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveDate(new Date())}
                  className="h-9 px-2.5 text-xs font-mono text-emerald-400 hover:text-emerald-300 gap-1"
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  <span>Hoje</span>
                </Button>
              )}
            </div>

            <Button
              type="button"
              size="sm"
              variant={formMode !== "closed" ? "secondary" : "default"}
              onClick={() => (formMode === "closed" ? openCreateForm() : setFormMode("closed"))}
              className={cn(
                "h-9 gap-1.5 font-medium text-xs",
                formMode === "closed" && "bg-emerald-500 hover:bg-emerald-400 text-emerald-950"
              )}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{formMode === "closed" ? "Nova Blindagem" : "Fechar"}</span>
            </Button>
          </div>
        </DialogHeader>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-4">
          {/* Inline Create / Edit Form */}
          {formMode !== "closed" && (
            <form
              onSubmit={handleFormSubmit}
              className="p-4 rounded-xl border border-emerald-500/35 bg-surface/80 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                  {formMode === "edit" ? "Editar Anti-hábito" : "Novo Anti-hábito"}
                </span>
              </div>

              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Ex: Zero açúcar depois das 20h, Sem redes sociais..."
                className="h-10 bg-background/70"
                autoFocus
                maxLength={80}
              />

              <div className="space-y-1.5">
                <span className="text-[11px] font-mono text-muted-foreground block">
                  Ícone
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ANTI_HABIT_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setFormEmoji(emoji)}
                      className={cn(
                        "w-9 h-9 rounded-lg flex items-center justify-center text-base border transition-all cursor-pointer",
                        formEmoji === emoji
                          ? "bg-emerald-500/20 border-emerald-400 scale-105"
                          : "bg-background/50 border-border/40 hover:border-border"
                      )}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-muted-foreground">Cor</span>
                  <div className="flex items-center gap-1.5">
                    {ANTI_HABIT_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setFormColor(color)}
                        aria-label={`Cor ${color}`}
                        className={cn(
                          "w-6 h-6 rounded-full border-2 transition-transform cursor-pointer",
                          formColor === color
                            ? "border-white scale-110"
                            : "border-transparent opacity-70 hover:opacity-100"
                        )}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setFormMode("closed");
                      setEditingId(null);
                    }}
                    className="h-9 text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!formName.trim()}
                    className="h-9 text-xs bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"
                  >
                    {formMode === "edit" ? "Salvar" : "Criar Blindagem"}
                  </Button>
                </div>
              </div>
            </form>
          )}

          {/* Quick Presets Shelf */}
          {availablePresets.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>Atalhos táticos ASCEND (1 toque para adicionar)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availablePresets.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => void handleAddPreset(preset)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border/50 bg-surface/60 hover:bg-emerald-500/10 hover:border-emerald-500/40 text-xs text-foreground transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3 text-emerald-400" />
                    <span>{preset.emoji}</span>
                    <span>{preset.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Anti-Habits List or Empty State */}
          {antiHabits.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-border/50 bg-surface/40 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-6 h-6 text-emerald-400" />
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <p className="text-sm font-semibold text-foreground">
                  Nenhuma blindagem ativa ainda
                </p>
                <p className="text-xs text-muted-foreground">
                  Defina o que você quer eliminar da sua rotina. Use um atalho acima ou crie sua própria regra.
                </p>
              </div>
              {formMode === "closed" && (
                <Button
                  type="button"
                  size="sm"
                  onClick={openCreateForm}
                  className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold h-9"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  Criar Primeiro Anti-hábito
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {antiHabits.map((item) => {
                const status = getStatus(item.id, activeDate);
                const streak = getUndefeatedStreak(item.id, activeDate);
                const best = getBestUndefeatedStreak(item.id);
                const history7d = getLastNDaysHistory(item.id, activeDate, 7);
                const confirmingDelete = confirmDeleteId === item.id;

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors",
                      status === "clean"
                        ? "border-emerald-500/40 bg-emerald-500/[0.06]"
                        : status === "relapse"
                          ? "border-rose-500/45 bg-rose-500/[0.06]"
                          : "border-border/50 bg-surface/60"
                    )}
                  >
                    {/* Card Header Row */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 border"
                          style={{
                            backgroundColor: `${item.color}1a`,
                            borderColor: `${item.color}40`,
                          }}
                        >
                          {item.emoji}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-semibold text-sm text-foreground truncate">
                              {item.name}
                            </h4>
                          </div>

                          <div className="flex items-center gap-2.5 text-[11px] font-mono text-muted-foreground mt-0.5 flex-wrap">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 font-semibold",
                                streak > 0 ? "text-emerald-400" : "text-muted-foreground"
                              )}
                            >
                              <Flame className="w-3 h-3" />
                              {streak}d invicto
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Trophy className="w-3 h-3 text-amber-400/80" />
                              Recorde: {best}d
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => openEditForm(item)}
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          title="Editar regra"
                          aria-label="Editar regra"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant={confirmingDelete ? "destructive" : "ghost"}
                          size={confirmingDelete ? "sm" : "icon"}
                          onClick={() => void handleDelete(item.id)}
                          className={cn(
                            confirmingDelete
                              ? "h-8 px-2 text-[11px] font-mono"
                              : "h-8 w-8 text-muted-foreground hover:text-rose-400"
                          )}
                          title={confirmingDelete ? "Confirmar exclusão" : "Excluir regra"}
                          aria-label={confirmingDelete ? "Confirmar exclusão" : "Excluir regra"}
                        >
                          {confirmingDelete ? (
                            <span>Confirmar</span>
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* 3-State Action Controls */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(item.id, "clean")}
                        className={cn(
                          "flex-1 min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]",
                          status === "clean"
                            ? "bg-emerald-500 border-emerald-400 text-emerald-950 font-semibold shadow-sm"
                            : "bg-background/60 border-border/60 text-foreground hover:border-emerald-500/50 hover:bg-emerald-500/10"
                        )}
                      >
                        <Check className="w-4 h-4 shrink-0" />
                        <span>{status === "clean" ? "Invicto hoje ✓" : "Não fiz · Invicto"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(item.id, "relapse")}
                        className={cn(
                          "min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98]",
                          status === "relapse"
                            ? "bg-rose-500 border-rose-400 text-white font-semibold shadow-sm"
                            : "bg-background/50 border-border/50 text-muted-foreground hover:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
                        )}
                      >
                        <X className="w-4 h-4 shrink-0" />
                        <span>Recaí</span>
                      </button>
                    </div>

                    {/* 7-Day Mini History Bar */}
                    <div className="pt-1 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
                        <span>Últimos 7 dias</span>
                        <span>
                          {status === "clean"
                            ? "Dia blindado"
                            : status === "relapse"
                              ? "Recaída registrada"
                              : "Aguardando fechamento"}
                        </span>
                      </div>

                      <div className="grid grid-cols-7 gap-1">
                        {history7d.map((cell) => {
                          const isSelected = cell.dateStr === format(activeDate, "yyyy-MM-dd");
                          return (
                            <button
                              key={cell.dateStr}
                              type="button"
                              onClick={() => setActiveDate(cell.date)}
                              title={`${format(cell.date, "dd/MM")} · ${
                                cell.status === "clean"
                                  ? "Invicto"
                                  : cell.status === "relapse"
                                    ? "Recaída"
                                    : "Neutro"
                              }`}
                              className={cn(
                                "h-8 rounded-lg border flex flex-col items-center justify-center text-[10px] font-mono transition-colors cursor-pointer",
                                cell.status === "clean"
                                  ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                                  : cell.status === "relapse"
                                    ? "bg-rose-500/20 border-rose-500/45 text-rose-300"
                                    : "bg-background/40 border-border/35 text-muted-foreground hover:border-border",
                                isSelected && "ring-1 ring-white/60"
                              )}
                            >
                              <span className="leading-none">{cell.shortLabel}</span>
                              <span className="text-[9px] opacity-80 leading-none mt-0.5">
                                {cell.status === "clean"
                                  ? "✓"
                                  : cell.status === "relapse"
                                    ? "✕"
                                    : format(cell.date, "dd")}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer Reassurance */}
          <div className="pt-2 border-t border-border/30 flex items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
            <span>Independente do % do Wojak · Sem travar sua Aura Máxima matinal.</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
