// Sample papers shown on the home screen. Keep title, kind and detail short: they sit in narrow tiles on a 360px phone. `program` is a known-good result, used if a live scan
// fails (no network on stage). Its boxes are relative to the bare photo, not the padded frame.
export type Sample = { id: string; title: string; kind: string; detail: string; image: string; program: string };

export const SAMPLES: Sample[] = [
  { id: "holiday-relish", title: "Holiday Relish", kind: "Recipe", detail: "real photo", image: "/samples/holiday-relish.jpg", program: "/samples/holiday-relish.oui" },
  { id: "menu", title: "Italian menu", kind: "Menu", detail: "translate", image: "/samples/menu.jpg", program: "/samples/menu.oui" },
  { id: "restaurant-bill", title: "Table 12", kind: "Bill", detail: "split it", image: "/samples/restaurant-bill.jpg", program: "/samples/restaurant-bill.oui" },
  { id: "knitting-pattern", title: "Ribbed beanie", kind: "Knitting", detail: "4 sizes", image: "/samples/knitting-pattern.jpg", program: "/samples/knitting-pattern.oui" },
  { id: "workout-sheet", title: "Push day", kind: "Workout", detail: "6 lifts", image: "/samples/workout-sheet.jpg", program: "/samples/workout-sheet.oui" },
  { id: "recipe-card", title: "Banana bread", kind: "Recipe", detail: "4 timers", image: "/samples/recipe-card.jpg", program: "/samples/recipe-card.oui" },
];
