import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export const OPEN_ANTI_HABITS_EVENT = "ascend:open-anti-habits";

interface AntiHabitsContextValue {
  isOpen: boolean;
  activeDate: Date;
  setActiveDate: (date: Date) => void;
  openModal: (initialDate?: Date) => void;
  closeModal: () => void;
}

const AntiHabitsContext = createContext<AntiHabitsContextValue | null>(null);

export function dispatchOpenAntiHabitsModal(initialDate?: Date) {
  window.dispatchEvent(
    new CustomEvent(OPEN_ANTI_HABITS_EVENT, {
      detail: initialDate ? { initialDate } : undefined,
    })
  );
}

export function AntiHabitsProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeDate, setActiveDate] = useState<Date>(() => new Date());

  const openModal = useCallback((initialDate?: Date) => {
    setActiveDate(initialDate ?? new Date());
    setIsOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsOpen(false);
  }, []);

  useEffect(() => {
    const handleOpenEvent = (event: Event) => {
      const custom = event as CustomEvent<{ initialDate?: Date } | undefined>;
      openModal(custom.detail?.initialDate);
    };
    window.addEventListener(OPEN_ANTI_HABITS_EVENT, handleOpenEvent);
    return () => {
      window.removeEventListener(OPEN_ANTI_HABITS_EVENT, handleOpenEvent);
    };
  }, [openModal]);

  return (
    <AntiHabitsContext.Provider
      value={{
        isOpen,
        activeDate,
        setActiveDate,
        openModal,
        closeModal,
      }}
    >
      {children}
    </AntiHabitsContext.Provider>
  );
}

export function useAntiHabitsModal(): AntiHabitsContextValue {
  const ctx = useContext(AntiHabitsContext);
  if (!ctx) {
    throw new Error("useAntiHabitsModal must be used inside AntiHabitsProvider");
  }
  return ctx;
}
