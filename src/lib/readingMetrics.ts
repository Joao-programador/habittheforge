import type {
  BookMetrics,
  CompressedTocPhoto,
  ComputedReadingSection,
  ReadingBook,
  ReadingSection,
  ReadingSession,
} from "@/types/reading";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function createUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function ensureUuid(value?: string | null): string {
  return isValidUuid(value) ? value : createUuid();
}

export function makeId(prefix = "id"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function toDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDateStr(str: string): Date {
  if (!str || typeof str !== "string") return new Date();
  const parts = str.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return new Date();
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

export function diffDays(fromStr: string, toStr: string): number {
  const a = parseDateStr(fromStr);
  const b = parseDateStr(toStr);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

export function addDays(dateStr: string, days: number): string {
  const dt = parseDateStr(dateStr);
  dt.setDate(dt.getDate() + days);
  return toDateStr(dt);
}

export function formatFullDatePt(dateStr: string): string {
  const dt = parseDateStr(dateStr);
  const formatted = dt.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatShortDatePt(dateStr: string): string {
  const dt = parseDateStr(dateStr);
  const day = dt.getDate();
  const month = dt.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
  return `${day} ${month}`;
}

export function deriveShortLabel(label: string, fallbackIndex: number): string {
  const clean = String(label || "").trim();
  if (!clean) return String(fallbackIndex + 1);
  const matchNum = clean.match(
    /^(?:parte|cap[ií]tulo|cap\.?|livro|se[çc][ãa]o|ato)\s+([IVXLCDM]+|\d+)/i
  );
  if (matchNum) return matchNum[1].toUpperCase();
  if (clean.length <= 5) return clean;
  return String(fallbackIndex + 1);
}

export function computeNormalizedSections(
  rawSections: ReadingSection[],
  firstPage: number,
  lastPage: number
): ComputedReadingSection[] {
  const included = (Array.isArray(rawSections) ? rawSections : [])
    .filter((s) => s && s.included !== false && Number.isFinite(Number(s.startPage)))
    .map((s, idx) => ({
      id: s.id || makeId("sec"),
      label: String(s.label || `Cap. ${idx + 1}`).trim(),
      shortLabel: s.shortLabel ? String(s.shortLabel).trim() : deriveShortLabel(s.label, idx),
      title: String(s.title || "").trim(),
      startPage: Math.max(1, Math.round(Number(s.startPage))),
      subchaptersCount: Number(s.subchaptersCount) > 0 ? Math.round(Number(s.subchaptersCount)) : 0,
      included: true,
    }))
    .sort((a, b) => a.startPage - b.startPage);

  if (included.length === 0) {
    return [
      {
        id: "sec-full",
        index: 0,
        label: "Texto integral",
        shortLabel: "1",
        title: "Leitura contínua",
        startPage: firstPage,
        endPage: lastPage,
        pagesCount: Math.max(1, lastPage - firstPage + 1),
        subchaptersCount: 0,
        avgPagesPerChapter: 0,
        included: true,
        isFallback: true,
      },
    ];
  }

  const mapped: ComputedReadingSection[] = [];
  for (let i = 0; i < included.length; i += 1) {
    const cur = included[i];
    const start = i === 0 && cur.startPage < firstPage ? firstPage : cur.startPage;
    if (start > lastPage) continue;

    const next = included[i + 1];
    const end = next
      ? Math.min(lastPage, Math.max(start, next.startPage - 1))
      : Math.max(start, lastPage);

    const pagesCount = Math.max(1, end - start + 1);
    mapped.push({
      ...cur,
      index: mapped.length,
      startPage: start,
      endPage: end,
      pagesCount,
      avgPagesPerChapter: cur.subchaptersCount > 0 ? pagesCount / cur.subchaptersCount : 0,
    });
  }

  if (mapped.length === 0) {
    return [
      {
        id: "sec-full",
        index: 0,
        label: "Texto integral",
        shortLabel: "1",
        title: "Leitura contínua",
        startPage: firstPage,
        endPage: lastPage,
        pagesCount: Math.max(1, lastPage - firstPage + 1),
        subchaptersCount: 0,
        avgPagesPerChapter: 0,
        included: true,
        isFallback: true,
      },
    ];
  }

  if (mapped[0].startPage > firstPage) {
    mapped.unshift({
      id: "sec-prefacio-auto",
      index: 0,
      label: "Início",
      shortLabel: "·",
      title: "Páginas iniciais",
      startPage: firstPage,
      endPage: mapped[0].startPage - 1,
      pagesCount: mapped[0].startPage - firstPage,
      subchaptersCount: 0,
      avgPagesPerChapter: 0,
      included: true,
    });
    mapped.forEach((s, idx) => {
      s.index = idx;
    });
  }

  return mapped;
}

export function normalizeBook(book: Partial<ReadingBook>): ReadingBook {
  const todayStr = toDateStr();
  const firstPage = Math.max(1, Math.round(Number(book.firstPage) || 1));
  const lastPage = Math.max(firstPage + 1, Math.round(Number(book.lastPage) || firstPage + 200));
  const rawSections = Array.isArray(book.sections) ? book.sections : [];
  const rawSessions = Array.isArray(book.sessions) ? book.sessions : [];

  return {
    id: ensureUuid(book.id),
    title: String(book.title || "Livro sem título").trim(),
    author: String(book.author || "").trim(),
    edition: String(book.edition || "").trim(),
    quote: String(book.quote || "").trim(),
    firstPage,
    lastPage,
    startDate: String(book.startDate || todayStr).slice(0, 10),
    targetDate: String(book.targetDate || addDays(todayStr, 30)).slice(0, 10),
    sections: rawSections.map((s, idx) => ({
      id: String(s?.id || makeId("sec")),
      label: String(s?.label || `Cap. ${idx + 1}`).trim(),
      shortLabel: s?.shortLabel ? String(s.shortLabel).trim() : deriveShortLabel(String(s?.label || ""), idx),
      title: String(s?.title || "").trim(),
      startPage: Math.max(1, Math.round(Number(s?.startPage) || firstPage)),
      subchaptersCount: Number(s?.subchaptersCount) > 0 ? Math.round(Number(s.subchaptersCount)) : 0,
      included: s?.included !== false,
    })),
    sessions: rawSessions.map((ses) => ({
      id: String(ses?.id || makeId("ses")),
      date: String(ses?.date || todayStr).slice(0, 10),
      startPage: Math.max(1, Math.round(Number(ses?.startPage) || firstPage)),
      endPage: Math.max(1, Math.round(Number(ses?.endPage) || firstPage)),
      pagesRead: Math.max(0, Math.round(Number(ses?.pagesRead) || 0)),
      note: String(ses?.note || "").trim(),
      createdAt: Number(ses?.createdAt) || Date.now(),
    })),
    updatedAt: book.updatedAt,
  };
}

export function recalculateSessionBounds(book: ReadingBook): ReadingBook {
  const sorted: ReadingSession[] = [...book.sessions]
    .map((s) => ({ ...s }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });

  let cursor = book.firstPage - 1;
  const bounded: ReadingSession[] = [];

  for (const s of sorted) {
    const nextEnd = Math.min(book.lastPage, cursor + s.pagesRead);
    const actualRead = Math.max(0, nextEnd - cursor);
    if (actualRead > 0) {
      bounded.push({
        ...s,
        startPage: cursor + 1,
        endPage: nextEnd,
        pagesRead: actualRead,
      });
      cursor = nextEnd;
    }
  }

  return {
    ...book,
    sessions: bounded,
  };
}

export function formatSectionHeading(
  sec?: { label?: string; title?: string } | null
): string {
  if (!sec) return "Leitura";
  if (sec.title && sec.label && sec.title.toLowerCase() !== sec.label.toLowerCase()) {
    return `${sec.label} · ${sec.title}`;
  }
  return sec.title || sec.label || "Leitura";
}

export function findSectionForPage(
  sections: ComputedReadingSection[],
  page: number
): ComputedReadingSection {
  return (
    sections.find((s) => page >= s.startPage && page <= s.endPage) ||
    (page < sections[0].startPage ? sections[0] : sections[sections.length - 1])
  );
}

export function computeBookMetrics(
  book: ReadingBook,
  todayStr: string = toDateStr()
): BookMetrics {
  const basePage = book.firstPage - 1;
  const total = Math.max(1, book.lastPage - book.firstPage + 1);
  const sections = computeNormalizedSections(book.sections, book.firstPage, book.lastPage);

  const sorted = [...book.sessions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (a.createdAt || 0) - (b.createdAt || 0);
  });

  const pagesReadTotal = Math.min(
    total,
    sorted.reduce((acc, s) => acc + s.pagesRead, 0)
  );
  const currentPage = basePage + pagesReadTotal;
  const remainingPages = Math.max(0, total - pagesReadTotal);
  const percent = total > 0 ? Math.min(100, (pagesReadTotal / total) * 100) : 0;

  const pagesReadToday = sorted
    .filter((s) => s.date === todayStr)
    .reduce((acc, s) => acc + s.pagesRead, 0);

  const pagesReadAtMorning = Math.max(0, pagesReadTotal - pagesReadToday);
  const pageAtStartOfToday = basePage + pagesReadAtMorning;

  const totalDays = Math.max(1, diffDays(book.startDate, book.targetDate) + 1);
  const daysRemainingRaw = diffDays(todayStr, book.targetDate) + 1;
  const daysRemaining = Math.max(1, daysRemainingRaw);
  const isPastDeadline = daysRemainingRaw <= 0;

  const elapsedSinceStart = diffDays(book.startDate, todayStr) + 1;
  const clampedDayIndex = Math.max(1, Math.min(totalDays, elapsedSinceStart));

  const idealPagesReadToday =
    elapsedSinceStart < 1
      ? 0
      : Math.min(total, Math.ceil((total / totalDays) * clampedDayIndex));
  const idealPageToday = basePage + idealPagesReadToday;

  const pagesLeftAtMorning = Math.max(0, total - pagesReadAtMorning);
  const todayTargetDelta =
    remainingPages === 0 && pagesReadToday === 0
      ? 0
      : Math.ceil(pagesLeftAtMorning / daysRemaining);
  const todayTargetPage = Math.min(book.lastPage, pageAtStartOfToday + todayTargetDelta);
  const remainingForToday = Math.max(0, todayTargetPage - currentPage);
  const extraToday = Math.max(0, currentPage - todayTargetPage);

  const daysForNextPace =
    remainingForToday === 0 && daysRemaining > 1 ? daysRemaining - 1 : daysRemaining;
  const neededPace =
    remainingPages === 0 ? 0 : Math.ceil(remainingPages / Math.max(1, daysForNextPace));

  let avgPace = 0;
  let projectedEndDate: string | null = null;
  let daysDeltaVsTarget = 0;

  if (sorted.length > 0 && pagesReadTotal > 0) {
    const firstDate = sorted[0].date < book.startDate ? sorted[0].date : book.startDate;
    const activeWindowDays = Math.max(1, diffDays(firstDate, todayStr) + 1);
    avgPace = pagesReadTotal / activeWindowDays;

    if (remainingPages === 0) {
      projectedEndDate = sorted[sorted.length - 1].date;
    } else if (avgPace > 0) {
      const extraDaysNeeded = Math.ceil(remainingPages / avgPace);
      projectedEndDate = addDays(todayStr, extraDaysNeeded);
    }

    if (projectedEndDate) {
      daysDeltaVsTarget = diffDays(projectedEndDate, book.targetDate);
    }
  }

  const scheduleDiff = pagesReadTotal - idealPagesReadToday;
  const lookupPage =
    pagesReadTotal === 0
      ? book.firstPage
      : Math.max(book.firstPage, Math.min(book.lastPage, currentPage));
  const currentSection = findSectionForPage(sections, lookupPage);
  const targetSectionToday = findSectionForPage(sections, todayTargetPage);
  const nextPageToRead = Math.min(book.lastPage, currentPage + 1);

  let estimatedSubchapter: number | null = null;
  if (pagesReadTotal > 0 && currentSection.subchaptersCount > 0) {
    const span = Math.max(1, currentSection.endPage - currentSection.startPage + 1);
    const pos = Math.max(1, currentPage - currentSection.startPage + 1);
    estimatedSubchapter = Math.max(
      1,
      Math.min(
        currentSection.subchaptersCount,
        Math.round((pos / span) * currentSection.subchaptersCount)
      )
    );
  }

  return {
    book,
    todayStr,
    sorted,
    basePage,
    totalReadingPages: total,
    pagesReadTotal,
    currentPage,
    nextPageToRead,
    remainingPages,
    percent,
    pagesReadToday,
    pagesReadAtMorning,
    pageAtStartOfToday,
    totalDays,
    daysRemainingRaw,
    daysRemaining,
    isPastDeadline,
    idealPagesReadToday,
    idealPageToday,
    todayTargetDelta,
    todayTargetPage,
    remainingForToday,
    extraToday,
    neededPace,
    avgPace,
    projectedEndDate,
    daysDeltaVsTarget,
    scheduleDiff,
    sections,
    currentSection,
    targetSectionToday,
    estimatedSubchapter,
  };
}

export function compressImageFile(
  file: File,
  maxDim = 1600,
  quality = 0.86
): Promise<CompressedTocPhoto> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Falha ao ler arquivo de imagem."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida ou corrompida."));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Contexto gráfico indisponível para comprimir a imagem."));
          return;
        }
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        const base64 = dataUrl.split(",")[1] || "";
        resolve({
          id: makeId("img"),
          name: file.name || "sumario.jpg",
          mimeType: "image/jpeg",
          dataUrl,
          base64,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
