import {
  html, render, useState, isAndroid, isIOS,
} from './lib.js';
import { initStore, useStore, update } from './store.js';
import { applyTheme } from './theme.js';
import { useRoute, Dock } from './ui/components.js';
import { runCheckInIfDue } from './nutrition/algo.js';
import { ensurePinned } from './motivation.js';
import { QuickActions } from './ui/quick.js';
import { SheetHost } from './ui/checkin.js';
import { Onboarding } from './ui/onboarding.js';
import { Dashboard, CustomizeDashboard } from './ui/dashboard.js';
import {
  WeightTrend, Expenditure, GoalProgress, Habit, Metric, BodyFat, NutritionOverview,
} from './ui/insights.js';
import { FoodLog, Logger } from './ui/foodlog.js';
import { CustomFood, RecipeEditor } from './ui/food.js';
import {
  Strategy, GoalFlow, ProgramFlow, ManualProgram, CheckIn,
} from './ui/strategy.js';
import { go } from './ui/components.js';
import { Train, EditRoutine } from './ui/train.js';
import { Builder } from './ui/builder.js';
import { Workout } from './ui/workout.js';
import { Progress } from './ui/progress.js';
import { More } from './ui/more.js';
import {
  Quests, GhostMode, CoachNotes, Journey, Achievements,
} from './ui/motivate.js';

const ROUTES = [
  ['/today/quests', Quests], ['/today/ghost', GhostMode], ['/today/coach', CoachNotes],
  ['/more/journey', Journey], ['/more/achievements', Achievements],
  ['/dash/customize', CustomizeDashboard], ['/dash/weight', WeightTrend], ['/dash/expenditure', Expenditure],
  ['/dash/goal', GoalProgress], ['/dash/habit', Habit], ['/dash/metric', Metric], ['/dash/bodyfat', BodyFat],
  ['/dash/nutrition', NutritionOverview], ['/dash', Dashboard],
  ['/log', Logger], ['/food/custom', CustomFood], ['/food/recipe', RecipeEditor], ['/food', FoodLog],
  ['/strategy/goal', GoalFlow], ['/strategy/program', ProgramFlow], ['/strategy/manual', ManualProgram],
  ['/strategy/checkin', CheckIn], ['/strategy', Strategy],
  ['/train/build', Builder], ['/train/workout', Workout], ['/train/edit', EditRoutine], ['/train', Train],
  ['/progress', Progress], ['/more', More],
];
// Old links (v5 bookmarks, quest actions) land on their new homes.
const REDIRECTS = { '/today': '/dash', '/food/add': '/log' };

document.documentElement.classList.toggle('android', isAndroid);
document.documentElement.classList.toggle('ios', isIOS);

function App() {
  const state = useStore();
  const { path } = useRoute();
  const [quick, setQuick] = useState(false);
  if (!state.onboarded) return html`<${Onboarding} />`;
  if (REDIRECTS[path]) { setTimeout(() => go(REDIRECTS[path] + location.hash.slice(1 + path.length)), 0); return null; }
  const Screen = ROUTES.find(([p]) => path.startsWith(p))?.[1] || Dashboard;
  // Full-screen flows (workout, logger, goal and program setup) hide the tab bar.
  const full = ['/train/workout', '/log', '/strategy/goal', '/strategy/program'].some((p) => path.startsWith(p));
  document.body.classList.toggle('no-dock', full);
  document.body.classList.toggle('hide-kcal', !!state.settings.hideCalories);
  applyTheme(state.settings.theme);
  return html`<div class="app">
    <${Screen} key=${path} />
    <${Dock} path=${path} onPlus=${() => setQuick(true)} />
    <${QuickActions} open=${quick} onClose=${() => setQuick(false)} />
    <${SheetHost} />
  </div>`;
}

// On launch and whenever the app comes back to the front: run the weekly nutrition check-in if
// it's due, and pin today's / this week's / this month's quests if they aren't yet.
function checkIn() {
  update((s) => {
    if (!s.onboarded) return;
    runCheckInIfDue(s);
    ensurePinned(s);
  });
}

async function main() {
  await initStore();
  checkIn();
  render(html`<${App} />`, document.getElementById('app'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkIn();
  });
  // Offline caching on the real site; skipped on localhost (unless ?sw) so edits show up immediately.
  const dev = (['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost')) && !location.search.includes('sw');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    if (dev) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    else navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
  }
}

main();
