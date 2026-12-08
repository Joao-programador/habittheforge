import { useState, useEffect } from "react";
import { Plus } from "lucide-react";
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
import { computeBookMetrics, formatShortDatePt } from "@/lib/readingMetrics";
import type { ReadingBook } from "@/types/reading";

interface ReadingLibraryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  books: ReadingBook[];
  activeBookId: string | null;
  onSelectBook: (bookId: string) => void;
  onEditBook: (book: ReadingBook) => void;
  onDeleteBook: (bookId: string) => void;
  onAddNewBook: () => void;
}

export function ReadingLibraryModal({
  open,
  onOpenChange,
  books,
  activeBookId,
  onSelectBook,
  onEditBook,
  onDeleteBook,
  onAddNewBook,
}: ReadingLibraryModalProps) {
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) setPendingDeleteId(null);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-1.25rem)] sm:w-full max-w-lg max-h-[88dvh] p-0 flex flex-col border-border/60 bg-background/95 backdrop-blur-2xl rounded-2xl overflow-hidden gap-0">
        <DialogHeader className="px-6 py-4 border-b border-border/40 text-left shrink-0">
          <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-muted-foreground">
            Minha Biblioteca
          </p>
          <DialogTitle className="font-display text-xl sm:text-2xl tracking-tight">
            Estante de Leituras
          </DialogTitle>
          <DialogDescription className="sr-only">
            Gerencie seus livros cadastrados e escolha a leitura ativa.
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {books.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              Nenhum livro na estante ainda.
            </div>
          ) : (
            books.map((book) => {
              const m = computeBookMetrics(book);
              const isActive = book.id === activeBookId;
              const realSections = book.sections.filter(
                (s) => s && s.included !== false
              ).length;
              const isConfirming = pendingDeleteId === book.id;

              return (
                <div
                  key={book.id}
                  className={cn(
                    "rounded-xl p-4 border transition-colors",
                    isActive
                      ? "bg-primary/10 border-primary/50"
                      : "bg-surface/70 border-border/50 hover:border-border"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      onClick={() => {
                        onSelectBook(book.id);
                        onOpenChange(false);
                        toast(`Livro ativo: ${book.title}`);
                      }}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-display text-base sm:text-lg leading-tight text-foreground">
                          {book.title}
                        </h4>
                        {isActive && (
                          <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded font-semibold bg-primary text-primary-foreground">
                            Lendo
                          </span>
                        )}
                      </div>
                      <p className="text-xs mt-1 text-muted-foreground">
                        {book.author ? `${book.author} · ` : ""}p. {book.firstPage}-{book.lastPage} ·{" "}
                        {realSections} {realSections === 1 ? "capítulo" : "capítulos"}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onEditBook(book);
                        }}
                        className="px-2.5 py-1 rounded-md border border-border/60 bg-background/70 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDeleteId((prev) =>
                            prev === book.id ? null : book.id
                          )
                        }
                        className="px-2 py-1 rounded-md text-[11px] text-rose-400/80 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>

                  <div
                    onClick={() => {
                      onSelectBook(book.id);
                      onOpenChange(false);
                    }}
                    className="mt-3 cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-muted-foreground mb-1">
                      <span>
                        {m.pagesReadTotal > 0
                          ? `p. ${m.currentPage} (${m.percent.toFixed(0)}%)`
                          : "Ainda não iniciado"}
                      </span>
                      <span>Meta: {formatShortDatePt(book.targetDate)}</span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${m.percent}%` }}
                      />
                    </div>
                  </div>

                  {isConfirming && (
                    <div className="mt-3 pt-3 border-t border-rose-500/40 flex items-center justify-between gap-2 text-xs">
                      <span className="text-foreground/90">
                        Remover este livro e todo o seu histórico?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            onDeleteBook(book.id);
                            setPendingDeleteId(null);
                            toast("Livro removido da estante.");
                          }}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          Confirmar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPendingDeleteId(null)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="px-6 py-4 border-t border-border/40 bg-background/70 shrink-0 flex items-center justify-end">
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onAddNewBook();
            }}
            className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-mono uppercase tracking-wider gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar novo livro</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
