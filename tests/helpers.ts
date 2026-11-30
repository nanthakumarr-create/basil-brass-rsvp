import * as XLSX from "xlsx";
import type { ClassifyResult } from "../lib/classify";
import type { Classification, EventSettings } from "../lib/types";

export const SETTINGS: EventSettings = { subject_mode: "prefix", count_meaning: "seats", confidence_threshold: 0.6, max_reminders: 2 };

/** Deterministic stand-in for the AI: the test says exactly what each reply "means". */
export function stub(map: Record<string, Partial<Classification>>) {
  return async (text: string): Promise<ClassifyResult> => {
    const c = map[text];
    if (!c) throw new Error(`stub has no answer for "${text}"`);
    return {
      classification: { status: "unclear", plus_ones: 0, dietary: [], confidence: 0.95, ...c },
      classifier: "stub",
    };
  };
}

export function workbook(sheets: Record<string, unknown[][]>): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return out;
}

export const EVENT_HEADER = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
export const GUEST_HEADER = ["guest_id", "name", "email", "vip"];
