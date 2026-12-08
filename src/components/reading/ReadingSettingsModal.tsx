import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { diffDays, toDateStr } from "@/lib/readingMetrics";
import type { ReadingBook } from "@/types/reading";

interface ReadingSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: ReadingBook;
  allBooks: ReadingBook[];
  activeBookId: string | null;
  onOpenBookEditor: () => void;
  onSaveSettings: (patch: {
    firstPage: number;
    lastPage: number;
    startDate: string;
    targetDate: string;
  }) => void;
  onResetSessions: () => void;
  onImportBackup: (rawJson: string) => number;
}

export function ReadingSettingsModal({
  open,
  onOpenChange,
  book,
  allBooks,
  activeBookId,
  onOpenBookEditor,
  onSaveSettings,
  onResetSessions,
  onImportBackup,
}: ReadingSettingsModalProps) {
  const importInputRef = useRef<HTMLInputElement>(null);

  const [firstPage, setFirstPage] = useState(String(book.firstPage));
  const [lastPage, setLastPage] = useState(String(book.lastPage));
  const [startDate, setStartDate] = useState(book.startDate);
  const [targetDate, setTargetDate] = useState(book.targetDate);
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFirstPage(String(book.firstPage));
    setLastPage(String(book.lastPage));
    setStartDate(book.startDate);
    setTargetDate(book.targetDate);
    setError("");
    setConfirmReset(false);
  }, [open, book]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const fp = parseInt(firstPage, 10);
    const lp = parseInt(lastPage, 10);

    if (isNaN(fp) || isNaN(lp) || fp < 1 || lp <= fp || lp > 9999) {
      setError("Informe uma faixa de páginas válida.");
      return;
    }
    if (!startDate || !targetDate || diffDays(startDate, targetDate) < 0) {
      setError("A data limite deve ser igual ou posterior à data de início.");
      return;
    }

    onSaveSettings({
      firstPage: fp,
      lastPage: lp,
      startDate,
      targetDate,
    });
    onOpenChange(false);
    toast.success("Ajustes salvos e metas recalculadas.");
  };

  const handleExportJson = () => {
    try {
      const payload = {
        app: "Caderno de Leitura Universal",
        version: 2,
        exportedAt: new Date().toISOString(),
        activeBookId,
        books: allBooks,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `caderno-de-leitura-backup-${toDateStr()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Backup da biblioteca exportado (.json).");
    } catch {
      toast.error("Não foi possível exportar o arquivo.");
    }
  };

  const handleImportChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportBackup(String(reader.result || ""));
        onOpenChange(false);
        toast.success("Biblioteca importada com sucesso.");
      } catch {
        toast.error("Arquivo .json inválido para o Caderno de Leitura.");
      } finally {
        if (importInputRef.current) importInputRef.current.value = "";
      }
    };
    reader.readAsText(file);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-1.25rem)] sm:w-full max-w-md max-h-[90dvh] overflow-y-auto border-border/60 bg-background/95 backdrop-blur-2xl rounded-2xl">
        <DialogHeader className="text-left pb-3 border-b border-border/40">
          <DialogTitle className="font-display text-xl sm:text-2xl tracking-tight">
            Ajustes & Backup
          </DialogTitle>
          <DialogDescription className="sr-only">
            Configure o intervalo de páginas, datas ou exporte/importe sua biblioteca.
          </DialogDescription>
        </DialogHeader>

        <div className="p-3.5 rounded-xl border border-border/50 bg-surface/70 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-foreground">
              Sumário e estrutura do livro
            </p>
            <p className="text-[11px] mt-0.5 text-muted-foreground">
              Escanear foto do sumário ou editar capítulos
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onOpenChange(false);
              onOpenBookEditor();
            }}
            className="border-primary/50 bg-primary/15 text-primary hover:bg-primary/25 text-xs shrink-0"
          >
            Editar
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1.5 text-muted-foreground">
                Página inicial
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                required
                value={firstPage}
                onChange={(e) => setFirstPage(e.target.value)}
                className="w-full rounded-lg px-3.5 py-2.5 text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1.5 text-muted-foreground">
                Página final
              </label>
              <input
                type="number"
                min={2}
                max={9999}
                required
                value={lastPage}
                onChange={(e) => setLastPage(e.target.value)}
                className="w-full rounded-lg px-3.5 py-2.5 text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1.5 text-muted-foreground">
                Início
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg px-3 py-2.5 text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.14em] mb-1.5 text-muted-foreground">
                Data limite
              </label>
              <input
                type="date"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-lg px-3 py-2.5 text-sm tabular-nums bg-background border border-border/60 text-foreground focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="text-xs font-mono uppercase tracking-wider"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-mono uppercase tracking-wider"
            >
              Salvar ajustes
            </Button>
          </div>
        </form>

        <div className="mt-2 pt-4 border-t border-border/40 space-y-3">
          <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-muted-foreground">
            Backup da biblioteca
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleExportJson}
              className="flex-1 text-xs"
            >
              Exportar .json
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => importInputRef.current?.click()}
              className="flex-1 text-xs"
            >
              Importar .json
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportChange}
              className="hidden"
            />
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={() => setConfirmReset((prev) => !prev)}
              className="text-xs underline underline-offset-4 text-rose-400 opacity-80 hover:opacity-100 cursor-pointer"
            >
              Zerar sessões deste livro
            </button>

            {confirmReset && (
              <div className="mt-2 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs space-y-2">
                <p className="text-foreground/90">
                  Tem certeza? Todas as sessões registradas para o livro atual serão apagadas (o sumário será mantido).
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      onResetSessions();
                      setConfirmReset(false);
                      onOpenChange(false);
                      toast("Sessões de leitura deste livro zeradas.");
                    }}
                    className="h-7 px-3 text-xs"
                  >
                    Sim, zerar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmReset(false)}
                    className="h-7 px-3 text-xs"
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
