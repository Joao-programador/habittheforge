import { useMemo } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  addDays,
  diffDays,
  formatSectionHeading,
  formatShortDatePt,
  findSectionForPage,
  parseDateStr,
} from "@/lib/readingMetrics";
import type { BookMetrics, ReadingTab } from "@/types/reading";

interface ReadingTabsSectionProps {
  metrics: BookMetrics;
  activeTab: ReadingTab;
  onChangeTab: (tab: ReadingTab) => void;
  onScanToc: () => void;
  onRemoveSession: (sessionId: string) => void;
}

export function ReadingTabsSection({
  metrics,
  activeTab,
  onChangeTab,
  onScanToc,
  onRemoveSession,
}: ReadingTabsSectionProps) {
  const realTocCount = useMemo(
    () => metrics.sections.filter((s) => !s.isFallback).length,
    [metrics.sections]
  );

  const completedTocCount = useMemo(
    () =>
      metrics.sections.filter(
        (sec) => metrics.pagesReadTotal > 0 && metrics.currentPage >= sec.endPage
      ).length,
    [metrics.sections, metrics.pagesReadTotal, metrics.currentPage]
  );

  // Dados do Gráfico SVG de Trajetória
  const chartData = useMemo(() => {
    const W = 640;
    const H = 220;
    const pad = { top: 18, right: 20, bottom: 32, left: 48 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const totalDays = metrics.totalDays;
    const totalPages = metrics.totalReadingPages;

    const xForDay = (dayIdx: number) =>
      totalDays <= 1 ? pad.left + plotW : pad.left + (dayIdx / (totalDays - 1)) * plotW;

    const yForRead = (pagesRead: number) =>
      pad.top + plotH - (Math.min(totalPages, Math.max(0, pagesRead)) / totalPages) * plotH;

    const yLines = [0, 0.25, 0.5, 0.75, 1].map((r) => {
      const readVal = Math.round(totalPages * r);
      const bookPageVal =
        r === 0 ? metrics.book.firstPage : Math.min(metrics.book.lastPage, metrics.basePage + readVal);
      return {
        ratio: r,
        y: yForRead(readVal),
        label: `p.${bookPageVal}`,
      };
    });

    const midDay = Math.floor((totalDays - 1) / 2);
    const indices = totalDays <= 2 ? [0, totalDays - 1] : [0, midDay, totalDays - 1];
    const xLabels = indices.map((idx) => ({
      x: xForDay(idx),
      label: formatShortDatePt(addDays(metrics.book.startDate, idx)),
      anchor: (idx === 0 ? "start" : idx === totalDays - 1 ? "end" : "middle") as
        | "start"
        | "middle"
        | "end",
    }));

    const idealPath = `M ${xForDay(0)} ${yForRead(0)} L ${xForDay(totalDays - 1)} ${yForRead(totalPages)}`;

    const todayIdx = diffDays(metrics.book.startDate, metrics.todayStr);
    const todayX = todayIdx >= 0 && todayIdx < totalDays ? xForDay(todayIdx) : null;

    const dailyMap: Record<string, number> = {};
    metrics.sorted.forEach((s) => {
      dailyMap[s.date] = (dailyMap[s.date] || 0) + s.pagesRead;
    });

    let realPath = "";
    let realAreaPath = "";
    let lastPoint: { x: number; y: number } | null = null;

    if (metrics.sorted.length > 0) {
      const lastSessionDays = diffDays(
        metrics.book.startDate,
        metrics.sorted[metrics.sorted.length - 1].date
      );
      const maxDayToDraw = Math.max(
        0,
        Math.min(totalDays - 1, Math.max(todayIdx, lastSessionDays))
      );

      let running = 0;
      metrics.sorted.forEach((s) => {
        if (s.date < metrics.book.startDate) running += s.pagesRead;
      });

      const pts: { x: number; y: number }[] = [];
      for (let d = 0; d <= maxDayToDraw; d += 1) {
        const dStr = addDays(metrics.book.startDate, d);
        running = Math.min(totalPages, running + (dailyMap[dStr] || 0));
        pts.push({ x: xForDay(d), y: yForRead(running) });
      }

      if (pts.length > 0) {
        realPath = pts
          .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(" ");
        realAreaPath = `${realPath} L ${pts[pts.length - 1].x.toFixed(1)} ${yForRead(0).toFixed(
          1
        )} L ${pts[0].x.toFixed(1)} ${yForRead(0).toFixed(1)} Z`;
        lastPoint = pts[pts.length - 1];
      }
    }

    let footnote =
      "Registre sua primeira leitura acima para acompanhar sua curva real contra a linha ideal.";
    if (metrics.sorted.length > 0) {
      if (metrics.remainingPages === 0) {
        footnote = `Curva encerrada: você completou toda a leitura até a p. ${metrics.book.lastPage}.`;
      } else if (metrics.scheduleDiff >= 0) {
        footnote = `Você está acima da linha ideal (+${metrics.scheduleDiff} páginas de vantagem).`;
      } else {
        footnote = `Sua curva está ${Math.abs(
          metrics.scheduleDiff
        )} páginas abaixo da linha ideal de hoje.`;
      }
    }

    return {
      W,
      H,
      pad,
      plotH,
      yLines,
      xLabels,
      idealPath,
      todayX,
      realPath,
      realAreaPath,
      lastPoint,
      footnote,
    };
  }, [metrics]);

  const calendarCells = useMemo(() => {
    const byDate: Record<string, number> = {};
    metrics.sorted.forEach((s) => {
      byDate[s.date] = (byDate[s.date] || 0) + s.pagesRead;
    });

    const maxCells = Math.min(metrics.totalDays, 62);
    let projectedCursor = metrics.currentPage;

    const list: {
      dateStr: string;
      dayNum: number;
      monthShort: string;
      isToday: boolean;
      isPast: boolean;
      pagesOnDay: number;
      projectedTarget: number | null;
    }[] = [];

    for (let i = 0; i < maxCells; i += 1) {
      const dStr = addDays(metrics.book.startDate, i);
      const dt = parseDateStr(dStr);
      const isTodayCell = dStr === metrics.todayStr;
      const isPast = dStr < metrics.todayStr;
      const pagesOnDay = byDate[dStr] || 0;

      let projectedTarget: number | null = null;
      if (!pagesOnDay && !isTodayCell && !isPast) {
        projectedCursor = Math.min(
          metrics.book.lastPage,
          projectedCursor + metrics.neededPace
        );
        projectedTarget = projectedCursor;
      }

      list.push({
        dateStr: dStr,
        dayNum: dt.getDate(),
        monthShort: dt.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
        isToday: isTodayCell,
        isPast,
        pagesOnDay,
        projectedTarget,
      });
    }
    return list;
  }, [metrics]);

  const reversedSessions = useMemo(() => [...metrics.sorted].reverse(), [metrics.sorted]);

  const tabs: { id: ReadingTab; label: string; badge?: string }[] = [
    { id: "pace", label: "Ritmo" },
    { id: "toc", label: "Sumário", badge: `(${realTocCount})` },
    { id: "log", label: "Caderno", badge: `(${metrics.sorted.length})` },
    { id: "calendar", label: "Plano" },
  ];

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex border-b border-border/40 bg-background/50 overflow-x-auto scrollbar-hide">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={cn(
                "flex-1 min-h-[44px] py-3 px-2.5 text-[11px] sm:text-xs font-mono uppercase tracking-[0.14em] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer",
                isActive
                  ? "border-primary text-foreground font-semibold bg-surface/60"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}{" "}
              {tab.badge && <span className="opacity-65 tabular-nums">{tab.badge}</span>}
            </button>
          );
        })}
      </div>

      {/* ABA 1: RITMO */}
      {activeTab === "pace" && (
        <div className="p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-3 gap-3 pb-5 border-b border-border/40">
            <div>
              <p className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.14em] text-muted-foreground">
                Média real
              </p>
              <p className="font-display text-2xl sm:text-3xl tabular-nums mt-0.5 text-foreground">
                {metrics.avgPace > 0 ? metrics.avgPace.toFixed(1).replace(".", ",") : "-"}
              </p>
              <p className="text-[11px] text-muted-foreground">págs / dia</p>
            </div>
            <div>
              <p className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.14em] text-muted-foreground">
                Necessário
              </p>
              <p className="font-display text-2xl sm:text-3xl tabular-nums mt-0.5 text-foreground">
                {metrics.neededPace}
              </p>
              <p className="text-[11px] text-muted-foreground">págs / dia</p>
            </div>
            <div>
              <p className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.14em] text-muted-foreground">
                Restam
              </p>
              <p className="font-display text-2xl sm:text-3xl tabular-nums mt-0.5 text-foreground">
                {metrics.remainingPages}
              </p>
              <p className="text-[11px] text-muted-foreground">páginas</p>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <p className="text-xs font-mono uppercase tracking-[0.14em] text-muted-foreground">
                Trajetória até {formatShortDatePt(metrics.book.targetDate)}
              </p>
              <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 border-t border-dashed border-amber-400 inline-block" />
                  Ideal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 border-t-2 border-primary inline-block" />
                  Real
                </span>
              </div>
            </div>

            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                className="w-full h-auto block"
                role="img"
                aria-label="Gráfico de progresso de leitura"
              >
                {chartData.yLines.map((line) => (
                  <g key={line.label + line.ratio}>
                    <line
                      x1={chartData.pad.left}
                      y1={line.y}
                      x2={chartData.W - chartData.pad.right}
                      y2={line.y}
                      stroke="hsl(var(--border))"
                      strokeWidth="1"
                      strokeDasharray={line.ratio === 0 ? undefined : "2,3"}
                    />
                    <text
                      x={chartData.pad.left - 8}
                      y={line.y + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fill="hsl(var(--muted-foreground))"
                      className="tabular-nums"
                    >
                      {line.label}
                    </text>
                  </g>
                ))}

                {chartData.todayX !== null && (
                  <g>
                    <line
                      x1={chartData.todayX}
                      y1={chartData.pad.top}
                      x2={chartData.todayX}
                      y2={chartData.pad.top + chartData.plotH}
                      stroke="hsl(var(--muted-foreground) / 0.45)"
                      strokeWidth="1"
                      strokeDasharray="2,2"
                    />
                    <text
                      x={chartData.todayX}
                      y={chartData.pad.top - 5}
                      textAnchor="middle"
                      fontSize="9"
                      fill="hsl(var(--muted-foreground))"
                      letterSpacing="0.08em"
                    >
                      HOJE
                    </text>
                  </g>
                )}

                <path
                  d={chartData.idealPath}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="1.5"
                  strokeDasharray="5,4"
                />

                {chartData.realAreaPath && (
                  <path
                    d={chartData.realAreaPath}
                    fill="hsl(var(--primary))"
                    opacity="0.12"
                  />
                )}
                {chartData.realPath && (
                  <path
                    d={chartData.realPath}
                    fill="none"
                    stroke="hsl(var(--primary))"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {chartData.lastPoint && (
                  <circle
                    cx={chartData.lastPoint.x}
                    cy={chartData.lastPoint.y}
                    r="4.5"
                    fill="hsl(var(--surface))"
                    stroke="hsl(var(--primary))"
                    strokeWidth="2.4"
                  />
                )}

                {chartData.xLabels.map((item, idx) => (
                  <text
                    key={`${item.label}-${idx}`}
                    x={item.x}
                    y={chartData.H - 8}
                    textAnchor={item.anchor}
                    fontSize="10"
                    fill="hsl(var(--muted-foreground))"
                  >
                    {item.label}
                  </text>
                ))}
              </svg>
            </div>

            <p className="text-sm mt-2.5 italic font-serif text-muted-foreground">
              {chartData.footnote}
            </p>
          </div>
        </div>
      )}

      {/* ABA 2: SUMÁRIO */}
      {activeTab === "toc" && (
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-3 border-b border-border/40">
            <div>
              <p className="text-xs font-mono uppercase tracking-[0.14em] text-foreground">
                Capítulos e divisões cadastrados
              </p>
              <p className="text-xs mt-0.5 text-muted-foreground">
                {realTocCount > 0
                  ? `${completedTocCount} de ${metrics.sections.length} concluídas · págs. ${metrics.book.firstPage}-${metrics.book.lastPage}`
                  : "Sem divisões cadastradas. Envie uma foto do sumário para personalizar."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onScanToc}
              className="gap-1.5 text-xs"
            >
              <Camera className="w-3.5 h-3.5 text-primary" />
              <span>Escanear / Editar sumário</span>
            </Button>
          </div>

          <ul className="divide-y divide-border/40">
            {metrics.sections.map((sec) => {
              const isCompleted =
                metrics.pagesReadTotal > 0 && metrics.currentPage >= sec.endPage;
              const isCurrent =
                metrics.remainingPages > 0 &&
                sec.index === metrics.currentSection.index &&
                metrics.pagesReadTotal > 0;
              const readInSec =
                metrics.pagesReadTotal === 0
                  ? 0
                  : Math.max(0, Math.min(sec.pagesCount, metrics.currentPage - sec.startPage + 1));
              const secPct = Math.round((readInSec / sec.pagesCount) * 100);

              return (
                <li key={sec.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={cn(
                          "w-2 h-2 rounded-full shrink-0",
                          isCompleted
                            ? "bg-emerald-400"
                            : isCurrent
                              ? "bg-primary"
                              : "bg-border"
                        )}
                      />
                      <span
                        className={cn(
                          "text-sm font-medium",
                          isCompleted ? "text-muted-foreground" : "text-foreground"
                        )}
                      >
                        {formatSectionHeading(sec)}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded font-semibold bg-primary/15 text-primary border border-primary/30">
                          Lendo · {secPct}%
                        </span>
                      )}
                      {isCompleted && (
                        <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          Lido
                        </span>
                      )}
                    </div>

                    {isCurrent && (
                      <div className="mt-2 h-1.5 w-full max-w-[220px] rounded-full overflow-hidden bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${secPct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="text-right shrink-0 tabular-nums">
                    <p className="text-xs font-medium text-muted-foreground">
                      p. {sec.startPage}-{sec.endPage}
                    </p>
                    <p className="text-[11px] text-muted-foreground/80">
                      {sec.pagesCount} {sec.pagesCount === 1 ? "pág" : "págs"}
                      {sec.subchaptersCount > 0 ? ` · ${sec.subchaptersCount} caps` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* ABA 3: CADERNO (SESSÕES & MARGINALIA) */}
      {activeTab === "log" && (
        <div className="p-5 sm:p-6">
          {reversedSessions.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="font-serif italic text-xl text-muted-foreground">
                Nenhuma página registrada ainda.
              </p>
              <p className="text-xs text-muted-foreground/80 max-w-md mx-auto">
                Cada sessão registrada aparecerá aqui com o intervalo de páginas, o capítulo e suas notas de margem.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border/40">
              {reversedSessions.map((session) => {
                const secAtEnd = findSectionForPage(metrics.sections, session.endPage);
                return (
                  <li
                    key={session.id}
                    className="py-3.5 flex items-start justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-sm">
                        <span className="font-medium text-foreground">
                          {formatShortDatePt(session.date)}
                        </span>
                        <span className="tabular-nums text-xs font-mono text-muted-foreground">
                          p. {session.startPage} → {session.endPage}
                        </span>
                        <span className="tabular-nums text-xs font-mono font-semibold px-2 py-0.5 rounded bg-primary/15 text-primary border border-primary/25">
                          +{session.pagesRead} págs
                        </span>
                      </div>

                      {secAtEnd && !secAtEnd.isFallback && (
                        <p className="text-[11px] mt-1 text-muted-foreground">
                          {formatSectionHeading(secAtEnd)}
                        </p>
                      )}

                      {session.note && (
                        <p className="font-serif italic text-base mt-1.5 leading-snug text-foreground/85">
                          “{session.note}”
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveSession(session.id)}
                      className="text-xs px-2.5 py-1 rounded text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0 cursor-pointer"
                    >
                      Remover
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ABA 4: PLANO (CALENDÁRIO) */}
      {activeTab === "calendar" && (
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <p className="text-xs font-mono uppercase tracking-[0.14em] text-muted-foreground">
              Mapa do prazo · {formatShortDatePt(metrics.book.startDate)} até{" "}
              {formatShortDatePt(metrics.book.targetDate)}
            </p>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/40 border border-emerald-500 inline-block" />
                Lido
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm border border-primary bg-primary/20 inline-block" />
                Hoje
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
            {calendarCells.map((cell) => (
              <div
                key={cell.dateStr}
                className={cn(
                  "rounded-lg p-2.5 border flex flex-col justify-between min-h-[68px] transition-colors",
                  cell.isToday
                    ? "border-primary bg-primary/15"
                    : cell.pagesOnDay > 0
                      ? "border-emerald-500/50 bg-emerald-500/10"
                      : "border-border/50 bg-background/60"
                )}
              >
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold tabular-nums text-foreground">
                    {cell.dayNum}
                  </span>
                  <span className="text-[10px] font-mono uppercase text-muted-foreground">
                    {cell.monthShort}
                  </span>
                </div>

                <div className="mt-2 tabular-nums font-mono">
                  {cell.pagesOnDay > 0 ? (
                    <span className="text-xs font-semibold text-emerald-400">
                      +{cell.pagesOnDay}p
                    </span>
                  ) : cell.isToday ? (
                    metrics.remainingForToday > 0 ? (
                      <span className="text-[11px] font-semibold text-primary">
                        p. {metrics.todayTargetPage}
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-emerald-400">OK</span>
                    )
                  ) : cell.isPast ? (
                    <span className="text-[11px] text-muted-foreground">-</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      p. {cell.projectedTarget}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <p className="text-xs mt-4 text-muted-foreground">
            Nos dias futuros, o número inferior indica a página-alvo projetada mantendo o ritmo necessário atual.
          </p>
        </div>
      )}
    </section>
  );
}
