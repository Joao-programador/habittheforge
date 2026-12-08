import { useMemo, useState } from "react";
import { BookOpen, Camera, Settings as SettingsIcon } from "lucide-react";
import { toast } from "sonner";
import { AppLayout } from "@/components/AppLayout";
import { ReadingEmptyOnboarding } from "@/components/reading/ReadingEmptyOnboarding";
import { ReadingHeroCard } from "@/components/reading/ReadingHeroCard";
import { ReadingPartsBar } from "@/components/reading/ReadingPartsBar";
import { ReadingTabsSection } from "@/components/reading/ReadingTabsSection";
import { ReadingLibraryModal } from "@/components/reading/ReadingLibraryModal";
import { ReadingBookEditorModal } from "@/components/reading/ReadingBookEditorModal";
import { ReadingSettingsModal } from "@/components/reading/ReadingSettingsModal";
import { useReadingData } from "@/hooks/useReadingData";
import { computeBookMetrics } from "@/lib/readingMetrics";
import type { ReadingBook } from "@/types/reading";

export default function Reading() {
  const {
    state,
    books,
    activeBook,
    loading,
    inputMode,
    activeTab,
    setInputMode,
    setActiveTab,
    selectBook,
    saveBook,
    deleteBook,
    registerSession,
    removeSession,
    resetBookSessions,
    updateBookSettings,
    importBackupPayload,
    extractTocFromPhotos,
  } = useReadingData();

  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    mode: "new" | "edit";
    book: ReadingBook | null;
  }>({
    open: false,
    mode: "new",
    book: null,
  });

  const metrics = useMemo(
    () => (activeBook ? computeBookMetrics(activeBook) : null),
    [activeBook]
  );

  const openNewEditor = () =>
    setEditorState({ open: true, mode: "new", book: null });

  const openEditEditor = (book: ReadingBook) =>
    setEditorState({ open: true, mode: "edit", book });

  const handleImportFromOnboarding = (rawJson: string) => {
    try {
      const count = importBackupPayload(rawJson);
      toast.success(
        count > 1
          ? `${count} livros importados para sua estante.`
          : "Livro importado para sua estante."
      );
    } catch {
      toast.error("Arquivo .json inválido para o Caderno de Leitura.");
    }
  };

  return (
    <AppLayout>
      <div className="max-w-3xl mx-auto space-y-5 sm:space-y-6 pb-8">
        {/* Barra Superior Discreta do Caderno */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border/60 bg-surface text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Estante</span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums bg-secondary text-foreground">
                {books.length}
              </span>
            </button>

            <button
              type="button"
              onClick={openNewEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/50 bg-primary/15 text-primary text-xs font-medium hover:bg-primary/20 transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Novo livro por foto</span>
            </button>
          </div>

          <div className="pr-1">
            <div
              title={activeBook ? activeBook.title : "Caderno de Leitura"}
              className="w-3.5 h-9 bg-primary transition-all duration-200 hover:h-11"
              style={{
                clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%)",
              }}
            />
          </div>
        </div>

        {/* Estado de Carregamento / Estante Vazia / Caderno Ativo */}
        {loading && !metrics ? (
          <div className="surface-card p-6 space-y-4 animate-pulse">
            <div className="h-4 w-40 rounded bg-secondary" />
            <div className="h-9 w-64 rounded bg-secondary" />
            <div className="h-32 w-full rounded-xl bg-background/60" />
          </div>
        ) : !metrics || !activeBook ? (
          <ReadingEmptyOnboarding
            onStartWithPhoto={openNewEditor}
            onImportJson={handleImportFromOnboarding}
          />
        ) : (
          <>
            {/* Cabeçalho Editorial do Livro Ativo */}
            <header className="pb-4 border-b border-border/50">
              <div className="flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-muted-foreground truncate">
                    {[
                      activeBook.author,
                      activeBook.edition,
                      `p. ${activeBook.firstPage}-${activeBook.lastPage} (${metrics.totalReadingPages} págs)`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <h1 className="font-display text-2xl sm:text-4xl tracking-tight leading-tight mt-1 break-words text-foreground">
                    {activeBook.title}
                  </h1>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Ajustes do livro e backup"
                    title="Ajustes do livro, sumário e backup"
                    className="p-2.5 rounded-lg border border-border/60 bg-surface text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  >
                    <SettingsIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </header>

            <ReadingHeroCard
              metrics={metrics}
              inputMode={inputMode}
              onChangeInputMode={setInputMode}
              onRegisterSession={(params) => {
                const updated = registerSession(activeBook.id, params);
                return updated ? computeBookMetrics(updated) : null;
              }}
            />

            <ReadingPartsBar
              metrics={metrics}
              onEditToc={() => openEditEditor(activeBook)}
            />

            <ReadingTabsSection
              metrics={metrics}
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              onScanToc={() => openEditEditor(activeBook)}
              onRemoveSession={(sessionId) => {
                removeSession(activeBook.id, sessionId);
                toast("Registro removido do caderno.");
              }}
            />

            <footer className="pt-2 text-center space-y-1.5">
              {activeBook.quote && (
                <p className="font-serif italic text-sm text-muted-foreground">
                  {activeBook.quote}
                </p>
              )}
              <p className="text-[11px] font-mono tracking-wide text-muted-foreground/75">
                {[activeBook.title, activeBook.author, activeBook.edition]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </footer>
          </>
        )}
      </div>

      {/* Modais */}
      <ReadingLibraryModal
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        books={books}
        activeBookId={state.activeBookId}
        onSelectBook={selectBook}
        onEditBook={openEditEditor}
        onDeleteBook={deleteBook}
        onAddNewBook={openNewEditor}
      />

      <ReadingBookEditorModal
        open={editorState.open}
        onOpenChange={(open) => setEditorState((prev) => ({ ...prev, open }))}
        mode={editorState.mode}
        editingBook={editorState.book}
        onAnalyzePhotos={extractTocFromPhotos}
        onSaveBook={saveBook}
      />

      {activeBook && (
        <ReadingSettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          book={activeBook}
          allBooks={books}
          activeBookId={state.activeBookId}
          onOpenBookEditor={() => openEditEditor(activeBook)}
          onSaveSettings={(patch) => updateBookSettings(activeBook.id, patch)}
          onResetSessions={() => resetBookSessions(activeBook.id)}
          onImportBackup={importBackupPayload}
        />
      )}
    </AppLayout>
  );
}
