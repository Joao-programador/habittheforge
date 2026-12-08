export type ReadingInputMode = "page" | "delta";
export type ReadingTab = "pace" | "toc" | "log" | "calendar";

export interface ReadingSection {
  id: string;
  label: string;
  shortLabel: string;
  title: string;
  startPage: number;
  subchaptersCount: number;
  included: boolean;
}

export interface ComputedReadingSection extends ReadingSection {
  index: number;
  endPage: number;
  pagesCount: number;
  avgPagesPerChapter: number;
  isFallback?: boolean;
}

export interface ReadingSession {
  id: string;
  date: string; // YYYY-MM-DD
  startPage: number;
  endPage: number;
  pagesRead: number;
  note: string;
  createdAt: number;
}

export interface ReadingBook {
  id: string;
  title: string;
  author: string;
  edition: string;
  quote: string;
  firstPage: number;
  lastPage: number;
  startDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  sections: ReadingSection[];
  sessions: ReadingSession[];
  updatedAt?: string;
}

export interface ReadingAppState {
  books: ReadingBook[];
  activeBookId: string | null;
  inputMode: ReadingInputMode;
  activeTab: ReadingTab;
}

export interface CompressedTocPhoto {
  id: string;
  name: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  dataUrl: string;
  base64: string;
}

export interface ExtractedTocSection {
  label: string;
  title: string;
  startPage: number;
  subchaptersCount?: number;
  isMainContent: boolean;
}

export interface ExtractedTocResult {
  bookTitle?: string;
  author?: string;
  editionNotes?: string;
  suggestedLastPage?: number;
  sections: ExtractedTocSection[];
}

export interface BookMetrics {
  book: ReadingBook;
  todayStr: string;
  sorted: ReadingSession[];
  basePage: number;
  totalReadingPages: number;
  pagesReadTotal: number;
  currentPage: number;
  nextPageToRead: number;
  remainingPages: number;
  percent: number;
  pagesReadToday: number;
  pagesReadAtMorning: number;
  pageAtStartOfToday: number;
  totalDays: number;
  daysRemainingRaw: number;
  daysRemaining: number;
  isPastDeadline: boolean;
  idealPagesReadToday: number;
  idealPageToday: number;
  todayTargetDelta: number;
  todayTargetPage: number;
  remainingForToday: number;
  extraToday: number;
  neededPace: number;
  avgPace: number;
  projectedEndDate: string | null;
  daysDeltaVsTarget: number;
  scheduleDiff: number;
  sections: ComputedReadingSection[];
  currentSection: ComputedReadingSection;
  targetSectionToday: ComputedReadingSection;
  estimatedSubchapter: number | null;
}
