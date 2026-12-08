import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { formatSectionHeading } from "@/lib/readingMetrics";
import type { BookMetrics } from "@/types/reading";

interface ReadingPartsBarProps {
  metrics: BookMetrics;
  onEditToc: () => void;
}

export function ReadingPartsBar({ metrics, onEditToc }: ReadingPartsBarProps) {
  const [selectedSectionIdx, setSelectedSectionIdx] = useState<number | null>(null);

  useEffect(() => {
    setSelectedSectionIdx(null);
  }, [metrics.book.id]);

  const realSectionsCount = metrics.sections.filter((s) => !s.isFallback).length;
  const kickerText =
    realSectionsCount > 0
      ? `Estrutura da obra (${realSectionsCount} ${
          realSectionsCount === 1 ? "divisão" : "divisões"
        })`
      : "Progresso da obra";

  const mainTitle =
    metrics.remainingPages === 0
      ? `Obra completa · ${metrics.totalReadingPages} páginas`
      : formatSectionHeading(metrics.currentSection);

  const idealPct =
    metrics.totalReadingPages > 0
      ? Math.min(100, (metrics.idealPagesReadToday / metrics.totalReadingPages) * 100)
      : 0;
  const clampedLabelPct = Math.max(8, Math.min(92, idealPct));
  const showLabels = metrics.sections.length <= 18;

  const detailIdx =
    selectedSectionIdx !== null && selectedSectionIdx < metrics.sections.length
      ? selectedSectionIdx
      : metrics.currentSection.index;
  const detailSec = metrics.sections[detailIdx] || metrics.currentSection;
  const isCurrentDetail =
    detailSec.index === metrics.currentSection.index && metrics.remainingPages > 0;
  const detailHeading = formatSectionHeading(detailSec);

  let detailLine = "";
  if (isCurrentDetail && metrics.pagesReadTotal > 0) {
    const leftInSec = Math.max(0, detailSec.endPage - metrics.currentPage);
    const capLabel = metrics.estimatedSubchapter
      ? ` · ~cap. ${metrics.estimatedSubchapter}/${detailSec.subchaptersCount}`
      : "";
    const leftLabel =
      leftInSec > 0 ? ` · faltam ${leftInSec} págs nesta divisão` : " · divisão finalizada";
    detailLine = `Atual - ${detailHeading}: págs. ${detailSec.startPage}-${detailSec.endPage}${capLabel}${leftLabel}`;
  } else {
    const prefix = isCurrentDetail ? "Atual - " : "";
    const subLabel =
      detailSec.subchaptersCount > 0 ? ` · ${detailSec.subchaptersCount} caps` : "";
    detailLine = `${prefix}${detailHeading}: págs. ${detailSec.startPage}-${detailSec.endPage} · ${detailSec.pagesCount} págs${subLabel}`;
  }

  return (
    <section className="surface-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground font-mono">
              {kickerText}
            </p>
            <button
              type="button"
              onClick={onEditToc}
              className="text-[11px] underline underline-offset-4 text-primary opacity-80 hover:opacity-100 cursor-pointer"
            >
              Personalizar sumário
            </button>
          </div>
          <h2 className="font-display text-lg sm:text-xl tracking-tight mt-0.5 leading-snug text-foreground">
            {mainTitle}
          </h2>
        </div>

        <div className="text-right tabular-nums shrink-0">
          <span className="font-display text-xl sm:text-2xl font-bold text-foreground">
            {metrics.pagesReadTotal > 0 ? `p. ${metrics.currentPage}` : "0"}
          </span>
          <span className="text-xs sm:text-sm text-muted-foreground">
            {" "}
            /{" "}
            {metrics.pagesReadTotal > 0
              ? `${metrics.pagesReadTotal} de ${metrics.totalReadingPages}`
              : metrics.totalReadingPages}{" "}
            págs
          </span>
          <span className="ml-2 text-xs px-2 py-0.5 rounded font-mono font-semibold bg-secondary text-foreground border border-border/40">
            {metrics.percent.toFixed(1).replace(".0", "")}%
          </span>
        </div>
      </div>

      <div className="relative pt-5 pb-1">
        <div
          className="absolute top-0 -translate-x-1/2 flex flex-col items-center transition-all duration-300 z-20 pointer-events-none"
          style={{ left: `${clampedLabelPct}%` }}
        >
          <span className="text-[10px] font-mono uppercase tracking-wider font-semibold whitespace-nowrap tabular-nums text-amber-400">
            Hoje · p.{metrics.idealPageToday}
          </span>
        </div>

        <div className="relative h-8 rounded-lg overflow-hidden flex border border-border/60 bg-background/80">
          <div
            className="absolute inset-y-0 left-0 bg-primary transition-all duration-500 ease-out pointer-events-none opacity-85"
            style={{ width: `${metrics.percent}%` }}
          />
          <div
            className="absolute inset-y-0 w-[2px] bg-amber-400 z-20 pointer-events-none transition-all duration-300"
            style={{ left: `${idealPct}%` }}
          />

          <div className="relative z-10 flex w-full h-full">
            {metrics.sections.map((sec, idx) => {
              const widthPct = (sec.pagesCount / metrics.totalReadingPages) * 100;
              const secMidOffset =
                (((sec.startPage + sec.endPage) / 2 - metrics.basePage) /
                  metrics.totalReadingPages) *
                100;
              const isCovered = metrics.percent >= secMidOffset;
              const isSelected = selectedSectionIdx === idx;

              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() =>
                    setSelectedSectionIdx((prev) => (prev === idx ? null : idx))
                  }
                  style={{ width: `${widthPct}%` }}
                  title={`${formatSectionHeading(sec)} (págs. ${sec.startPage}-${sec.endPage} · ${sec.pagesCount} págs)`}
                  className={cn(
                    "h-full flex items-center justify-center text-[11px] font-mono font-semibold tracking-wider transition-colors focus:outline-none overflow-hidden cursor-pointer",
                    idx > 0 && "border-l border-border/50",
                    isCovered ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                    isSelected && "ring-1 ring-inset ring-amber-400"
                  )}
                >
                  {showLabels && widthPct >= 4.2 && !sec.isFallback ? sec.shortLabel : ""}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-xs text-muted-foreground">
          <span className="leading-relaxed">{detailLine}</span>
          <div className="flex items-center gap-3 text-[11px] shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2 rounded-sm bg-primary inline-block" />
              Sua leitura
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-[2px] h-3 bg-amber-400 inline-block" />
              Meta de hoje
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
