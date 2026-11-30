// Generates the sample workbooks in public/samples. Run: node scripts/make-samples.mjs
import * as XLSX from "xlsx";
import fs from "node:fs";
import path from "node:path";

const out = path.join(process.cwd(), "public", "samples");
fs.mkdirSync(out, { recursive: true });

const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
const GH = ["guest_id", "name", "email", "vip"];

function save(name, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [sheet, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = rows[0]?.map((_, i) => ({ wch: Math.max(10, ...rows.map((r) => String(r[i] ?? "").length + 2)) }));
    XLSX.utils.book_append_sheet(wb, ws, sheet);
  }
  fs.writeFileSync(path.join(out, name), XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  console.log("wrote", name);
}

const people = [
  ["G001", "Neha Joshi", "Yes"], ["G002", "Arjun Mehta", "No"], ["G003", "Priya Kulkarni", "No"], ["G004", "Vikram Rao", "Yes"],
  ["G005", "Sana Shaikh", "No"], ["G006", "Rohan Deshpande", "No"], ["G007", "Ananya Iyer", "No"], ["G008", "Karan Malhotra", "Yes"],
  ["G009", "Meera Pillai", "No"], ["G010", "Aditya Kapoor", "No"], ["G011", "Isha Banerjee", "No"], ["G012", "Farhan Qureshi", "No"],
];
const guests = (n) => people.slice(0, n).map(([id, name, vip]) => [id, name, `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`, vip]);

// 1. Same shape as the school template (one guest).
save("basilbrass-template.xlsx", { Guests: [GH, ["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"]], Event: [EH, ["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45]] });

// 2. Live demo: short timings so the whole flow fits in a few minutes.
save("live-demo-dinner.xlsx", { Guests: [GH, ...guests(8)], Event: [EH, ["EV-07", "Koregaon Park Client Dinner", 10, "host@example.com", 2, 6]] });

// 3. Every rule in one run (Replies sheet -> instant simulation).
save("full-scenario-with-replies.xlsx", {
  Guests: [GH, ...guests(12)],
  Event: [EH, ["EV-01", "Annual Client Dinner", 8, "host@example.com", 15, 45]],
  Replies: [
    ["guest_id", "reply", "minute"],
    ["G002", "Yes! Will bring my wife. She's vegetarian.", 2],
    ["G003", "Sorry, I'll be travelling that week.", 3],
    ["G005", "maybe, let me check my calendar", 4],
    ["G006", "Count me in, me + 2 colleagues. One is Jain.", 5],
    ["G007", "Please stop emailing me.", 6],
    ["G001", "Yes, coming with my husband. Both vegetarian.", 20],
    ["G005", "still not sure, depends on work", 22],
    ["G009", "Yes, just me. Nut allergy.", 25],
    ["G010", "Yes, bringing my partner", 30],
    ["G011", "Haan, aa rahi hoon. Akeli.", 31],
    // G004 (VIP) and G008 (VIP) never reply -> two ESCALATION emails. G012 never replies -> NO_REPLY.
  ],
});

// 4. Over capacity: VIP replies last but still gets a seat first.
save("over-capacity-with-replies.xlsx", {
  Guests: [GH, ...guests(5)],
  Event: [EH, ["EV-02", "Founders Offsite Dinner", 5, "host@example.com", 10, 30]],
  Replies: [
    ["guest_id", "reply", "minute"],
    ["G002", "Yes, with my wife and son", 1],
    ["G003", "Yes, bringing one friend", 2],
    ["G005", "Coming alone", 3],
    ["G001", "Yes, with my husband", 8],
  ],
});

// 5–8. Invalid files (each should be rejected with a clear message; nothing sent to guests).
save("invalid-missing-event-sheet.xlsx", { Guests: [GH, ...guests(3)] });
save("invalid-empty-guest-list.xlsx", { Guests: [GH], Event: [EH, ["EV-03", "Empty Dinner", 40, "host@example.com", 15, 45]] });
save("invalid-guest-without-email.xlsx", { Guests: [GH, ...guests(2), ["G003", "Priya Kulkarni", "", "No"]], Event: [EH, ["EV-04", "Board Dinner", 40, "host@example.com", 15, 45]] });
save("invalid-no-host-email.xlsx", { Guests: [GH, ...guests(3)], Event: [EH, ["EV-05", "Partner Offsite", 40, "", 15, 45]] });
