import { useState, useEffect, useMemo, useRef } from "react";
import { Camera, Loader2, X, Zap, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  addDays,
  compressImageFile,
  deriveShortLabel,
  diffDays,
  makeId,
  toDateStr,
} from "@/lib/readingMetrics";
import type {
  CompressedTocPhoto,
  ExtractedTocResult,
  ReadingBook,
  ReadingSection,
} from "@/types/reading";

interface ReadingBookEditorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "new" | "edit";
  editingBook: ReadingBook | null;
  onAnalyzePhotos: (photos: CompressedTocPhoto[]) => Promise<ExtractedTocResult>;
  onSaveBook: (
    bookInput: Omit<ReadingBook, "id" | "sessions"> & { id?: string | null }
  ) => ReadingBook;
}

export function ReadingBookEditorModal({
  open,
  onOpenChange,
  mode,
  editingBook,
  onAnalyzePhotos,
  onSaveBook,
}: ReadingBookEditorModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [photos, setPhotos] = useState<CompressedTocPhoto[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [aiStatus, setAiStatus] = useState<{
    message: string;
    tone: "info" | "success" | "error";
    loading?: boolean;
  } | null>(null);

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [edition, setEdition] = useState("");
  const [firstPage, setFirstPage] = useState("1");
  const [lastPage, setLastPage] = useState("");
  const [startDate, setStartDate] = useState(() => toDateStr());
  const [targetDate, setTargetDate] = useState(() => addDays(toDateStr(), 30));
  const [sections, setSections] = useState<ReadingSection[]>([]);
  const [editorError, setEditorError] = useState("");

  useEffect(() => {
    if (!open) return;
    const today = toDateStr();
    setPhotos([]);
    setIsAnalyzing(false);
    setAiStatus(null);
    setEditorError("");

    if (mode === "edit" && editingBook) {
      setTitle(editingBook.title);
      setAuthor(editingBook.author || "");
      setEdition(editingBook.edition || "");
      setFirstPage(String(editingBook.firstPage));
      setLastPage(String(editingBook.lastPage));
      setStartDate(editingBook.startDate);
      setTargetDate(editingBook.targetDate);
      setSections(
        (editingBook.sections || []).map((s) => ({
          id: s.id || makeId("sec"),
          label: s.label || "",
          shortLabel: s.shortLabel || "",
          title: s.title || "",
          startPage: Number(s.startPage) || editingBook.firstPage,
          subchaptersCount: Number(s.subchaptersCount) || 0,
          included: s.included !== false,
        }))
      );
    } else {
      setTitle("");
      setAuthor("");
      setEdition("");
      setFirstPage("1");
      setLastPage("");
      setStartDate(today);
      setTargetDate(addDays(today, 30));
      setSections([]);
    }
  }, [open, mode, editingBook]);

  const previewEndPages = useMemo(() => {
    const lastPageVal = parseInt(lastPage, 10) || 0;
    const includedSorted = sections
      .filter((s) => s.included && Number(s.startPage) > 0)
      .sort((a, b) => Number(a.startPage) - Number(b.startPage));

    const endMap: Record<string, number | null> = {};
    for (let i = 0; i < includedSorted.length; i += 1) {
      const cur = includedSorted[i];
      const next = includedSorted[i + 1];
      if (next) {
        endMap[cur.id] = Math.max(Number(cur.startPage), Number(next.startPage) - 1);
      } else {
        endMap[cur.id] = lastPageVal >= Number(cur.startPage) ? lastPageVal : null;
      }
    }
    return endMap;
  }, [sections, lastPage]);

  const activeSectionsCount = useMemo(
    () => sections.filter((s) => s.included).length,
    [sections]
  );

  const footerSummary = useMemo(() => {
    const f = parseInt(firstPage, 10);
    const l = parseInt(lastPage, 10);
    if (f > 0 && l > f) {
      const total = l - f + 1;
      return `p. ${f}-${l} (${total} págs) · ${activeSectionsCount} ${
        activeSectionsCount === 1 ? "divisão" : "divisões"
      }`;
    }
    return `${activeSectionsCount} ${
      activeSectionsCount === 1 ? "divisão" : "divisões"
    } · defina a página final`;
  }, [firstPage, lastPage, activeSectionsCount]);

  const handlePhotoFilesSelected = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length === 0) return;

    try {
      setAiStatus({
        message: "Preparando imagem(ns) do sumário...",
        tone: "info",
        loading: true,
      });

      const nextList = [...photos];
      for (const file of files) {
        if (nextList.length >= 6) break;
        const compressed = await compressImageFile(file);
        nextList.push(compressed);
      }
      setPhotos(nextList);
      setAiStatus({
        message: `${nextList.length} ${
          nextList.length === 1 ? "foto carregada" : "fotos carregadas"
        }. Clique em "Identificar capítulos e páginas com IA".`,
        tone: "info",
      });
    } catch (err) {
      setAiStatus({
        message:
          err instanceof Error ? err.message : "Erro ao carregar a imagem.",
        tone: "error",
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAnalyzeClick = async () => {
    if (isAnalyzing || photos.length === 0) return;

    setIsAnalyzing(true);
    setAiStatus({
      message:
        "Analisando a foto do sumário e extraindo capítulos e números de página...",
      tone: "info",
      loading: true,
    });

    try {
      const data = await onAnalyzePhotos(photos);

      if (data.bookTitle && !title.trim()) setTitle(data.bookTitle.trim());
      if (data.author && !author.trim()) setAuthor(data.author.trim());
      if (data.editionNotes && !edition.trim()) setEdition(data.editionNotes.trim());

      const extracted: ReadingSection[] = data.sections
        .filter((s) => s && Number(s.startPage) > 0)
        .map((s, idx) => ({
          id: makeId("sec"),
          label: String(s.label || `Cap. ${idx + 1}`).trim(),
          shortLabel: deriveShortLabel(s.label, idx),
          title: String(s.title || "").trim(),
          startPage: Math.round(Number(s.startPage)),
          subchaptersCount:
            Number(s.subchaptersCount) > 0
              ? Math.round(Number(s.subchaptersCount))
              : 0,
          included: s.isMainContent !== false,
        }))
        .sort((a, b) => a.startPage - b.startPage);

      if (extracted.length > 0 && !extracted.some((s) => s.included)) {
        extracted.forEach((s) => {
          s.included = true;
        });
      }

      setSections(extracted);

      const includedOnly = extracted.filter((s) => s.included);
      if (includedOnly.length > 0) {
        setFirstPage(String(includedOnly[0].startPage));
        const lastIncludedStart = includedOnly[includedOnly.length - 1].startPage;
        const firstPostText = extracted.find(
          (s) => !s.included && s.startPage > lastIncludedStart
        );
        const curLastNum = parseInt(lastPage, 10) || 0;

        if (data.suggestedLastPage && data.suggestedLastPage > lastIncludedStart) {
          setLastPage(String(data.suggestedLastPage));
        } else if (firstPostText) {
          setLastPage(String(Math.max(lastIncludedStart + 1, firstPostText.startPage - 1)));
        } else if (!curLastNum || curLastNum <= lastIncludedStart) {
          const avgLen =
            includedOnly.length > 1
              ? Math.max(
                  8,
                  Math.round(
                    (lastIncludedStart - includedOnly[0].startPage) /
                      (includedOnly.length - 1)
                  )
                )
              : 20;
          setLastPage(String(lastIncludedStart + avgLen));
        }
      }

      const activeCount = includedOnly.length;
      const excludedCount = extracted.length - activeCount;
      const extraMsg =
        excludedCount > 0
          ? ` (${excludedCount} pré/pós-textuais desmarcados)`
          : "";
      setAiStatus({
        message: `Pronto! Identificamos ${extracted.length} entradas no sumário${extraMsg}. Confira a "Última página lida" e ajuste abaixo.`,
        tone: "success",
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao processar o sumário.";
      setAiStatus({
        message: `Não foi possível ler o sumário automaticamente (${msg}). Verifique se a foto está legível ou adicione os capítulos manualmente.`,
        tone: "error",
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const syncPagesFromSections = (nextSections: ReadingSection[]) => {
    const included = nextSections
      .filter((s) => s.included && Number(s.startPage) > 0)
      .sort((a, b) => Number(a.startPage) - Number(b.startPage));

    if (included.length === 0) return;
    setFirstPage(String(included[0].startPage));

    const lastIncludedStart = Number(included[included.length - 1].startPage);
    const nextExcluded = nextSections
      .filter((s) => !s.included && Number(s.startPage) > lastIncludedStart)
      .sort((a, b) => Number(a.startPage) - Number(b.startPage))[0];

    const curLast = parseInt(lastPage, 10) || 0;
    if (nextExcluded && (!curLast || curLast < lastIncludedStart)) {
      setLastPage(
        String(Math.max(lastIncludedStart + 1, Number(nextExcluded.startPage) - 1))
      );
    }
  };

  const handleSave = () => {
    setEditorError("");
    const trimmedTitle = title.trim();
    const fp = parseInt(firstPage, 10);
    const lp = parseInt(lastPage, 10);
    const sd = startDate || toDateStr();
    const td = targetDate || addDays(sd, 30);

    if (!trimmedTitle) {
      setEditorError("Informe o título do livro.");
      return;
    }
    if (isNaN(fp) || isNaN(lp) || fp < 1 || lp <= fp) {
      setEditorError(
        "Informe uma página inicial e uma última página lida válidas (a última deve ser maior que a inicial)."
      );
      return;
    }
    if (diffDays(sd, td) < 0) {
      setEditorError(
        "A meta de término deve ser igual ou posterior à data de início."
      );
      return;
    }

    const cleanedSections: ReadingSection[] = sections
      .filter((s) => Number(s.startPage) > 0 && (s.label.trim() || s.title.trim()))
      .map((s, idx) => ({
        id: s.id || makeId("sec"),
        label: s.label.trim() || `Cap. ${idx + 1}`,
        shortLabel: deriveShortLabel(s.label.trim() || String(idx + 1), idx),
        title: s.title.trim(),
        startPage: Math.round(Number(s.startPage)),
        subchaptersCount: Number(s.subchaptersCount) || 0,
        included: s.included !== false,
      }))
      .sort((a, b) => a.startPage - b.startPage);

    onSaveBook({
      id: mode === "edit" && editingBook ? editingBook.id : null,
      title: trimmedTitle,
      author: author.trim(),
      edition: edition.trim(),
      quote: mode === "edit" && editingBook ? editingBook.quote : "",
      firstPage: fp,
      lastPage: lp,
      startDate: sd,
      targetDate: td,
      sections: cleanedSections,
    });

    onOpenChange(false);
    toast.success(
      mode === "edit"
        ? `Sumário e dados de "${trimmedTitle}" atualizados.`
        : `"${trimmedTitle}" adicionado à sua estante!`
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && isAnalyzing) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="w-[calc(100%-1rem)] sm:w-full max-w-2xl max-h-[92dvh] p-0 flex flex-col border-border/60 bg-background/95 backdrop-blur-2xl rounded-2xl overflow-hidden gap-0">
        <DialogHeader className="px-5 sm:px-6 py-4 border-b border-border/40 text-left shrink-0 pr-10">
          <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-primary">
            {mode === "edit" ? "Personalizar Obra & Sumário" : "Leitor de Sumário com IA"}
          </p>
          <DialogTitle className="font-display text-xl sm:text-2xl tracking-tight">
            {mode === "edit" && editingBook
              ? `Editar: ${editingBook.title}`
              : "Adicionar Novo Livro"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Fotografe o sumário para extração automática por IA ou cadastre os capítulos manualmente.
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-6">
          {/* ETAPA A: UPLOAD DE FOTOS DO SUMÁRIO */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase tracking-[0.16em] font-medium text-foreground/90">
                1. Foto do sumário (opcional · aceita várias páginas)
              </span>
              <span className="text-[11px] text-muted-foreground">JPG, PNG ou WebP</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void handlePhotoFilesSelected(e.target.files)}
              className="hidden"
            />

            {photos.length === 0 ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handlePhotoFilesSelected(e.dataTransfer?.files ?? null);
                }}
                className={cn(
                  "rounded-xl p-4 sm:p-5 text-center cursor-pointer border-2 border-dashed transition-colors",
                  isDragging
                    ? "border-primary bg-primary/10"
                    : "border-border/70 bg-background/60 hover:border-primary/50"
                )}
              >
                <div className="flex flex-col items-center gap-2">
                  <div className="w-10 h-10 rounded-full bg-primary/15 text-primary flex items-center justify-center">
                    <Camera className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    Toque para fotografar ou enviar fotos do sumário
                  </p>
                  <p className="text-xs max-w-md text-muted-foreground">
                    Se o sumário ocupar 2 ou mais páginas do livro, selecione todas as fotos de uma vez na ordem. A IA junta os capítulos automaticamente.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2.5">
                  {photos.map((photo, idx) => (
                    <div
                      key={photo.id}
                      className="relative w-20 h-24 rounded-lg overflow-hidden border border-border/60"
                    >
                      <img
                        src={photo.dataUrl}
                        alt={`Página ${idx + 1} do sumário`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium tabular-nums bg-black/75 text-white">
                        Pág {idx + 1}
                      </span>
                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() =>
                          setPhotos((prev) => prev.filter((p) => p.id !== photo.id))
                        }
                        title="Remover foto"
                        className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center bg-black/75 text-white hover:bg-rose-500 transition-colors cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void handleAnalyzeClick()}
                    className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-mono uppercase tracking-wider gap-2 min-h-[40px]"
                  >
                    {isAnalyzing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isAnalyzing
                        ? "Lendo sumário..."
                        : "Identificar capítulos e páginas com IA"}
                    </span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={isAnalyzing || photos.length >= 6}
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs min-h-[40px]"
                  >
                    + Outra página
                  </Button>

                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => {
                      setPhotos([]);
                      setAiStatus(null);
                    }}
                    className="px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Limpar fotos
                  </button>
                </div>
              </div>
            )}

            {aiStatus && (
              <div
                className={cn(
                  "px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2.5",
                  aiStatus.tone === "success"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                    : aiStatus.tone === "error"
                      ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                      : "bg-primary/10 border-primary/35 text-foreground"
                )}
              >
                {aiStatus.loading && (
                  <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
                )}
                <span>{aiStatus.message}</span>
              </div>
            )}
          </div>

          {/* ETAPA B: METADADOS */}
          <div className="pt-4 border-t border-border/40 space-y-4">
            <p className="text-xs font-mono uppercase tracking-[0.16em] font-medium text-foreground/90">
              2. Dados da obra e meta de leitura
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Título do livro *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Crime e Castigo"
                  className="w-full rounded-lg px-3.5 py-2 text-base sm:text-sm bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Autor(a)
                </label>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Ex: Fiódor Dostoiévski"
                  className="w-full rounded-lg px-3.5 py-2 text-base sm:text-sm bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Edição / Editora
                </label>
                <input
                  type="text"
                  value={edition}
                  onChange={(e) => setEdition(e.target.value)}
                  placeholder="Ex: Editora 34"
                  className="w-full rounded-lg px-3.5 py-2 text-base sm:text-sm bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Página inicial *
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={firstPage}
                  onChange={(e) => setFirstPage(e.target.value)}
                  className="w-full rounded-lg px-3.5 py-2 text-base sm:text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Última página lida *
                </label>
                <input
                  type="number"
                  min={2}
                  max={9999}
                  value={lastPage}
                  onChange={(e) => setLastPage(e.target.value)}
                  placeholder="Ex: 560"
                  className="w-full rounded-lg px-3.5 py-2 text-base sm:text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Dica: o sumário mostra onde o último capítulo <em>começa</em>. Confirme no campo "Última página lida" onde o texto realmente termina para calcular as páginas exatas do último capítulo.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Início da leitura
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg px-3 py-2 text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1 text-muted-foreground">
                  Meta de término
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full rounded-lg px-3 py-2 text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          </div>

          {/* ETAPA C: CAPÍTULOS / PARTES */}
          <div className="pt-4 border-t border-border/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-mono uppercase tracking-[0.16em] font-medium text-foreground/90">
                  3. Capítulos / Partes do Sumário (
                  <span className="tabular-nums">{activeSectionsCount}</span> ativos)
                </p>
                <p className="text-[11px] mt-0.5 text-muted-foreground">
                  Desmarque elementos extras (como prefácio ou notas) se não quiser incluí-los na meta.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSections((prev) =>
                      [...prev].sort(
                        (a, b) => (Number(a.startPage) || 0) - (Number(b.startPage) || 0)
                      )
                    )
                  }
                  className="px-2.5 py-1.5 rounded-md border border-border/60 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Ordenar por página
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const prev = sections[sections.length - 1];
                    const nextPage = prev
                      ? Number(prev.startPage) + 15
                      : parseInt(firstPage, 10) || 1;
                    const nextIdx = sections.length + 1;
                    setSections((cur) => [
                      ...cur,
                      {
                        id: makeId("sec"),
                        label: `Cap. ${nextIdx}`,
                        shortLabel: String(nextIdx),
                        title: "",
                        startPage: nextPage,
                        subchaptersCount: 0,
                        included: true,
                      },
                    ]);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-primary/50 bg-primary/15 text-primary text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Capítulo</span>
                </button>
              </div>
            </div>

            {sections.length === 0 ? (
              <div className="py-5 px-3 text-center rounded-lg border border-dashed border-border/50 text-xs text-muted-foreground">
                Nenhum capítulo listado ainda. Envie uma foto do sumário acima ou clique em "+ Capítulo" (também funciona sem capítulos, acompanhando apenas por páginas).
              </div>
            ) : (
              <div className="space-y-2">
                {sections.map((sec, idx) => (
                  <div
                    key={sec.id}
                    className={cn(
                      "rounded-lg p-2.5 border border-border/50 grid grid-cols-12 gap-2 items-center transition-opacity",
                      sec.included ? "bg-background/60" : "bg-surface/40 opacity-60"
                    )}
                  >
                    <div className="col-span-1 flex justify-center">
                      <input
                        type="checkbox"
                        checked={sec.included}
                        title="Incluir na meta de leitura"
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const updated = sections.map((s) =>
                            s.id === sec.id ? { ...s, included: checked } : s
                          );
                          setSections(updated);
                          syncPagesFromSections(updated);
                        }}
                        className="w-4 h-4 accent-[hsl(var(--primary))] cursor-pointer"
                      />
                    </div>

                    <div className="col-span-3 sm:col-span-2">
                      <input
                        type="text"
                        value={sec.label}
                        placeholder="Cap. 1"
                        aria-label="Marcador do capítulo"
                        onChange={(e) => {
                          const val = e.target.value;
                          setSections((cur) =>
                            cur.map((s) =>
                              s.id === sec.id
                                ? {
                                    ...s,
                                    label: val,
                                    shortLabel: deriveShortLabel(val, idx),
                                  }
                                : s
                            )
                          );
                        }}
                        className="w-full rounded px-2 py-1.5 text-xs font-medium bg-surface border border-border/50 text-foreground focus:outline-none focus:border-primary"
                      />
                    </div>

                    <div className="col-span-8 sm:col-span-5">
                      <input
                        type="text"
                        value={sec.title}
                        placeholder="Título do capítulo (opcional)"
                        aria-label="Título do capítulo"
                        onChange={(e) => {
                          const val = e.target.value;
                          setSections((cur) =>
                            cur.map((s) => (s.id === sec.id ? { ...s, title: val } : s))
                          );
                        }}
                        className="w-full rounded px-2.5 py-1.5 text-xs bg-surface border border-border/50 text-foreground focus:outline-none focus:border-primary"
                      />
                    </div>

                    <div className="col-span-9 sm:col-span-3 flex items-center gap-1.5 pl-7 sm:pl-0">
                      <span className="text-[11px] text-muted-foreground">p.</span>
                      <input
                        type="number"
                        min={1}
                        value={sec.startPage || ""}
                        aria-label="Página inicial do capítulo"
                        onChange={(e) => {
                          const num = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setSections((cur) =>
                            cur.map((s) =>
                              s.id === sec.id ? { ...s, startPage: num } : s
                            )
                          );
                        }}
                        className="w-16 rounded px-2 py-1.5 text-xs tabular-nums bg-surface border border-border/50 text-foreground focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <span className="text-[11px] font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                        {sec.included && previewEndPages[sec.id]
                          ? `-${previewEndPages[sec.id]}`
                          : sec.included
                            ? "-?"
                            : "(fora)"}
                      </span>
                    </div>

                    <div className="col-span-3 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        title="Remover capítulo"
                        onClick={() =>
                          setSections((cur) => cur.filter((s) => s.id !== sec.id))
                        }
                        className="p-1.5 rounded text-rose-400/70 hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {editorError && (
            <p className="text-xs font-medium text-rose-400">{editorError}</p>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-border/40 bg-background/70 shrink-0 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-mono tabular-nums text-muted-foreground">
            {footerSummary}
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <Button
              type="button"
              variant="outline"
              disabled={isAnalyzing}
              onClick={() => onOpenChange(false)}
              className="text-xs font-mono uppercase tracking-wider"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={isAnalyzing}
              onClick={handleSave}
              className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-mono uppercase tracking-wider"
            >
              {mode === "edit" ? "Salvar alterações" : "Criar caderno do livro"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
