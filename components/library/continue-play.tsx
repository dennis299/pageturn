"use client";
import { Loader2, Pause, Play } from "lucide-react";
import { usePlayer, usePlayerStore } from "@/components/player/player-provider";

/**
 * The play button on the shelf's "Continue" card: it really plays (the rest of the card opens the
 * book). It sits beside the card's link, not inside it, so it is a button of its own.
 */
export function ContinuePlay({ bookId, title }: { bookId: string; title: string }) {
  const store = usePlayerStore();
  const here = usePlayer((s) => s.book?.id === bookId);
  const playing = usePlayer((s) => s.book?.id === bookId && s.playing);
  const waiting = usePlayer((s) => s.book?.id === bookId && s.waiting);
  const busy = playing || waiting;
  return (
    <button
      type="button"
      onClick={() => (here && busy ? store?.pause() : store?.playBook(bookId))}
      className="absolute right-4 bottom-4 z-10 flex size-12 items-center justify-center rounded-full bg-white text-black shadow-[0_6px_18px_-6px_rgb(0_0_0/0.6)] transition-transform hover:scale-105 sm:right-5 sm:bottom-5"
      aria-label={busy ? `Pause ${title}` : `Play ${title}`}
    >
      {waiting ? (
        <Loader2 className="size-5 animate-spin" aria-hidden />
      ) : playing ? (
        <Pause className="size-5 fill-current" aria-hidden />
      ) : (
        <Play className="size-5 translate-x-px fill-current" aria-hidden />
      )}
    </button>
  );
}
