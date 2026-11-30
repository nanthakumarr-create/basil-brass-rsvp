import type { Metadata } from "next";
import { UploadForm } from "@/components/upload-form";
import { Card, CardHead, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "New event" };

const SAMPLES: { file: string; title: string; note: string; kind: "valid" | "replies" | "invalid" }[] = [
  { file: "BasilBrass_Input_Template.xlsx", title: "Official template", note: "The school's template: 1 VIP guest, capacity 60, 15 / 45 min.", kind: "valid" },
  { file: "live-demo-dinner.xlsx", title: "Live demo dinner", note: "8 guests, 2-min reminder gap, 6-min window. Best for a live walkthrough.", kind: "valid" },
  { file: "full-scenario-with-replies.xlsx", title: "Every rule in one file", note: "Plus-ones, decline, unclear twice, stop, over capacity, 2 silent VIPs.", kind: "replies" },
  { file: "over-capacity-with-replies.xlsx", title: "Over capacity", note: "5 seats; a VIP replies last but is seated first.", kind: "replies" },
  { file: "invalid-missing-event-sheet.xlsx", title: "Missing sheet", note: "No Event sheet.", kind: "invalid" },
  { file: "invalid-empty-guest-list.xlsx", title: "Empty guest list", note: "Headers only.", kind: "invalid" },
  { file: "invalid-guest-without-email.xlsx", title: "Guest with no email", note: "G003 has a blank email.", kind: "invalid" },
  { file: "invalid-no-host-email.xlsx", title: "No host email", note: "Event row has no host_email.", kind: "invalid" },
];

export default function UploadPage() {
  return (
    <div>
      <PageHead eyebrow={<><span className="rule-brass" /> New event</>} title="Upload a guest list">
        One workbook per event. The file is checked before anything goes out.
      </PageHead>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="self-start">
          <UploadForm />
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHead title="What the file needs" />
            <div className="space-y-3 text-[13px]">
              <div>
                <div className="mb-1 font-medium">Sheet “Guests”</div>
                <code className="block rounded-md border border-line bg-paper px-2.5 py-1.5 font-mono text-[12px] text-ink-2">guest_id · name · email · vip (Yes/No)</code>
              </div>
              <div>
                <div className="mb-1 font-medium">Sheet “Event” (one row)</div>
                <code className="block rounded-md border border-line bg-paper px-2.5 py-1.5 font-mono text-[12px] leading-relaxed text-ink-2">
                  event_id · event_name · venue_capacity · host_email · reminder_gap_minutes · rsvp_window_minutes
                </code>
              </div>
              <div>
                <div className="mb-1 font-medium">Optional sheet “Replies”</div>
                <code className="block rounded-md border border-line bg-paper px-2.5 py-1.5 font-mono text-[12px] text-ink-2">guest_id · reply · minute</code>
                <p className="mt-1 text-[12.5px] text-muted">For instant runs: what each guest replies and when (minutes after the first email).</p>
              </div>
            </div>
          </Card>
          <Card>
            <CardHead title="Sample files" hint="Download, then drop one into the box." />
            <ul className="-my-1 divide-y divide-line">
              {SAMPLES.map((s) => (
                <li key={s.file} className="py-2">
                  <a href={`/samples/${s.file}`} download className="focus-ring group flex items-start gap-2.5 rounded">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.kind === "invalid" ? "bg-brick" : s.kind === "replies" ? "bg-brass" : "bg-basil"}`}
                      aria-hidden
                    />
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium group-hover:underline decoration-line-2 underline-offset-2">{s.title}</span>
                      <span className="block text-[12.5px] leading-snug text-muted">{s.note}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-basil" /> valid</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brass" /> valid + replies</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brick" /> should be rejected</span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
