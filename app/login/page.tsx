import type { Metadata } from "next";
import { LogoMark } from "@/components/logo-mark";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

/** The way in: a cloth-bound front board with the stamped mark, like the covers on your shelf. */
export default function LoginPage() {
  return (
    <main className="pt-safe flex min-h-dvh items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm">
        <div
          className="cloth relative isolate overflow-hidden rounded-2xl px-6 pt-11 pb-9 text-center shadow-[0_22px_48px_-24px_rgb(0_0_0/0.7)]"
          style={{ ["--cloth" as string]: "#1e4636" }}
        >
          <div className="pointer-events-none absolute inset-[6%] rounded-[3px] border border-[#e2c373]/35" aria-hidden />
          <div className="ribbon-tail absolute top-0 right-[9%] h-[34%] w-3 bg-ribbon shadow-[1px_0_2px_rgb(0_0_0/0.4)]" aria-hidden />
          <LogoMark className="relative mx-auto h-14" />
          <h1 className="foil-text relative mt-4 font-serif text-[2.6rem] leading-none italic">Pageturn</h1>
          <p className="relative mt-3 text-[15px] text-[#ede6d3]/80">Your PDFs, read aloud. Pick up where you left off.</p>
        </div>
        <div className="mt-8">
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
