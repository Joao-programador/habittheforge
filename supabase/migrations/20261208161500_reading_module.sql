-- Módulo Caderno de Leitura (/reading): Tabelas reading_books e reading_preferences

create or replace function public.update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql set search_path = public;

-- 1. Estante de livros e sessões de leitura
create table if not exists public.reading_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  author text not null default '',
  edition text not null default '',
  quote text not null default '',
  first_page integer not null default 1 check (first_page >= 1),
  last_page integer not null default 200 check (last_page > first_page),
  start_date date not null default current_date,
  target_date date not null default (current_date + 30),
  sections jsonb not null default '[]'::jsonb,
  sessions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reading_books_user_updated
  on public.reading_books (user_id, updated_at desc);

grant select, insert, update, delete on public.reading_books to authenticated;
grant all on public.reading_books to service_role;

alter table public.reading_books enable row level security;

drop policy if exists "Users manage own reading_books" on public.reading_books;
create policy "Users manage own reading_books"
  on public.reading_books
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists update_reading_books_updated_at on public.reading_books;
create trigger update_reading_books_updated_at
  before update on public.reading_books
  for each row execute function public.update_updated_at_column();

-- 2. Preferências de leitura por usuário (livro ativo, modo de registro e aba)
create table if not exists public.reading_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  active_book_id uuid references public.reading_books(id) on delete set null,
  input_mode text not null default 'page' check (input_mode in ('page', 'delta')),
  active_tab text not null default 'pace' check (active_tab in ('pace', 'toc', 'log', 'calendar')),
  updated_at timestamptz not null default now()
);

grant select, insert, update, delete on public.reading_preferences to authenticated;
grant all on public.reading_preferences to service_role;

alter table public.reading_preferences enable row level security;

drop policy if exists "Users manage own reading_preferences" on public.reading_preferences;
create policy "Users manage own reading_preferences"
  on public.reading_preferences
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists update_reading_preferences_updated_at on public.reading_preferences;
create trigger update_reading_preferences_updated_at
  before update on public.reading_preferences
  for each row execute function public.update_updated_at_column();

-- 3. Realtime (sincronização opcional entre dispositivos)
do $$
begin
  alter publication supabase_realtime add table public.reading_books;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.reading_preferences;
exception
  when duplicate_object then null;
end $$;
