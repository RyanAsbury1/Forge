# Forge

A personal nutrition coach and hypertrophy trainer that installs from the browser as a Home Screen app on iPhone and Android.

- **Tabs:** Dashboard · Food Log · + (shortcuts) · Strategy · Train. More (settings, library, backup, help) opens from the profile button.
- **Dashboard:** a customizable set of cards (weekly nutrition, expenditure, weight trend, goal progress, energy balance, habits, body metrics, today's macros, steps, watch calories, water, sleep, heart, training and motivation). Every card opens a detail screen with charts and explanations.
- **Food Log:** an hourly timeline for each day, with a food logger for search (USDA + Open Food Facts), barcode, nutrition-label photos, quick add, your library (foods, recipes, meals, favorites) and optional **AI logging**: describe a meal or snap a photo and review the estimate before it's logged. AI uses your own OpenRouter key, pasted in **More → AI Food Logging**; it stays on the phone and is never included in backups.
- **Strategy:** your goal (lose, maintain, gain or recomposition, at a rate you choose) and program (coached or manual, diet style, protein level, calories spread evenly or shifted to chosen days), with a weekly check-in that explains every decision, including when nothing changes.
- **Training:** asks what you most want to grow (whole muscle groups, or parts of them like upper chest, side delts or the biceps long head) and builds a mesocycle around it, then runs it with Renaissance Periodization-style principles: volume landmarks (MEV/MAV/MRV), reps-in-reserve that drop week to week, set changes driven by your soreness, pump and workload feedback, and deloads. Over 200 exercises, grouped by body part and area (Shoulders → front, side and rear delts), each with a technique guide and a YouTube "how to" search. Filter your routine by muscle group to see just those exercises.
- **In the gym:** every set gets a weight and rep target (go up, hold or come down), plus a rest timer, warm-up sets, plates per side, a technique guide per exercise, and personal notes.
- **Health:** a quick Morning Check-In for weight, sleep, energy, steps, Apple Watch active and resting calories, resting heart rate, HRV, body fat and VO₂ max, plus water and cardio logging. On iPhone an Apple Health Shortcut can fill it in with one tap (see **Help & Support → Connect Apple Health**). Recovery from these numbers shows up on Home and in the workout.
- **Progress:** Weight (trend chart and key metrics), Body Comp (body fat, lean mass, measurements, photos), Performance (estimated 1RMs and health trends) and Nutrition (expenditure, intake vs. target, check-ins).
- **Motivation, for training alone:** daily, weekly and monthly quests built from your own data, smart streaks with Streak Shields, Ghost Mode (you vs. you 30 days ago), a built-in coach that only talks about numbers you actually logged, and a Journey timeline of everything you've achieved. Inside a workout, every set shows what you lifted last time and lights up when you beat it.

- **Appearance:** Dark, Light or Match Phone, with seven color palettes (Graphite by default) or a custom color you pick (**More → Appearance**).

Everything is stored on your phone. There is no server, account or tracking. The only things that ever leave it are food searches, and the descriptions or photos you choose to send for AI logging.

---

## 1. Put it on GitHub Pages (one time)

GitHub Pages is free, but on a free account the repository has to be **public**. That's fine: the repository only holds the app's code. Your food logs, weights, workouts and photos never leave your phone.

**Option A: in the browser (no tools needed)**

1. Sign in at github.com and create a **new repository**, e.g. `forge`. Set it to **Public**. Don't add a README.
2. On the empty repository page, click **uploading an existing file**.
3. Drag in **everything in this folder**: `index.html`, `manifest.webmanifest`, `sw.js`, `README.md`, and the `css`, `fonts`, `icons`, `js` and `tests` folders. Keep the folder structure. Click **Commit changes**.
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

## 2. Install it on your phone

**iPhone (Safari)**

1. Open your Pages address in **Safari**.
2. Tap **Share** (the square with an arrow), then **Add to Home Screen**, then **Add**.
3. From then on, **open Forge from its Home Screen icon**, not from a Safari tab. On iOS the Home Screen app keeps its own storage, separate from Safari, and it isn't subject to Safari's 7-day cleanup of website data.

**iPhone (Chrome)**

1. Open your Pages address in **Chrome**.
2. Tap **Share** (the square with an arrow, at the top right of the address bar), then **Add to Home Screen**, then **Add**. On older iOS versions this option isn't in Chrome: use Safari instead.
3. Open it from the Home Screen icon, as above.

**Android**

1. Open your Pages address in **Chrome**.
2. Tap **Install** when Chrome offers it, or tap **⋮ → Add to Home screen → Install**. (Once Forge has loaded, **Settings → Install Forge** does the same.)
3. Open it from the app drawer or Home screen. It runs full screen with its own icon (themed icons supported), and a long-press on the icon gives shortcuts to **Log food**, **Start workout** and **Scan a barcode**.
4. The system back gesture closes sheets first, then goes back a screen.

The first launch walks you through setup (about two minutes). If you know your current expenditure from MacroFactor, enter it on the activity step so the coach starts from it instead of a formula.

## 3. Optional: a free USDA key

Food search uses USDA FoodData Central. Without a key it uses a shared demo key with low hourly and daily limits. For your own key (free, instant): sign up at <https://fdc.nal.usda.gov/api-key-signup>, then paste it in **Settings → Food Databases & Meals** (tap the profile button at the top right, then the gear). Barcode lookups use Open Food Facts and need no key.

## 4. Back up regularly

Your data lives only on the phone. If you uninstall the app, or the phone clears its storage, the data is gone. Use **Settings → Backup & Restore** every week or two: tap the profile button at the top right of any main screen, then the gear, then **Back Up Now**. On iPhone save the file to iCloud Drive or Files; on Android save it to Drive or Files. Backups include your profile photo, and progress photos if you tick that option. The Home screen reminds you when a backup is overdue, and **Help & Support → Back Up Your Data** walks through it. **Restore** brings a backup back, including onto a new phone.

To delete an old mesocycle, tap the trash button next to it under **Past mesocycles** on the Train tab (its logged workouts go with it). To wipe everything and start from scratch, use **Settings → Reset App**.

---

## How the coaching works

**The loop.** Collect your logs → check them → estimate your weight trend → infer your expenditure → set targets → review progress weekly → adjust carefully. This follows the algorithm spec in this project's PDF.

**Weight trend.** A Kalman-style trend model separates slow tissue change from day-to-day water swings, with robust handling of odd weigh-ins. Days you tag (travel, illness, a salty meal) count for less.

**Expenditure.** It starts from your profile (Mifflin–St Jeor × an activity range, with a wide margin) and moves toward what your data shows over a 28-day window: average intake on complete days minus the energy in your trend change. The energy per pound depends on your body fat (often 2,500–3,300 kcal, not a flat 3,500). Missing days are skipped, never counted as zero, and very low days you haven't confirmed are treated as probably incomplete. Every estimate has a range and a confidence state: Provisional, Developing or Established.

**Targets and check-ins.** Target = expenditure ± what your goal rate needs, with a calorie floor, a 25% cap on deficits and a 15% cap on surpluses. Protein comes first (0.7–1.0 g per lb), then fat (with a healthy minimum), and carbs get the rest, rounded to 5 g. Each week the check-in works through, in order: enough data? already inside your goal range? changed in the last 14 days? complete logs? did intake match the plan? an unusual week? training or recovery suffering? Only then does it make a small, proportional change (100–150 kcal at most). Safety screening keeps people under 18, pregnant or with an eating-disorder history at maintenance, and caps changes for medical conditions.

**Apple Watch and steps.** These are a supporting signal only. Forge compares them with your own normal; a sustained change can nudge today's expenditure estimate a little (at most 150 kcal), but watch calories are never added to your targets.

**Training.** The muscles you pick to prioritize become Focus muscles: they get the most starting sets, are trained at least twice a week, and go first in each session while you're fresh. Everything else either keeps growing or drops to maintenance volume, your choice, and **Fine-tune each muscle** lets you override any of it. The app builds every split that fits your training days and recommends the one whose sessions best fit your time. Each muscle starts its mesocycle near its minimum effective volume (more for Focus muscles). After each session you rate pump and workload, and at the next session for that muscle you rate soreness. That feedback adds sets (up to +2), holds, or removes a set for next week, capped at MRV and about 12 sets per muscle per session. Reps in reserve go 3 → 2 → 1 → 0 across the hard weeks, followed by a deload week at half the sets. If you report joint pain, or your reps drop while you are still sore, the app flags it and can suggest an early deload.

Weight targets use a rep-in-reserve-adjusted 1RM estimate from your last session. When you beat the top of the rep range, the weight goes up by your equipment's increment. When you fall well short, it comes down. Otherwise it's the same weight for one more rep.

**Quests, streaks and motivation.** Everything is calculated from what you've logged, so existing history counts from day one, and editing or deleting a log corrects it automatically. Only which quests you were given is stored.

- **Daily quests (3 a day):** today's workout on a training day, your protein goal, and one or two habits (weigh in, water, sleep, steps), picked from what you've been missing lately and nudged by your goal (more steps on a cut, more sleep on a bulk). They're fixed for the day.
- **Weekly quests (Monday to Sunday):** core quests are your planned workouts, training every major muscle group, beating a previous performance, protein days and nutrition consistency. Bonus quests come from your data, like *Break the Plateau* ("Leg press has been at 225 lb for 3 weeks. Complete 3 sets of 10 at 225 lb, then attempt 235 lb"), *Bring up your side delts*, *Protein comeback* or *Welcome back* after a break. Starting a new block mid-week swaps in workout quests.
- **Monthly challenges:** total workouts, total lifting volume, nutrition adherence and personal records, set a little above last month.
- **Streaks:** workouts (counted by week: rest days never break it, a short week does), protein days, logging days and completed weeks. Today and this week are always still open.
- **Streak Shields:** completing all core weekly quests earns a shield (hold up to 3). A shield automatically covers one missed day of a 3+ day streak, or one short week.
- **Ghost Mode:** your last 30 days against the 30 days before (or 90 days ago, or your first month): weight, top lifts, consistency, volume, protein and calorie days, steps, sleep, resting HR, VO₂ max and body fat. Weight counts as a win when it moves toward your goal.
- **Coach:** rule-based and offline. Notes come only from your numbers: volume vs. last time, new records, weekly recaps ("You only completed 2 of your 4 planned workouts last week. That's okay."), protein slipping, short sleep or a raised resting heart rate. It never invents progress.
- **Journey:** a timeline of first workouts, workout milestones, records, completed blocks, weight goals, measurement changes, streak milestones and progress photos.
- **Race your past self:** each exercise shows your sets from last time, beating one marks it, and a live bar compares your volume so far with last time's total.

## Limitations

- **No direct Apple Health access.** iOS doesn't let web apps read HealthKit. The Apple Health Shortcut copies your numbers as text and **Paste from Apple Health** reads them; it wasn't tested on a real iPhone. On Android, enter them by hand. Steps and watch calories only nudge the expenditure estimate slightly: the main estimate comes from intake vs. weight change, which already reflects your real activity.
- **Barcode scanning** needs camera permission. It uses the built-in scanner where available and a bundled ZXing scanner otherwise. It wasn't tested on a real iPhone camera; if a code won't scan, type the number under the barcode.
- **The rest timer beep** only plays while the app is open on screen. Phones pause web apps in the background, but the timer catches up when you come back. During a workout Forge asks the phone to keep the screen on (Android Chrome and recent iOS).
- **AI estimates** can be off, especially for oils, sauces and portion size. Review each item before logging. AI logging needs internet and OpenRouter credit, and wasn't tested against the live service.
- **Open Food Facts** is crowd-sourced. Check the label on anything that looks off, and save a corrected copy as a custom food.
- This isn't affiliated with Renaissance Periodization or MacroFactor, and it isn't medical advice.

## Updating the app

After changing any file, open `sw.js` and bump `VERSION` (e.g. `forge-v6` → `forge-v7`), then upload or push the changes. The phone fetches the new version in the background and uses it the next time you open the app. Your data isn't affected.

## Running it on a computer

Any static file server works. From this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Offline caching is switched off on `localhost` so edits show up straight away (add `?sw` to the address to test it). Open <http://127.0.0.1:8000/tests/> to run the 119 algorithm, engine, motivation and health checks. Run the tests at a different address from the one where you use the app (here `127.0.0.1` vs `localhost`): the test page shares the app's storage for its address and can overwrite it.

## Credits

[Preact](https://preactjs.com) + [htm](https://github.com/developit/htm) (MIT) and [ZXing](https://github.com/zxing-js/library) (Apache 2.0) are bundled in `js/vendor`, with their licenses. The [Archivo](https://fonts.google.com/specimen/Archivo) typeface (SIL Open Font License 1.1, license in `fonts/OFL-Archivo.txt`), used for the FORGE wordmark, is bundled in `fonts`. Food data: [USDA FoodData Central](https://fdc.nal.usda.gov) (public domain) and [Open Food Facts](https://world.openfoodfacts.org) (ODbL).
