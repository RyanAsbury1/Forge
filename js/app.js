import { html, render } from './lib.js';
import { initStore, useStore, update } from './store.js';
import { useRoute, TabBar } from './ui/components.js';
import { runCheckInIfDue } from './nutrition/algo.js';
import { Onboarding } from './ui/onboarding.js';
import { Today } from './ui/today.js';
import {
  FoodDiary, AddFood, CustomFood, RecipeEditor,
} from './ui/food.js';
import { Train, EditRoutine } from './ui/train.js';
import { Builder } from './ui/builder.js';
import { Workout } from './ui/workout.js';
import { Progress } from './ui/progress.js';
import { More } from './ui/more.js';

const ROUTES = [
  ['/food/add', AddFood], ['/food/custom', CustomFood], ['/food/recipe', RecipeEditor], ['/food', FoodDiary],
  ['/train/build', Builder], ['/train/workout', Workout], ['/train/edit', EditRoutine], ['/train', Train],
  ['/progress', Progress], ['/more', More], ['/today', Today],
];

function App() {
  const state = useStore();
  const { path } = useRoute();
  if (!state.onboarded) return html`<${Onboarding} />`;
  const Screen = ROUTES.find(([p]) => path.startsWith(p))?.[1] || Today;
  // The workout screen is full-screen (no tab bar) so the rest timer sits at the bottom.
  document.body.classList.toggle('no-tabbar', path.startsWith('/train/workout'));
  return html`<div class="app"><${Screen} key=${path} /><${TabBar} path=${path} /></div>`;
}

function checkIn() {
  update((s) => { if (s.onboarded) runCheckInIfDue(s); });
}

async function main() {
  await initStore();
  checkIn();
  render(html`<${App} />`, document.getElementById('app'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkIn();
  });
  // Offline caching on the real site; skipped on localhost (unless ?sw) so edits show up immediately.
  const dev = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    if (dev) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    else navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
  }
}

main();
