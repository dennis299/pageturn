import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET } from "@/lib/env";

/** How long a deleted book waits in Recently deleted before it is removed for good. */
export const BIN_DAYS = 30;

/** Removes a book for good: its audio, PDF and cover in storage, then the rows (chapters, parts, progress, bookmarks cascade). */
export async function purgeBook(supabase: SupabaseClient, userId: string, bookId: string): Promise<void> {
  const folder = `${userId}/${bookId}`;
  for (;;) {
    const { data: files } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 });
    if (!files?.length) break;
    const { error } = await supabase.storage.from(BUCKET).remove(files.map((f) => `${folder}/${f.name}`));
    if (error) throw error;
    if (files.length < 1000) break;
  }
  const { error } = await supabase.from("ab_books").delete().eq("id", bookId);
  if (error) throw error;
}

/** Removes for good the books that have been in Recently deleted for more than 30 days. */
export async function purgeExpired(supabase: SupabaseClient, userId: string): Promise<void> {
  const cutoff = new Date(Date.now() - BIN_DAYS * 86_400_000).toISOString();
  const { data } = await supabase.from("ab_books").select("id").not("deleted_at", "is", null).lt("deleted_at", cutoff);
  for (const b of data ?? []) await purgeBook(supabase, userId, b.id).catch(() => {});
}
