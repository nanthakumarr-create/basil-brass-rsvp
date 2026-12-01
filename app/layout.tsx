import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { SideNav, TopNav } from "@/components/nav";
import { GEMINI_MODEL, mailMode } from "@/lib/config";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz", "SOFT"] });

export const metadata: Metadata = {
  title: { default: "Basil & Brass RSVP Desk", template: "%s · Basil & Brass RSVP Desk" },
  description: "Upload a guest list, let the system collect RSVPs by email, and get one reliable Final headcount.",
};

function Wordmark() {
  return (
    <Link href="/" className="focus-ring block rounded-md">
      <div className="display text-[21px] leading-none text-ink">
        Basil <span className="text-brass">&amp;</span> Brass
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-muted">
        <span className="rule-brass" style={{ width: 14 }} /> RSVP desk · Pune
      </div>
    </Link>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  const mode = mailMode();
  const modeText =
    mode === "smart" ? "Live: real addresses get real email; test addresses go to the owner's inbox." : mode === "live" ? "Live: emails go to real recipients." : mode === "outbox" ? "Test mode: every email is logged to the Outbox only." : "Test mode: guest emails are logged only; host emails go to the project inbox.";
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full">
        <div className="mx-auto flex min-h-screen max-w-[1440px]">
          <aside className="paper-grain sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col justify-between border-r border-line px-4 py-6 md:flex">
            <div>
              <div className="px-1.5">
                <Wordmark />
              </div>
              <div className="mt-8">
                <SideNav />
              </div>
            </div>
            <div className="space-y-3 px-1.5 text-[12px] leading-relaxed text-muted">
              <div className="rounded-lg border border-line bg-card/70 p-3">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-ink-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${mode === "live" ? "bg-brick" : "bg-brass"}`} />
                  {mode === "live" ? "Live mail" : "Test mode"}
                </div>
                {modeText}
              </div>
              <div>
                Reply reader: <span className="font-mono text-[11px] text-ink-2">{GEMINI_MODEL}</span>
                <br />
                Never contacts the caterer.
              </div>
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <div className="border-b border-line px-4 pt-4 md:hidden">
              <div className="mb-3">
                <Wordmark />
              </div>
              <TopNav />
            </div>
            <main className="px-4 py-6 md:px-9 md:py-8">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
