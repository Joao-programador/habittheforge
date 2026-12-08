import { useState, useEffect } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatFullDatePt,
  formatSectionHeading,
  formatShortDatePt,
  toDateStr,
} from "@/lib/readingMetrics";
import type { BookMetrics, ReadingInputMode } from "@/types/reading";

interface ReadingHeroCardProps {
  metrics: BookMetrics;
  inputMode: ReadingInputMode;
  onChangeInputMode: (mode: ReadingInputMode) => void;
  onRegisterSession: (params: {
    date: string;
    pagesRead: number;
    note: string;
  }) => BookMetrics | null;
}

export function ReadingHeroCard({
  metrics,
  inputMode,
  onChangeInputMode,
  onRegisterSession,
}: ReadingHeroCardProps) {
  const [pagesInput, setPagesInput] = useState("");
  const [dateInput, setDateInput] = useState(() => toDateStr());
  const [showNote, setShowNote] = useState(false);
  const [noteInput, setNoteInput] = useState("");
  const [formError, setFormError] = useState("");

  const b = metrics.book;

  useEffect(() => {
    setFormError("");
  }, [b.id, inputMode]);

  let countdownText = "";
  let countdownTone = "text-primary";
  if (metrics.remainingPages === 0) {
    countdownText = "Obra concluída";
    countdownTone = "text-emerald-400";
  } else if (metrics.isPastDeadline) {
    const late = Math.abs(metrics.daysRemainingRaw) + 1;
    countdownText = `${late} ${late === 1 ? "dia" : "dias"} após o prazo`;
    countdownTone = "text-destructive";
  } else {
    countdownText = `${metrics.daysRemaining} ${
      metrics.daysRemaining === 1 ? "dia restante" : "dias restantes"
    } até ${formatShortDatePt(b.targetDate)}`;
  }

  let chapterHint = "";
  if (metrics.currentSection.avgPagesPerChapter > 0) {
    const estCaps = Math.max(
      1,
      Math.round(metrics.remainingForToday / metrics.currentSection.avgPagesPerChapter)
    );
    chapterHint = ` (~${estCaps} ${estCaps === 1 ? "capítulo" : "capítulos"})`;
  } else if (!metrics.targetSectionToday.isFallback) {
    chapterHint = ` (${formatSectionHeading(metrics.targetSectionToday)})`;
  }

  let goalKicker = "Meta de hoje";
  let goalPrimary = `p. ${metrics.todayTargetPage}`;
  let goalDelta =
    metrics.pagesReadToday > 0
      ? `(faltam ${metrics.remainingForToday} págs)`
      : `(+${metrics.remainingForToday} págs)`;
  let goalDeltaTone = "text-muted-foreground";
  let goalSubtext =
    metrics.pagesReadToday > 0
      ? `Você já leu ${metrics.pagesReadToday} páginas hoje (parou na p. ${metrics.currentPage}). Vá até a p. ${metrics.todayTargetPage}${chapterHint} para fechar o dia.`
      : `Leia da p. ${metrics.nextPageToRead} até a p. ${metrics.todayTargetPage}${chapterHint} para garantir ${formatShortDatePt(
          b.targetDate
        )}.`;
  let showQuickGoal = true;

  if (metrics.remainingPages === 0) {
    goalKicker = "Leitura encerrada";
    goalPrimary = `p. ${b.lastPage}`;
    goalDelta = `${metrics.totalReadingPages} págs · 100%`;
    goalDeltaTone = "text-emerald-400";
    goalSubtext = `Você concluiu toda a leitura de ${b.title}.`;
    showQuickGoal = false;
  } else if (metrics.remainingForToday === 0) {
    goalKicker = "Meta de hoje cumprida";
    goalPrimary = `p. ${metrics.currentPage}`;
    goalDelta =
      metrics.extraToday > 0
        ? `(+${metrics.extraToday} de folga hoje)`
        : `(${metrics.pagesReadToday} págs hoje)`;
    goalDeltaTone = "text-emerald-400";
    goalSubtext = `Amanhã o ritmo necessário é de ${metrics.neededPace} páginas por dia (a partir da p. ${metrics.nextPageToRead}).`;
    showQuickGoal = false;
  }

  let balanceDotClass = "bg-amber-400";
  let balanceText = "No ritmo exato do prazo";
  let balanceTextTone = "text-foreground";
  if (metrics.remainingPages === 0) {
    balanceDotClass = "bg-emerald-400";
    balanceText = "Concluído";
    balanceTextTone = "text-emerald-400";
  } else if (metrics.scheduleDiff > 0) {
    balanceDotClass = "bg-emerald-400";
    balanceText = `+${metrics.scheduleDiff} págs de margem`;
    balanceTextTone = "text-emerald-400";
  } else if (metrics.scheduleDiff < 0) {
    const deficit = Math.abs(metrics.scheduleDiff);
    const dailyStep = Math.ceil(metrics.totalReadingPages / metrics.totalDays);
    const isAccumulatedDelay =
      metrics.pagesReadAtMorning < Math.max(0, metrics.idealPagesReadToday - dailyStep);
    balanceDotClass = isAccumulatedDelay ? "bg-rose-400" : "bg-amber-400";
    balanceText = isAccumulatedDelay
      ? `${deficit} págs atrás do cronograma`
      : `Faltam ${deficit} págs para o ritmo de hoje`;
    balanceTextTone = isAccumulatedDelay ? "text-rose-400" : "text-foreground";
  }

  let projectionLabel = `Alvo: ${formatShortDatePt(b.targetDate)}`;
  let projectionSub = `Ritmo base de ${metrics.neededPace} págs/dia`;
  let projectionSubTone = "text-muted-foreground";

  if (metrics.remainingPages === 0) {
    projectionLabel = `Finalizado em ${formatShortDatePt(
      metrics.projectedEndDate || metrics.todayStr
    )}`;
    projectionSub =
      metrics.daysDeltaVsTarget >= 0
        ? "Dentro do prazo definido"
        : `${Math.abs(metrics.daysDeltaVsTarget)} dias após a meta inicial`;
    projectionSubTone = "text-emerald-400";
  } else if (metrics.projectedEndDate) {
    projectionLabel = formatShortDatePt(metrics.projectedEndDate);
    if (metrics.daysDeltaVsTarget > 0) {
      projectionSub = `${metrics.daysDeltaVsTarget} ${
        metrics.daysDeltaVsTarget === 1 ? "dia" : "dias"
      } antes do prazo (${metrics.avgPace.toFixed(1)} págs/dia)`;
      projectionSubTone = "text-emerald-400";
    } else if (metrics.daysDeltaVsTarget === 0) {
      projectionSub = `Exatamente no prazo (${metrics.avgPace.toFixed(1)} págs/dia)`;
      projectionSubTone = "text-amber-400";
    } else {
      const late = Math.abs(metrics.daysDeltaVsTarget);
      projectionSub = `${late} ${late === 1 ? "dia" : "dias"} após o prazo (${metrics.avgPace.toFixed(
        1
      )} págs/dia)`;
      projectionSubTone = "text-rose-400";
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const rawVal = parseInt(pagesInput, 10);
    if (isNaN(rawVal) || rawVal <= 0) {
      setFormError("Informe um número de páginas válido.");
      return;
    }

    let pagesRead = 0;
    if (inputMode === "page") {
      if (rawVal > b.lastPage) {
        setFormError(`A leitura está configurada até a página ${b.lastPage}.`);
        return;
      }
      if (rawVal < b.firstPage) {
        setFormError(`A leitura está configurada a partir da página ${b.firstPage}.`);
        return;
      }
      if (rawVal <= metrics.currentPage) {
        setFormError(
          `Você já registrou até a página ${metrics.currentPage}. Informe uma página adiante ou troque para "+ Páginas lidas".`
        );
        return;
      }
      pagesRead = rawVal - metrics.currentPage;
    } else {
      if (metrics.remainingPages === 0) {
        setFormError("Você já completou todas as páginas deste livro.");
        return;
      }
      pagesRead = Math.min(rawVal, metrics.remainingPages);
    }

    const updatedMetrics = onRegisterSession({
      date: dateInput || toDateStr(),
      pagesRead,
      note: noteInput.trim(),
    });

    setPagesInput("");
    setNoteInput("");
    setShowNote(false);

    if (!updatedMetrics) return;
    if (updatedMetrics.remainingPages === 0) {
      toast.success(`Leitura concluída! Você terminou ${b.title}.`);
    } else if (updatedMetrics.remainingForToday === 0 && metrics.remainingForToday > 0) {
      toast.success(
        `+${pagesRead} páginas registradas (p. ${updatedMetrics.currentPage}). Meta de hoje cumprida!`
      );
    } else {
      toast(`+${pagesRead} páginas registradas (parou na p. ${updatedMetrics.currentPage}).`);
    }
  };

  return (
    <section className="surface-card p-5 sm:p-7 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border/40">
        <span className="text-xs uppercase tracking-[0.16em] text-muted-foreground font-mono">
          {formatFullDatePt(metrics.todayStr)}
        </span>
        <span className={cn("text-xs uppercase tracking-[0.14em] tabular-nums font-semibold font-mono", countdownTone)}>
          {countdownText}
        </span>
      </div>

      {/* Métricas de Decisão */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 sm:gap-6 py-1 items-center">
        <div className="sm:col-span-7 space-y-2">
          <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground font-mono">
            {goalKicker}
          </p>
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="font-display text-4xl sm:text-5xl font-bold tabular-nums leading-none text-foreground">
              {goalPrimary}
            </span>
            <span className={cn("text-sm font-medium tabular-nums", goalDeltaTone)}>
              {goalDelta}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {goalSubtext}
          </p>
        </div>

        <div className="sm:col-span-5 sm:border-l sm:border-border/40 sm:pl-6 flex flex-col gap-3.5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground font-mono">
              Posição no cronograma
            </p>
            <div className="mt-1 flex items-center gap-2">
              <span className={cn("w-2 h-2 rounded-full shrink-0", balanceDotClass)} />
              <span className={cn("text-sm font-medium tabular-nums", balanceTextTone)}>
                {balanceText}
              </span>
            </div>
          </div>

          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground font-mono">
              Previsão de término
            </p>
            <p className="text-sm font-medium mt-0.5 tabular-nums text-foreground">
              {projectionLabel}
            </p>
            <p className={cn("text-xs mt-0.5", projectionSubTone)}>{projectionSub}</p>
          </div>
        </div>
      </div>

      {/* Formulário de Registro */}
      <div className="pt-5 border-t border-border/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg p-0.5 border border-border/50 bg-background/70 text-xs">
            <button
              type="button"
              onClick={() => onChangeInputMode("page")}
              className={cn(
                "px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer",
                inputMode === "page"
                  ? "bg-surface text-foreground shadow-sm border border-border/40"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Parei na página
            </button>
            <button
              type="button"
              onClick={() => onChangeInputMode("delta")}
              className={cn(
                "px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer",
                inputMode === "delta"
                  ? "bg-surface text-foreground shadow-sm border border-border/40"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              + Páginas lidas
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <label htmlFor="reading-input-date" className="uppercase tracking-[0.12em] font-mono text-[11px]">
              Data
            </label>
            <input
              id="reading-input-date"
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="rounded-md px-2 py-1 text-xs tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <input
                type="number"
                inputMode="numeric"
                min={inputMode === "page" ? b.firstPage : 1}
                max={inputMode === "page" ? b.lastPage : Math.max(1, metrics.remainingPages)}
                value={pagesInput}
                onChange={(e) => {
                  setPagesInput(e.target.value);
                  if (formError) setFormError("");
                }}
                placeholder={
                  inputMode === "page"
                    ? metrics.remainingPages > 0
                      ? `Ex: ${metrics.todayTargetPage}`
                      : `${b.lastPage}`
                    : metrics.remainingForToday > 0
                      ? `Ex: ${metrics.remainingForToday}`
                      : "Ex: 20"
                }
                aria-label="Número de páginas"
                className="w-full rounded-lg px-4 py-3 pr-24 text-base sm:text-lg font-medium tabular-nums bg-background border border-border/60 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs tabular-nums font-mono text-muted-foreground">
                {inputMode === "page" ? `até p. ${b.lastPage}` : "págs lidas"}
              </span>
            </div>

            <Button
              type="submit"
              className="min-h-[48px] px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold tracking-wide whitespace-nowrap"
            >
              Registrar leitura
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowNote((prev) => !prev)}
              className="text-xs flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{showNote ? "Ocultar nota de margem" : "Adicionar nota de margem"}</span>
            </button>

            {showQuickGoal && (
              <button
                type="button"
                onClick={() => {
                  const val =
                    inputMode === "page" ? metrics.todayTargetPage : metrics.remainingForToday;
                  setPagesInput(String(val));
                  setFormError("");
                }}
                className="text-xs tabular-nums underline underline-offset-4 text-primary hover:opacity-80 transition-opacity cursor-pointer"
              >
                Preencher meta de hoje
              </button>
            )}
          </div>

          {showNote && (
            <div className="pt-1">
              <input
                type="text"
                maxLength={180}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Uma impressão, capítulo marcante ou trecho (opcional)..."
                autoFocus
                className="w-full rounded-lg px-3.5 py-2.5 text-base sm:text-sm font-serif italic bg-background border border-border/60 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          )}

          {formError && <p className="text-xs font-medium text-rose-400">{formError}</p>}
        </form>
      </div>
    </section>
  );
}
