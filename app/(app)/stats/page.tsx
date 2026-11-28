import type { Metadata } from "next";
import Link from "next/link";
import { BookCover } from "@/components/book-cover";
import { MinutesBars, StreakHeatmap } from "@/components/stats/charts";
import { GoalRing } from "@/components/stats/goal-ring";
import { formatDuration, percentRead } from "@/lib/book/progress-math";
import { loadStats } from "@/lib/stats/load";
import { requireUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Stats" };

/** One line of the reading ledger: label, a dotted leader, and the figure, like a library card. */
function Entry({ label, value, unit }: { label: string; value: React.ReactNode; unit: string }) {
  return (
    <div className="flex items-baseline gap-3 py-3">
      <dt className="shrink-0 text-[15px] text-muted-foreground">{label}</dt>
      <span className="min-w-6 flex-1 -translate-y-1 border-b border-dotted border-foreground/25" aria-hidden />
      <dd className="shrink-0">
        <span className="tabular font-serif text-2xl">{value}</span> <span className="text-sm text-muted-foreground">{unit}</span>
      </dd>
    </div>
  );
}

export default async function StatsPage() {
  const { supabase } = await requireUser();
  const s = await loadStats(supabase);
  const reading = s.books.filter((b) => !b.finished && b.percent > 0);

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-6 sm:px-8 md:py-10">
      <h1 className="font-serif text-3xl sm:text-4xl">Your listening</h1>

      <section className="mt-6 flex items-center gap-4 rounded-2xl border border-border bg-card p-4">
        <GoalRing minutes={s.todayMinutes} goal={s.goal} size={72} />
        <div>
          <p className="font-medium">
            {s.todayMinutes >= s.goal ? "Today's goal is done." : `${Math.max(0, Math.ceil(s.goal - s.todayMinutes))} minutes to go today.`}
          </p>
          <p className="text-sm text-muted-foreground">
            Goal: {s.goal} minutes a day.{" "}
            <Link href="/settings" className="underline underline-offset-2">
              Change it
            </Link>
          </p>
        </div>
      </section>

      <section className="mt-4 rounded-2xl border border-border bg-card px-4 py-1 sm:px-6" aria-labelledby="ledger">
        <h2 id="ledger" className="sr-only">
          Your reading ledger
        </h2>
        <dl className="divide-y divide-border/60">
          <Entry label="Current streak" value={s.streak} unit={s.streak === 1 ? "day" : "days"} />
          <Entry label="Best streak" value={s.best} unit={s.best === 1 ? "day" : "days"} />
          <Entry
            label="Listened, all time"
            value={s.totalSeconds >= 3600 ? Math.round((s.totalSeconds / 3600) * 10) / 10 : Math.round(s.totalSeconds / 60)}
            unit={s.totalSeconds >= 3600 ? "hours" : "minutes"}
          />
          <Entry label="Books finished" value={s.finished} unit={s.finished === 1 ? "book" : "books"} />
        </dl>
      </section>

      <section className="mt-8 rounded-2xl border border-border bg-card p-4 sm:p-6" aria-labelledby="days">
        <h2 id="days" className="font-serif text-xl">
          Last 14 days
        </h2>
        <p className="text-sm text-muted-foreground">Minutes listened each day</p>
        <div className="mt-4">
          <MinutesBars data={s.last14} goal={s.goal} />
        </div>
      </section>

      <section className="mt-4 rounded-2xl border border-border bg-card p-4 sm:p-6" aria-labelledby="weeks">
        <h2 id="weeks" className="font-serif text-xl">
          12 weeks
        </h2>
        <div className="mt-4">
          <StreakHeatmap weeks={s.weeks} goal={s.goal} today={s.today} />
        </div>
      </section>

      <section className="mt-4 rounded-2xl border border-border bg-card p-4 sm:p-6" aria-labelledby="books">
        <h2 id="books" className="font-serif text-xl">
          Books in progress
        </h2>
        {reading.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Start a book and its progress shows here.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-5">
            {reading.map((b) => (
              <li key={b.id}>
                <Link href={`/book/${b.id}`} className="press-card flex items-center gap-4 rounded-lg">
                  <BookCover id={b.id} title={b.title} coverPath={b.coverPath} progress={b.percent} size="sm" className="w-12" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-serif text-lg leading-snug">{b.title}</span>
                    <span className="tabular mt-1 block text-sm text-muted-foreground">
                      {percentRead(b.percent)}% read · {formatDuration(b.secondsLeft)} left
                    </span>
                    <span
                      className="mt-2 block h-1 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuenow={percentRead(b.percent)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${b.title} progress`}
                    >
                      <span className="block h-full rounded-full bg-chart-mark" style={{ width: `${b.percent * 100}%` }} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
