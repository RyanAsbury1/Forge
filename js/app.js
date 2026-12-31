import {
  html, render, Component, useState, useEffect, isAndroid, isIOS,
} from './lib.js';
import { initStore, useStore, update } from './store.js';
import { applyTheme } from './theme.js';
import { useRoute, Dock } from './ui/components.js';
import { runCheckInIfDue } from './nutrition/algo.js';
import { ensurePinned } from './motivation.js';
import { LogSheet } from './ui/quick.js';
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

document.documentElement.classList.toggle('android', isAndroid);
document.documentElement.classList.toggle('ios', isIOS);

// One screen failing shows a message there instead of blanking the whole app.
class Guard extends Component {
  componentDidCatch(err) { console.error(err); this.setState({ err }); }
  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    return html`<main class="screen"><div class="card" style="margin:calc(env(safe-area-inset-top) + 24px) 16px 0;padding:20px">
      <b style="font-size:18px">This screen hit a problem</b>
      <p style="color:var(--text-2);margin:8px 0 12px">Your data is safe. Try another tab, or reload Forge.</p>
      <p style="font:12px/1.4 ui-monospace,Menlo,monospace;color:var(--text-3);word-break:break-word;margin:0 0 14px">${String(err.message || err)}</p>
      <button class="btn" onClick=${() => location.reload()}>Reload Forge</button>
    </div></main>`;
  }
}

function App() {
  const state = useStore();
  const { path } = useRoute();
  const [quick, setQuick] = useState(false);
  // Any change of screen (including the back button) closes the Log sheet.
  useEffect(() => { setQuick(false); }, [path]);
  if (!state.onboarded) {
    document.body.classList.add('no-dock');
    return html`<${Guard}><${Onboarding} /></${Guard}>`;
  }
  const Screen = ROUTES.find(([p]) => path.startsWith(p))?.[1] || Dashboard;
  // Full-screen flows (workout, logger, goal and program setup) hide the tab bar.
  const full = ['/train/workout', '/log', '/strategy/goal', '/strategy/program'].some((p) => path.startsWith(p));
  document.body.classList.toggle('no-dock', full);
  document.body.classList.toggle('hide-kcal', !!state.settings.hideCalories);
  applyTheme(state.settings.theme);
  return html`<div class="app">
    <${Guard} key=${path}><${Screen} /></${Guard}>
    <${Dock} path=${path} onPlus=${() => setQuick(true)} />
    <${LogSheet} open=${quick} onClose=${() => setQuick(false)} />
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
  const root = document.getElementById('app');
  render(html`<${Guard}><${App} /></${Guard}>`, root);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkIn();
  });
  // Started only once something is on screen: then tell the startup guard in index.html (which
  // also registers the offline worker). An empty screen is reported instead of staying black.
  setTimeout(() => {
    if (!root.childElementCount) { window.__forgeFail?.(`Forge started but the screen stayed empty (${location.hash || 'no address'}).`); return; }
    window.__forgeOK = true;
    document.getElementById('boot-fail')?.remove();
    try { sessionStorage.removeItem('forge-repair'); } catch (e) { /* private mode */ }
  }, 2000);
}

main();
