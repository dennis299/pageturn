-- Recently deleted: deleting a book moves it to a bin for 30 days instead of erasing it.
-- A binned book keeps its audio, bookmarks, place and listening history, and can be restored.
-- After 30 days (or "Delete forever") the app removes it for good (lib/book/delete.ts).
alter table public.ab_books add column if not exists deleted_at timestamptz;
create index if not exists ab_books_deleted on public.ab_books (user_id, deleted_at) where deleted_at is not null;
