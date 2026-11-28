import { z } from "zod";
import { BUCKET } from "@/lib/env";
import { purgeBook } from "@/lib/book/delete";
import { HttpError, jsonError } from "@/lib/http";
import { requireUser } from "@/lib/supabase/server";

const Patch = z
  .object({
    title: z.string().trim().min(1).max(300),
    author: z.string().trim().max(200).nullable(),
    coverPath: z.string().max(300).nullable(),
    coverColor: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable(),
  })
  .partial();

/** Changes a book's details: its title, author, or cover photo. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/books/[id]">) {
  try {
    const { supabase, user } = await requireUser();
    const { id } = await ctx.params;
    const b = Patch.parse(await request.json());

    const { data: book, error: findErr } = await supabase.from("ab_books").select("id,cover_path").eq("id", id).maybeSingle();
    if (findErr) throw findErr;
    if (!book) throw new HttpError(404, "Book not found.");

    const patch: Record<string, string | null> = {};
    if (b.title !== undefined) patch.title = b.title;
    if (b.author !== undefined) patch.author = b.author || null;
    if (b.coverPath !== undefined) {
      // A cover must be a file in this book's own folder.
      if (b.coverPath !== null && !b.coverPath.startsWith(`${user.id}/${id}/cover-`)) throw new HttpError(400, "That cover doesn't belong to this book.");
      patch.cover_path = b.coverPath;
      patch.cover_color = b.coverPath === null ? null : (b.coverColor ?? null);
    } else if (b.coverColor !== undefined) {
      patch.cover_color = b.coverColor;
    }
    if (!Object.keys(patch).length) throw new HttpError(400, "Nothing to change.");

    const { data: saved, error } = await supabase.from("ab_books").update(patch).eq("id", id).select("id,title,author,cover_path,cover_color").single();
    if (error) throw error;
    // The photo that was replaced isn't needed any more.
    if (b.coverPath !== undefined && book.cover_path && book.cover_path !== b.coverPath) {
      await supabase.storage.from(BUCKET).remove([book.cover_path]).catch(() => {});
    }
    return Response.json({ book: saved });
  } catch (e) {
    if (e instanceof z.ZodError) return Response.json({ error: "Those details aren't valid." }, { status: 400 });
    return jsonError(e);
  }
}

/**
 * Deletes a book. Normally it moves to Recently deleted (Settings), where it can be restored for
 * 30 days with everything intact. `?forever=1` removes it for good: its files, then its rows.
 */
export async function DELETE(request: Request, ctx: RouteContext<"/api/books/[id]">) {
  try {
    const { supabase, user } = await requireUser();
    const { id } = await ctx.params;
    if (new URL(request.url).searchParams.get("forever") === "1") {
      await purgeBook(supabase, user.id, id);
      return Response.json({ deleted: true });
    }
    const { data, error } = await supabase.from("ab_books").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "That book isn't on your shelf any more.");
    return Response.json({ binned: true });
  } catch (e) {
    return jsonError(e);
  }
}
