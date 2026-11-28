import { jsonError } from "@/lib/http";
import { BIN_DAYS, purgeExpired } from "@/lib/book/delete";
import { requireUser } from "@/lib/supabase/server";

/** What's in Recently deleted, newest first, with the days each book has left. Clears out expired ones first. */
export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    await purgeExpired(supabase, user.id);
    const { data, error } = await supabase
      .from("ab_books")
      .select("id,title,author,cover_path,deleted_at")
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false });
    if (error) throw error;
    const books = (data ?? []).map((b) => ({
      id: b.id as string,
      title: b.title as string,
      author: (b.author as string | null) ?? null,
      coverPath: (b.cover_path as string | null) ?? null,
      daysLeft: Math.max(0, Math.ceil(BIN_DAYS - (Date.now() - Date.parse(b.deleted_at as string)) / 86_400_000)),
    }));
    return Response.json({ books }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
