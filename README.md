# Forge

A personal nutrition coach and hypertrophy trainer that runs as an iPhone Home Screen web app.

- **Nutrition:** log food by search (USDA + Open Food Facts), barcode scan, recipes, saved meals or quick add. Weigh in daily. Each week it re-estimates your real energy expenditure from your intake and weight trend and adjusts your calories and macros toward your goal.
- **Training:** asks what you most want to grow (whole muscle groups, or parts of them like upper chest, side delts or the biceps long head) and builds a mesocycle around it, then runs it with Renaissance Periodization-style principles: volume landmarks (MEV/MAV/MRV), reps-in-reserve that drop week to week, set changes driven by your soreness, pump and workload feedback, and deloads. Over 200 exercises, grouped by body part and area (Shoulders → front, side and rear delts), each with a technique guide and a YouTube "how to" search. Filter your routine by muscle group to see just those exercises.
- **In the gym:** every set gets a weight and rep target (go up, hold or come down), plus a rest timer, warm-up sets, plates per side, a technique guide per exercise, and personal notes.
- **Progress:** trend weight, expenditure, intake vs. target, estimated 1RMs, measurements and progress photos.

Everything is stored on your phone. There is no server, account or tracking.

---

## 1. Put it on GitHub Pages (one time)

GitHub Pages is free, but on a free account the repository has to be **public**. That's fine: the repository only holds the app's code. Your food logs, weights, workouts and photos never leave your phone.

**Option A: in the browser (no tools needed)**

1. Sign in at github.com and create a **new repository**, e.g. `forge`. Set it to **Public**. Don't add a README.
2. On the empty repository page, click **uploading an existing file**.
3. Drag in **everything in this folder**: `index.html`, `manifest.webmanifest`, `sw.js`, `README.md`, and the `css`, `icons`, `js` and `tests` folders. Keep the folder structure. Click **Commit changes**.
4. Go to **Settings → Pages**. Under *Build and deployment*, set **Source: Deploy from a branch**, **Branch: `main`**, folder **`/ (root)`**, and click **Save**.
5. After a minute or two the page shows your address: `https://<your-username>.github.io/forge/`.

**Option B: with git**

```bash
git init -b main
```

```bash
git add . && git commit -m "Forge"
```

```bash
git remote add origin https://github.com/<your-username>/forge.git
```

```bash
git push -u origin main
```

Then do step 4 above.

## 2. Install it on your iPhone

1. Open your Pages address in **Safari** (it has to be Safari).
2. Tap **Share** (the square with an arrow), then **Add to Home Screen**, then **Add**.
3. From then on, **open Forge from its Home Screen icon**, not from a Safari tab. On iOS the Home Screen app keeps its own storage, separate from Safari, and it isn't subject to Safari's 7-day cleanup of website data.

The first launch walks you through setup (about two minutes). If you know your current expenditure from MacroFactor, enter it on the activity step so the coach starts from it instead of a formula.

## 3. Optional: a free USDA key

Food search uses USDA FoodData Central. Without a key it uses a shared demo key with low hourly and daily limits. For your own key (free, instant): sign up at <https://fdc.nal.usda.gov/api-key-signup>, then paste it in **More → Food databases**. Barcode lookups use Open Food Facts and need no key.

## 4. Back up regularly

Your data lives only on the phone. If you delete the Home Screen app, or iOS clears its storage, the data is gone. Use **More → Backup & restore → Export** every week or two and save the file to iCloud Drive or Files. The Today screen reminds you when a backup is overdue. **Restore** brings a backup back, including onto a new phone.

To delete an old mesocycle, tap the trash button next to it under **Past mesocycles** on the Train tab (its logged workouts go with it). To wipe everything and start from scratch, use **More → Reset app**.

---

## How the coaching works

**Expenditure.** Your daily weigh-ins are smoothed into a trend weight. Over a rolling 28-day window, the app compares the calories you logged with how your weight actually moved (about 3,500 kcal per lb), and nudges its expenditure estimate toward that result. How hard it nudges depends on how much data you have, so a few missing days or a salty meal won't throw it off. Days with nothing logged are left out. If you only logged part of a day, open that day in the diary and set **Use this day for expenditure?** to **Incomplete** so it's left out too. Once a week, on your check-in day, it sets new targets: expenditure plus or minus your goal rate, protein per lb of body weight, fat and carbs by your diet style, with a calorie floor.

In simulations with noisy weigh-ins and intake, the estimate is typically within about 100 kcal of the true value after 3–4 weeks, even when the starting guess was 400 kcal off.

**Training.** The muscles you pick to prioritize become Focus muscles: they get the most starting sets, are trained at least twice a week, and go first in each session while you're fresh. Everything else either keeps growing or drops to maintenance volume, your choice, and **Fine-tune each muscle** lets you override any of it. The app builds every split that fits your training days and recommends the one whose sessions best fit your time. Each muscle starts its mesocycle near its minimum effective volume (more for Focus muscles). After each session you rate pump and workload, and at the next session for that muscle you rate soreness. That feedback adds sets (up to +2), holds, or removes a set for next week, capped at MRV and about 12 sets per muscle per session. Reps in reserve go 3 → 2 → 1 → 0 across the hard weeks, followed by a deload week at half the sets. If you report joint pain, or your reps drop while you are still sore, the app flags it and can suggest an early deload.

Weight targets use a rep-in-reserve-adjusted 1RM estimate from your last session. When you beat the top of the rep range, the weight goes up by your equipment's increment. When you fall well short, it comes down. Otherwise it's the same weight for one more rep.

## Limitations

- **No Apple Health or Apple Watch data.** iOS doesn't let web apps read HealthKit. Steps and workouts don't affect the expenditure estimate, but you don't need them: the estimate comes from intake vs. weight change, which already reflects your real activity.
- **Barcode scanning** needs camera permission. It uses the built-in scanner where available and a bundled ZXing scanner otherwise. It wasn't tested on a real iPhone camera; if a code won't scan, type the number under the barcode.
- **The rest timer beep** only plays while the app is open on screen. iOS pauses web apps in the background, but the timer catches up when you come back.
- **Open Food Facts** is crowd-sourced. Check the label on anything that looks off, and save a corrected copy as a custom food.
- This isn't affiliated with Renaissance Periodization or MacroFactor, and it isn't medical advice.

## Updating the app

After changing any file, open `sw.js` and bump `VERSION` (e.g. `forge-v2` → `forge-v3`), then upload or push the changes. The phone fetches the new version in the background and uses it the next time you open the app. Your data isn't affected.

## Running it on a computer

Any static file server works. From this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Offline caching is switched off on `localhost` so edits show up straight away (add `?sw` to the address to test it). Open <http://localhost:8000/tests/> to run the 75 algorithm and engine checks.

## Credits

[Preact](https://preactjs.com) + [htm](https://github.com/developit/htm) (MIT) and [ZXing](https://github.com/zxing-js/library) (Apache 2.0) are bundled in `js/vendor`, with their licenses. Food data: [USDA FoodData Central](https://fdc.nal.usda.gov) (public domain) and [Open Food Facts](https://world.openfoodfacts.org) (ODbL).
