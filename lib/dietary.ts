// Turns whatever the model extracted ("veg", "no gluten", "my wife is vegan") into a fixed
// set of labels, so the host's count isn't split across spellings. Plain code, no AI.

const RULES: [RegExp, string][] = [
  [/\bjain\b/i, "Jain"],
  [/\bvegan\b|plant[- ]?based/i, "Vegan"],
  [/egg(etarian|itarian)|\beggs? ok\b/i, "Eggetarian"],
  [/\bnon[- ]?veg|\bmeat\b|chicken|mutton/i, "Non-vegetarian"],
  [/\bveg(etarian|gie|gy)?\b|\bpure veg\b/i, "Vegetarian"],
  [/gluten|coeliac|celiac|wheat/i, "Gluten-free"],
  [/\bnut|peanut|almond|cashew|tree ?nut/i, "Nut allergy"],
  [/lactose|dairy|\bmilk\b/i, "Dairy-free"],
  [/shellfish|prawn|shrimp|crab|seafood/i, "Shellfish allergy"],
  [/\bno egg|egg allergy|egg[- ]?free|eggless/i, "Egg-free"],
  [/halal/i, "Halal"],
  [/kosher/i, "Kosher"],
  [/diabet|sugar[- ]?free|no sugar/i, "Diabetic"],
  [/onion|garlic/i, "No onion/garlic"],
  [/keto/i, "Keto"],
  [/pescat/i, "Pescatarian"],
  [/no beef|beef/i, "No beef"],
  [/no pork|pork/i, "No pork"],
];

const NONE = /^(none|no|nil|nothing|n\/?a|no requirements?|no restrictions?|anything|all good|-)$/i;

export function normaliseDietary(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const raw of items.slice(0, 20)) {
    if (typeof raw !== "string") continue;
    const s = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!s || NONE.test(s)) continue;
    // "egg allergy" must not become Eggetarian: check egg-free first.
    if (/\bno egg|egg allergy|egg[- ]?free|eggless/i.test(s)) {
      out.push("Egg-free");
      continue;
    }
    const hit = RULES.find(([re]) => re.test(s));
    out.push(hit ? hit[1] : s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
  }
  return out;
}

export function countDietary(lists: string[][]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const list of lists) for (const d of list) counts[d] = (counts[d] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}
