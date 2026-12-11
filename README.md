# Paper Trail

**This paper is dead. Point your phone at it.**

Paper Trail turns printed paper into a working interface, in place. Point your phone at a recipe, a restaurant bill, a knitting pattern or a workout sheet. A vision model reads the page and writes [OpenUI Lang](https://www.openui.com), and every control it writes is pinned exactly over the printed text it belongs to:

- **Recipe:** a slider on "Serves 4" rewrites every amount on the page (`2¾ cups` → `5½ cups`), tick boxes go on the steps, and "Bake for 55 minutes" becomes a timer you can tap.
- **Restaurant bill:** tap the lines you ate, set the number of people and the tip, and your share is written next to the total.
- **Knitting pattern:** pick S / M / L / XL, and every `88 (96, 104, 112)` collapses to your size.
- **Workout sheet:** move the training max, and every weight is recalculated. Rest times become timers.

There's no chat. The answer is the paper itself, now interactive.

Built for the OpenUI **Burn The Chat** buildathon (Wildcard track).

## How it works

```
camera frame ──► padded to 1000×1000 ──► /api/scan ──► vision model writes OpenUI Lang ──► <Renderer> pins it on the photo
```

1. **The frame.** The photo is drawn into a 1000×1000 square (`src/paper/image.ts`). Models disagree on box units: Gemini answers on a 0–1000 scale, Kimi in pixels. On a 1000-pixel square both are the same numbers.
2. **The library.** `src/paper/library.tsx` defines 8 OpenUI components. Each one takes a `box` (`[ymin, xmin, ymax, xmax]`, 0–1000):

   | Component | On the paper |
   |---|---|
   | `Ink(text, box)` | new text over a printed number, usually an expression like `@Frac(2.75 * $servings / 4)` |
   | `Slider($var, min, max, step, box, label)` | on "Serves 4", "Training max 80 kg", "Table 12" |
   | `Choice($var, options, box)` | sizes S/M/L, tip % |
   | `Toggle($var, box)` | makes a bill line tappable |
   | `Stepper($var, min, max, box)` | quantities on a price list |
   | `Check(label, box)` | tick box on a step or exercise |
   | `Timer(minutes, box)` | tap-to-start countdown on "55 minutes" |
   | `Note(text, box)` | a computed note in an empty spot ("₹497 each") |

   Two custom functions, `@Frac` (2.75 → "2¾") and `@Num`, plus OpenUI's built-ins (`@Round`…), do the math inside the program. The model writes formulas instead of computing numbers, so values stay right when you move a control.
3. **The program.** The model streams something like this, and the overlay grows line by line while it does:

   ```
   root = Paper("bill", "Table 12", [i1, i4, ppl, tip, tot, share])
   $i1 = true
   $i4 = true
   $people = 3
   $tip = "0"
   i1 = Toggle($i1, [395, 205, 435, 790])
   ppl = Slider($people, 1, 10, 1, [285, 635, 320, 780], $people + " people")
   tot = Ink("₹" + @Round(1491 * (1 + @Num($tip) / 100)), [665, 640, 705, 810])
   share = Note(($i1 || $i4) ? "Your share ₹" + @Round((($i1 ? 320 : 0) + ($i4 ? 180 : 0)) * 1.05 * (1 + @Num($tip) / 100)) : "₹" + @Round(1491 / $people) + " each", [668, 285, 700, 605])
   ```

4. **The overlay.** `<Renderer>` from `@openuidev/react-lang` renders the program inside a container sized to the frame (`container-type: size`). Pins are placed in `cqw`/`cqh` units, so they stay on the paper at any screen size.

### Models

| | Used for | First control on screen |
|---|---|---|
| **Kimi K3.1 Pro** on [Nebius Token Factory](https://tokenfactory.nebius.com) | every scan by default | 2.4–3.4 s |
| **Gemini 4 Hydrogen** via [OpenUI Gateway](https://www.openui.com) | "Careful scan", and fallback when Kimi fails | 6–10 s |

Two details that mattered:
- Kimi sometimes "thinks out loud" in its answer even with thinking off. Asking it to start with `root = Paper(` fixed this in testing. If it still happens, the server spots it on the first line and switches to Gemini.
- The server also stops a model that starts writing the program a second time.

## Run it

```bash
npm install
cp .env.example .env      # then fill in the keys
npm run dev               # http://localhost:3000
npm run dev:https         # for the live camera on a phone (camera needs https)
```

| Variable | What for |
|---|---|
| `NEBIUS_API_KEY` | Kimi K3.1 Pro, the default scanner |
| `THESYS_API_KEY` | OpenUI Gateway (Gemini). Create one with `npx @openuidev/cli@latest generate-api-key` |

With no keys, the app still runs: the samples load saved results.

`npm run generate:paper` rebuilds the prompt spec from the library and checks that every prompt example parses. It also runs before `dev` and `build`.

## Code map

```
src/paper/library.tsx      OpenUI components and functions (the "paper kit")
src/paper/prompt.ts        rules and examples for each kind of paper
src/paper/paper.css        how the pins look (pink "stickers")
src/paper/image.ts         frame padding
src/paper/useScan.ts       streams /api/scan
src/paper/store.ts         papers saved in IndexedDB, on the device only
src/paper/ui/              Home, Camera, Lens (paper view), Stage, CodeView
src/app/api/scan/route.ts  model routing, fallbacks, loop guards, rate limit
public/samples/            sample photos and their saved results (*.oui)
samples-src/               HTML sources of the synthetic sample photos
```

## Privacy

Photos are sent to the model only when you scan. Papers, and the values you set on them, are stored in your browser only.
