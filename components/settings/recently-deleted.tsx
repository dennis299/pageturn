"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BookCover } from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Binned = { id: string; title: string; author: string | null; coverPath: string | null; daysLeft: number };

/** Settings → Recently deleted: books you deleted in the last 30 days, ready to restore. */
export function RecentlyDeleted() {
  const router = useRouter();
  const [books, setBooks] = useState<Binned[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [forever, setForever] = useState<Binned | null>(null);

  useEffect(() => {
    fetch("/api/books/deleted", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { books: [] }))
      .then((j) => setBooks(j.books ?? []))
      .catch(() => setBooks([]));
  }, []);

  async function restore(b: Binned) {
    setBusy(b.id);
    const r = await fetch(`/api/books/${b.id}/restore`, { method: "POST" }).catch(() => null);
    setBusy(null);
    if (!r?.ok) return toast.error("Couldn't restore it. Check your connection and try again.");
    setBooks((xs) => xs?.filter((x) => x.id !== b.id) ?? null);
    toast.success(`“${b.title}” is back on your shelf`);
    router.refresh();
  }

  async function removeForever(b: Binned) {
    setBusy(b.id);
    const r = await fetch(`/api/books/${b.id}?forever=1`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    if (!r?.ok) return toast.error("Couldn't delete it. Check your connection and try again.");
    setForever(null);
    setBooks((xs) => xs?.filter((x) => x.id !== b.id) ?? null);
    toast.success(`“${b.title}” was deleted for good`);
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-6" aria-labelledby="bin">
      <h2 id="bin" className="font-serif text-xl">
        Recently deleted
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Deleted books wait here for 30 days with their audio, bookmarks and your place, then they&apos;re removed for good.</p>
      <div className="mt-4">
        {books === null ? (
          <p className="text-sm text-muted-foreground">Checking…</p>
        ) : books.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing here.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {books.map((b) => (
              <li key={b.id} className="flex items-center gap-3 py-3">
                <BookCover id={b.id} title={b.title} coverPath={b.coverPath} size="sm" className="w-10" />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-serif leading-snug">{b.title}</span>
                  <span className="tabular block text-xs text-muted-foreground">
                    {b.daysLeft <= 1 ? "Removed for good tomorrow" : `${b.daysLeft} days left`}
                  </span>
                </span>
                <Button variant="outline" className="h-11 shrink-0" onClick={() => restore(b)} disabled={busy === b.id}>
                  {busy === b.id ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Restore
                </Button>
                <Button variant="ghost" size="icon-lg" className="size-11 shrink-0" onClick={() => setForever(b)} aria-label={`Delete ${b.title} for good`}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Dialog open={forever !== null} onOpenChange={(o) => !o && busy === null && setForever(null)}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">Delete “{forever?.title}” for good?</DialogTitle>
            <DialogDescription>Its audio, bookmarks, place and PDF are removed and can&apos;t be brought back.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-12" onClick={() => setForever(null)} disabled={busy !== null}>
              Keep it
            </Button>
            <Button variant="destructive" className="h-12" onClick={() => forever && removeForever(forever)} disabled={busy !== null}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Delete for good
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
