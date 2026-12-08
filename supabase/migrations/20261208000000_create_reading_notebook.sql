-- Reading Notebook (Caderno de Leitura) tables for Habit Forge / ASCEND
-- Idempotent migration safe to run directly in Supabase SQL Editor.

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TABLE IF NOT EXISTS public.reading_books (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  edition TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  first_page INTEGER NOT NULL DEFAULT 1,
  last_page INTEGER NOT NULL DEFAULT 200,
  start_date DATE NOT NULL,
  target_date DATE NOT NULL,
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  sessions JSONB NOT NULL DEFAULT '[]'::jsonb,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_reading_books_user_position
  ON public.reading_books(user_id, position);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reading_books TO authenticated;
GRANT ALL ON public.reading_books TO service_role;

ALTER TABLE public.reading_books ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own reading books" ON public.reading_books;
CREATE POLICY "Users manage own reading books"
  ON public.reading_books
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS update_reading_books_updated_at ON public.reading_books;
CREATE TRIGGER update_reading_books_updated_at
  BEFORE UPDATE ON public.reading_books
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.reading_preferences (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  active_book_id TEXT,
  paper_dark_mode BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reading_preferences TO authenticated;
GRANT ALL ON public.reading_preferences TO service_role;

ALTER TABLE public.reading_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own reading preferences" ON public.reading_preferences;
CREATE POLICY "Users manage own reading preferences"
  ON public.reading_preferences
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS update_reading_preferences_updated_at ON public.reading_preferences;
CREATE TRIGGER update_reading_preferences_updated_at
  BEFORE UPDATE ON public.reading_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
