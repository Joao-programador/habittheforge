import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import {
  addDays,
  createUuid,
  ensureUuid,
  makeId,
  normalizeBook,
  recalculateSessionBounds,
  toDateStr,
} from "@/lib/readingMetrics";
import type {
  CompressedTocPhoto,
  ExtractedTocResult,
  ReadingAppState,
  ReadingBook,
  ReadingInputMode,
  ReadingTab,
} from "@/types/reading";

const LOCAL_STATE_KEY_PREFIX = "forge_reading_state_";

const EMPTY_STATE: ReadingAppState = {
  books: [],
  activeBookId: null,
  inputMode: "page",
  activeTab: "pace",
};

function readLocalState(uid: string): ReadingAppState | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_STATE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReadingAppState>;
    const books = Array.isArray(parsed.books)
      ? parsed.books.map((b) => recalculateSessionBounds(normalizeBook(b)))
      : [];
    const activeBookId =
      parsed.activeBookId && books.some((b) => b.id === parsed.activeBookId)
        ? parsed.activeBookId
        : books[0]?.id ?? null;
    const inputMode: ReadingInputMode = parsed.inputMode === "delta" ? "delta" : "page";
    const activeTab: ReadingTab =
      parsed.activeTab === "toc" ||
      parsed.activeTab === "log" ||
      parsed.activeTab === "calendar"
        ? parsed.activeTab
        : "pace";
    return { books, activeBookId, inputMode, activeTab };
  } catch {
    return null;
  }
}

function writeLocalState(uid: string, state: ReadingAppState): void {
  try {
    localStorage.setItem(`${LOCAL_STATE_KEY_PREFIX}${uid}`, JSON.stringify(state));
  } catch {
    // Fallback silencioso caso o navegador restrinja armazenamento local
  }
}

function mapRowToBook(row: Record<string, any>): ReadingBook {
  return recalculateSessionBounds(
    normalizeBook({
      id: row.id,
      title: row.title,
      author: row.author ?? "",
      edition: row.edition ?? "",
      quote: row.quote ?? "",
      firstPage: Number(row.first_page ?? 1),
      lastPage: Number(row.last_page ?? 200),
      startDate: String(row.start_date ?? toDateStr()),
      targetDate: String(row.target_date ?? addDays(toDateStr(), 30)),
      sections: Array.isArray(row.sections) ? row.sections : [],
      sessions: Array.isArray(row.sessions) ? row.sessions : [],
      updatedAt: row.updated_at,
    })
  );
}

function bookToRow(uid: string, book: ReadingBook) {
  return {
    id: ensureUuid(book.id),
    user_id: uid,
    title: book.title,
    author: book.author,
    edition: book.edition,
    quote: book.quote,
    first_page: book.firstPage,
    last_page: book.lastPage,
    start_date: book.startDate,
    target_date: book.targetDate,
    sections: book.sections as unknown as Record<string, unknown>[],
    sessions: book.sessions as unknown as Record<string, unknown>[],
  };
}

export async function loadAppState(uid: string): Promise<ReadingAppState> {
  if (!uid) return EMPTY_STATE;

  try {
    const [booksRes, prefsRes] = await Promise.all([
      supabase
        .from("reading_books")
        .select("*")
        .eq("user_id", uid)
        .order("updated_at", { ascending: false }),
      supabase
        .from("reading_preferences")
        .select("*")
        .eq("user_id", uid)
        .maybeSingle(),
    ]);

    if (booksRes.error) {
      console.warn("[reading_books] load fallback to local:", booksRes.error.message);
      return readLocalState(uid) ?? EMPTY_STATE;
    }

    const books = (booksRes.data ?? []).map((row) =>
      mapRowToBook(row as unknown as Record<string, any>)
    );

    const prefsRow = !prefsRes.error ? prefsRes.data : null;
    if (prefsRes.error) {
      console.warn("[reading_preferences] load warning:", prefsRes.error.message);
    }

    const inputMode: ReadingInputMode =
      prefsRow?.input_mode === "delta" ? "delta" : "page";
    const activeTab: ReadingTab =
      prefsRow?.active_tab === "toc" ||
      prefsRow?.active_tab === "log" ||
      prefsRow?.active_tab === "calendar"
        ? prefsRow.active_tab
        : "pace";

    const activeBookId =
      prefsRow?.active_book_id && books.some((b) => b.id === prefsRow.active_book_id)
        ? prefsRow.active_book_id
        : books[0]?.id ?? null;

    const next: ReadingAppState = {
      books,
      activeBookId,
      inputMode,
      activeTab,
    };
    writeLocalState(uid, next);
    return next;
  } catch {
    return readLocalState(uid) ?? EMPTY_STATE;
  }
}

export interface SaveAppStateOptions {
  upsertBooks?: ReadingBook[];
  deleteBookIds?: string[];
  savePrefs?: boolean;
}

