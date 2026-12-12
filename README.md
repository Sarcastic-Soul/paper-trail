# Paper Trail

**This paper is dead. Point your phone at it.**

**Try it: https://paper-trail-openui.vercel.app** (open it on a phone, or tap a sample on the home page)

**Demo video (73 s): https://youtu.be/0kHA67SrSQY**

![A restaurant bill as a photo, and the same bill with live controls](docs/bill-before-after.png)

![A banana bread recipe as a photo, and the same recipe with live controls](docs/banana-bread-before-after.png)

Paper Trail turns printed paper into a working interface, in place. Point your phone at a recipe, a restaurant bill, a knitting pattern, a workout sheet or a menu in another language. A vision model reads the page and writes [OpenUI Lang](https://www.openui.com), and every control it writes is pinned exactly over the printed text it belongs to:

- **Recipe:** a slider on "Serves 4" rewrites every amount on the page (`2¾ cups` → `5½ cups`), tick boxes go on the steps, and "Bake for 55 minutes" becomes a timer you can tap.
- **Restaurant bill:** tap the lines you ate, set the number of people and the tip, and your share is written next to the total.
- **Knitting pattern:** pick S / M / L / XL, and every `88 (96, 104, 112)` collapses to your size.
- **Workout sheet:** move the training max, and every weight is recalculated. Rest times become timers.
- **Menu in another language:** dish names are translated in place, prices are converted with an exchange rate you can adjust, and +/− buttons on each dish keep a running order total.

There's no chat. The answer is the paper itself, now interactive.

**Live camera.** Open the camera and point it at a page:

- **Hold still to scan.** No shutter needed: when the phone holds steady on a page of text for 1.5 s, it scans by itself (you can switch this off, or tap the shutter).
- **Say what you want.** Tap the mic and say "split this 3 ways, I had the paneer" or "make it for 6". The model builds only what serves that request and presets the values from what you said. Follow-ups ("actually we're 4") build on earlier requests. No mic? Type it instead.
- **The controls stay on the paper.** After a scan, the camera keeps running and the controls follow the page as the phone moves. If the page leaves the view, it's found again when it comes back. "Freeze" keeps the photo as a still.

**After a scan.**

- **Share it.** "Share result" sends the numbers that matter ("Table 12 · Your share ₹380 · 3 people") with a picture of the paper and its controls, through the phone's share sheet.
- **It keeps your place.** Ticks, running timers and every value you set are saved with the paper. A timer that ends vibrates and beeps, and the screen stays on while one runs.
- **Samples open instantly** from a saved scan. "Scan it live" runs the model on them for real.

Built for the OpenUI **Burn The Chat** buildathon (Wildcard track).

## How it uses OpenUI

- **A custom component library.** `src/paper/library.tsx` defines 8 components with `defineComponent` (`Ink`, `Slider`, `Choice`, `Toggle`, `Stepper`, `Note`, `Check`, `Timer`), plus a `Paper` root that holds them. Each one is pinned to a box on the photo.
- **`$variables` are the shared state.** A slider writes `$people`, a tip button writes `$tip`, a tapped line writes `$i4`. Any other line can read them.
- **The model writes formulas, not numbers.** A line like `@Round(1491 * (1 + @Num($tip) / 100))` re-runs whenever `$tip` changes, so one slider can change every line that uses it, and the numbers stay right.
- **Custom functions.** `@Frac` (2.75 becomes "2¾") and `@Num` (text to number) are defined with `defineFunction`. The built-in `@Round`, `@Floor` and `@Ceil` do the rounding.
- **It streams.** The model's answer is drawn by `<Renderer>` as it arrives, so controls appear on the paper one line at a time.
- **The prompt is checked.** The system prompt is built from the library. `npm run generate:paper` rebuilds the spec and checks that every example in the prompt still parses against it, so the examples cannot drift from the components.

A real program, from `public/samples/restaurant-bill.oui` (the sample bill, shortened to one line to tap):

```
$people = 2
$i4 = false
$tip = "0"
ppl = Slider($people, 1, 10, 1, [268, 684, 290, 708], $people)
i4 = Toggle($i4, [424, 279, 448, 719])
tip = Choice($tip, ["0", "5", "10"], [712, 288, 733, 500], "Tip %")
tot = Ink("₹" + @Round(1491 * (1 + @Num($tip) / 100), 2), [624, 610, 650, 732])
```

Move the tip and `tot` rewrites the total printed on the bill. Tap a line and the share note changes.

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
   share = Note(($i1 || $i4) ? "Your share ₹" + @Round((($i1 ? 320 : 0) + ($i4 ? 180 : 0)) * 1491 / 1420 * (1 + @Num($tip) / 100)) : "₹" + @Round(1491 / $people) + " each", [668, 285, 700, 605])
   ```

   Tax and service come from the paper itself (printed total ÷ subtotal), in the printed currency.

4. **The overlay.** `<Renderer>` from `@openuidev/react-lang` renders the program inside a container sized to the frame (`container-type: size`). Pins are placed in `cqw`/`cqh` units, so they stay on the paper at any screen size. Notes, sliders and choices that would overlap another control are nudged apart after render; Ink, toggles, ticks and timers stay exactly on the print.

## Run it

```bash
npm install
cp .env.example .env      # then fill in the keys
npm run dev               # http://localhost:3000
npm run dev:https         # for the live camera on a phone (camera needs https)
```

| Variable | What for |
|---|---|
| `NEBIUS_API_KEY` | Kimi K3.1 Pro, the quick scan and the fallback |
| `THESYS_API_KEY` | OpenUI Gateway (Gemini, the default scanner). Create one with `npx @openuidev/cli@latest generate-api-key` |
| `SCAN_DISABLED` | optional, `1` pauses live scans (samples still work) |
| `SCAN_RATE_LIMIT`, `SCAN_RATE_WINDOW_S` | optional, per-instance scan limit (default 40 per 600 s). The deployed app also has a Vercel Firewall rate limit on `/api/scan` |

With no keys, the app still runs: the samples load saved results.

`npm run generate:paper` rebuilds the prompt spec from the library and checks that every prompt example parses. It also runs before `dev` and `build`.

## Code map

```
src/paper/library.tsx      OpenUI components and functions (the "paper kit")
src/paper/prompt.ts        rules and examples for each kind of paper
src/paper/paper.css        how the pins look (pink "stickers")
src/paper/image.ts         frame padding
src/paper/useScan.ts       streams /api/scan
src/paper/usePaper.ts      one paper: scan or replay, save values, follow-up requests
src/paper/useSpeech.ts     voice requests (Web Speech API), with timeouts
src/paper/steady.ts        "is the phone still on a page of text?" for auto scan
src/paper/track.ts         keeps the overlay on the paper (optical flow + homography, ORB to find it again)
src/paper/store.ts         papers saved in IndexedDB, on the device only
src/paper/share.ts         Share result: summary text and a picture of the paper with its controls
src/paper/ui/              Home, Camera, LiveView/LiveStage (tracked), Lens (still), Sheet, Stage, CodeView
src/app/api/scan/route.ts  model routing, timeouts, fallbacks, loop guards, origin check, rate limit
public/samples/            sample photos and their saved results (*.oui), opened instantly from the home page
samples-src/               HTML sources of the synthetic sample photos
```

### Tracking

`src/paper/track.ts` uses [jsfeat](https://github.com/inspirit/jsfeat) (MIT). At capture it picks up to 160 strong corners spread over the page. Every video frame it follows them with pyramidal Lucas–Kanade optical flow and fits a homography with RANSAC, so the pins get the same perspective as the paper. Points that slide along a line of text are dropped and new ones are added, so they never run out. Each estimate is checked (no flips, no extreme scale or tilt) before it's used. When the paper is lost, ORB features from the captured frame are matched against the live frame to find it again. It runs at 360 px wide, around 5–15 ms per frame.

## Models

| | Used for | First control on screen |
|---|---|---|
| **Gemini 4 Hydrogen** via [OpenUI Gateway](https://www.openui.com) | every scan by default | whole scan 6–12 s (typical 8.4 s) |
| **Kimi K3.1 Pro** on [Nebius Token Factory](https://tokenfactory.nebius.com) | "Quick scan", and fallback when Gemini fails or its free daily allowance runs out | whole scan 3–15 s (typical 4.8 s) |

Why Gemini first: on Dec 12 each of the 6 samples was scanned 3 times with each model. Gemini was cleaner on 4 of 6 papers and tied on the other 2. Kimi was faster but repeated the same slips on every run (a timer on an oven temperature, a note covering a tip button, an oversized label over printed text).

Two details that mattered:
- Kimi sometimes "thinks out loud" in its answer even with thinking off. Asking it to start with `root = Paper(` fixed this in testing. If it still happens, the server spots it on the first line and switches to the other model.
- The server also stops a model that starts writing the program a second time.
- A model with no output after 12 s (Kimi) or 18 s (Gemini), or an empty answer, hands over to the next one. People see short plain errors; details stay in the server log.

## Privacy

Photos are sent to the model only when you scan. Papers, and the values you set on them, are stored in your browser only.

## Credits

Demo video music: "Wallpaper" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0, http://creativecommons.org/licenses/by/4.0/
