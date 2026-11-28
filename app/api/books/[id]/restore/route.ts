import { HttpError, jsonError } from "@/lib/http";
import { requireUser } from "@/lib/supabase/server";

/** Takes a book out of Recently deleted and puts it back on the shelf, with everything it had. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { supabase } = await requireUser();
    const { id } = await ctx.params;
    const { data, error } = await supabase.from("ab_books").update({ deleted_at: null }).eq("id", id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "That book was already removed for good.");
    return Response.json({ restored: true });
  } catch (e) {
    return jsonError(e);
  }
}