export async function saveAppState(
  uid: string,
  state: ReadingAppState,
  options: SaveAppStateOptions = {}
): Promise<void> {
  if (!uid) return;
  writeLocalState(uid, state);

  const { upsertBooks, deleteBookIds, savePrefs = true } = options;

  try {
    if (deleteBookIds && deleteBookIds.length > 0) {
      const { error } = await supabase
        .from("reading_books")
        .delete()
        .in("id", deleteBookIds)
        .eq("user_id", uid);
      if (error) {
        console.warn("[reading_books] delete fallback local:", error.message);
      }
    }

    if (upsertBooks && upsertBooks.length > 0) {
      const rows = upsertBooks.map((b) => bookToRow(uid, b));
      const { error } = await supabase
        .from("reading_books")
        .upsert(rows as never, { onConflict: "id" });
      if (error) {
        console.warn("[reading_books] upsert fallback local:", error.message);
      }
    }

    if (savePrefs) {
      const safeActiveId =
        state.activeBookId && state.books.some((b) => b.id === state.activeBookId)
          ? ensureUuid(state.activeBookId)
          : null;
      const { error } = await supabase.from("reading_preferences").upsert(
        {
          user_id: uid,
          active_book_id: safeActiveId,
          input_mode: state.inputMode,
          active_tab: state.activeTab,
        } as never,
        { onConflict: "user_id" }
      );
      if (error) {
        console.warn("[reading_preferences] upsert fallback local:", error.message);
      }
    }
  } catch {
    // Permanece funcional com persistência local
  }
}

export async function extractTocFromPhotos(
  photos: CompressedTocPhoto[]
): Promise<ExtractedTocResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const token = session?.access_token ?? "";
  const response = await fetch("/api/reading/extract-toc", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      photos: photos.map((p) => ({
        mimeType: p.mimeType,
        base64: p.base64,
      })),
    }),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      (typeof body?.error === "string" && body.error) ||
      `Erro HTTP ${response.status} ao analisar o sumário.`;
    throw new Error(message);
  }

  if (!body || !Array.isArray(body.sections) || body.sections.length === 0) {
    throw new Error("Não foi possível identificar capítulos com números de página nessa foto.");
  }

  return body as ExtractedTocResult;
}

export function useReadingData() {
  const { user } = useAuth();
  const uid = user?.id ?? "";
  const [state, setState] = useState<ReadingAppState>(EMPTY_STATE);
  const [loading, setLoading] = useState(true);
  const stateRef = useRef<ReadingAppState>(EMPTY_STATE);
  stateRef.current = state;

  useEffect(() => {
    let active = true;
    if (!uid) {
      setState(EMPTY_STATE);
      setLoading(false);
      return;
    }

    const cached = readLocalState(uid);
    if (cached && cached.books.length > 0) {
      setState(cached);
    }

    setLoading(true);
    loadAppState(uid)
      .then((loaded) => {
        if (!active) return;
        setState(loaded);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [uid]);

  const activeBook = useMemo(() => {
    if (state.books.length === 0) return null;
    return state.books.find((b) => b.id === state.activeBookId) || state.books[0];
  }, [state.books, state.activeBookId]);

  const setInputMode = useCallback(
    (inputMode: ReadingInputMode) => {
      const next: ReadingAppState = { ...stateRef.current, inputMode };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { savePrefs: true });
      }
    },
    [uid]
  );

  const setActiveTab = useCallback(
    (activeTab: ReadingTab) => {
      const next: ReadingAppState = { ...stateRef.current, activeTab };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { savePrefs: true });
      }
    },
    [uid]
  );

  const selectBook = useCallback(
    (bookId: string) => {
      const next: ReadingAppState = { ...stateRef.current, activeBookId: bookId };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { savePrefs: true });
      }
    },
    [uid]
  );

  const saveBook = useCallback(
    (bookInput: Omit<ReadingBook, "id" | "sessions"> & { id?: string | null }) => {
      const cur = stateRef.current;
      const existing = bookInput.id ? cur.books.find((b) => b.id === bookInput.id) : null;

      let savedBook: ReadingBook;
      let nextBooks: ReadingBook[];

      if (existing) {
        savedBook = recalculateSessionBounds(
          normalizeBook({
            ...existing,
            ...bookInput,
            id: existing.id,
            sessions: existing.sessions,
          })
        );
        nextBooks = cur.books.map((b) => (b.id === existing.id ? savedBook : b));
      } else {
        savedBook = recalculateSessionBounds(
          normalizeBook({
            ...bookInput,
            id: createUuid(),
            sessions: [],
          })
        );
        nextBooks = [savedBook, ...cur.books];
      }

      const next: ReadingAppState = {
        ...cur,
        books: nextBooks,
        activeBookId: savedBook.id,
      };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { upsertBooks: [savedBook], savePrefs: true });
      }
      return savedBook;
    },
    [uid]
  );

  const deleteBook = useCallback(
    (bookId: string) => {
      const cur = stateRef.current;
      const nextBooks = cur.books.filter((b) => b.id !== bookId);
      const nextActive =
        cur.activeBookId === bookId ? nextBooks[0]?.id ?? null : cur.activeBookId;
      const next: ReadingAppState = {
        ...cur,
        books: nextBooks,
        activeBookId: nextActive,
      };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { deleteBookIds: [bookId], savePrefs: true });
      }
    },
    [uid]
  );

  const registerSession = useCallback(
    (bookId: string, params: { date: string; pagesRead: number; note: string }) => {
      const cur = stateRef.current;
      const target = cur.books.find((b) => b.id === bookId);
      if (!target) return null;

      const updated = recalculateSessionBounds({
        ...target,
        sessions: [
          ...target.sessions,
          {
            id: makeId("ses"),
            date: params.date,
            startPage: target.firstPage,
            endPage: target.firstPage,
            pagesRead: params.pagesRead,
            note: params.note,
            createdAt: Date.now(),
          },
        ],
      });

      const next: ReadingAppState = {
        ...cur,
        books: cur.books.map((b) => (b.id === bookId ? updated : b)),
      };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { upsertBooks: [updated], savePrefs: false });
      }
      return updated;
    },
    [uid]
  );

  const removeSession = useCallback(
    (bookId: string, sessionId: string) => {
      const cur = stateRef.current;
      const target = cur.books.find((b) => b.id === bookId);
      if (!target) return null;

      const updated = recalculateSessionBounds({
        ...target,
        sessions: target.sessions.filter((s) => s.id !== sessionId),
      });

      const next: ReadingAppState = {
        ...cur,
        books: cur.books.map((b) => (b.id === bookId ? updated : b)),
      };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { upsertBooks: [updated], savePrefs: false });
      }
      return updated;
    },
    [uid]
  );

  const resetBookSessions = useCallback(
    (bookId: string) => {
      const cur = stateRef.current;
      const target = cur.books.find((b) => b.id === bookId);
      if (!target) return;

      const updated: ReadingBook = { ...target, sessions: [] };
      const next: ReadingAppState = {
        ...cur,
        books: cur.books.map((b) => (b.id === bookId ? updated : b)),
      };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { upsertBooks: [updated], savePrefs: false });
      }
    },
    [uid]
  );

  const updateBookSettings = useCallback(
    (
      bookId: string,
      patch: {
        firstPage: number;
        lastPage: number;
        startDate: string;
        targetDate: string;
      }
    ) => {
      const cur = stateRef.current;
      const target = cur.books.find((b) => b.id === bookId);
      if (!target) return null;

      const updated = recalculateSessionBounds({
        ...target,
        ...patch,
      });
      const next: ReadingAppState = {
        ...cur,
        books: cur.books.map((b) => (b.id === bookId ? updated : b)),
      };
      setState(next);
      if (uid) {
        void saveAppState(uid, next, { upsertBooks: [updated], savePrefs: false });
      }
      return updated;
    },
    [uid]
  );

  const importBackupPayload = useCallback(
    (rawJson: string) => {
      const data = JSON.parse(rawJson) as Record<string, any>;
      const cur = stateRef.current;

      let importedBooks: ReadingBook[] = [];
      let nextActiveId: string | null = null;

      if (Array.isArray(data.books) && data.books.length > 0) {
        const idMap = new Map<string, string>();
        importedBooks = data.books.map((b: Partial<ReadingBook>) => {
          const prevId = String(b.id || "");
          const norm = recalculateSessionBounds(normalizeBook(b));
          if (prevId) idMap.set(prevId, norm.id);
          return norm;
        });
        const mappedActive = data.activeBookId
          ? idMap.get(String(data.activeBookId)) || String(data.activeBookId)
          : null;
        nextActiveId =
          mappedActive && importedBooks.some((b) => b.id === mappedActive)
            ? mappedActive
            : importedBooks[0]?.id ?? null;

        const replacedIds = cur.books
          .map((b) => b.id)
          .filter((id) => !importedBooks.some((ib) => ib.id === id));

        const next: ReadingAppState = {
          ...cur,
          books: importedBooks,
          activeBookId: nextActiveId,
        };
        setState(next);
        if (uid) {
          void saveAppState(uid, next, {
            upsertBooks: importedBooks,
            deleteBookIds: replacedIds,
            savePrefs: true,
          });
        }
        return importedBooks.length;
      }

      if (Array.isArray(data.sessions)) {
        const single = recalculateSessionBounds(
          normalizeBook({
            id: createUuid(),
            title: String(data.book || "Livro importado"),
            firstPage: Number(data.firstPage || 1),
            lastPage: Number(data.lastPage || 200),
            startDate: String(data.startDate || toDateStr()),
            targetDate: String(data.targetDate || addDays(toDateStr(), 30)),
            sections: Array.isArray(data.sections) ? data.sections : [],
            sessions: data.sessions,
          })
        );
        const nextBooks = [single, ...cur.books];
        const next: ReadingAppState = {
          ...cur,
          books: nextBooks,
          activeBookId: single.id,
        };
        setState(next);
        if (uid) {
          void saveAppState(uid, next, { upsertBooks: [single], savePrefs: true });
        }
        return 1;
      }

      throw new Error("Formato não reconhecido para o Caderno de Leitura.");
    },
    [uid]
  );

  return {
    state,
    books: state.books,
    activeBook,
    loading,
    inputMode: state.inputMode,
    activeTab: state.activeTab,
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
  };
}
