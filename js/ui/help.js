// Help & Support: installing the app (Safari, Chrome on iPhone, Chrome on Android), backing up,
// connecting Apple Health through a Shortcut, and how Forge's motivation system works.
import {
  html, useState, isAndroid, isIOS, isStandalone,
} from '../lib.js';
import { update, useStore } from '../store.js';
import {
  Header, Icon, Glyph, Seg, Toggle, parseRoute, useInstallPrompt, go,
} from './components.js';

const isChromeIOS = () => /CriOS/.test(navigator.userAgent);

export function InstallGuide() {
  const install = useInstallPrompt();
  const [which, setWhich] = useState(isAndroid ? 'android' : isIOS && isChromeIOS() ? 'chromeios' : 'safari');
  return html`<div class="help">
    ${isStandalone() && html`<div class="notice small">You're using the installed app. Nothing else to do.</div>`}
    <${Seg} value=${which} onChange=${setWhich} small options=${[['safari', 'iPhone Safari'], ['chromeios', 'iPhone Chrome'], ['android', 'Android']]} />
    ${which === 'safari' && html`<ol>
      <li>Open Forge's web address in <b>Safari</b>.</li>
      <li>Tap the <b>Share</b> button <span class="muted">(the square with an arrow, in the toolbar or behind ••• )</span>.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>. If you see <b>Open as Web App</b>, leave it on.</li>
      <li>Tap <b>Add</b>, then open Forge from the new icon on your Home Screen.</li>
    </ol>`}
    ${which === 'chromeios' && html`<ol>
      <li>Open Forge's web address in <b>Chrome</b> (iOS 16.4 or later).</li>
      <li>Tap the <b>Share</b> button <span class="muted">(the square with an arrow, at the right of the address bar)</span>.</li>
      <li>Tap <b>Add to Home Screen</b>. If you don't see it, tap <b>More</b> or <b>Edit Actions</b> and add it.</li>
      <li>Tap <b>Add</b>, then open Forge from the Home Screen icon.</li>
    </ol>`}
    ${which === 'android' && html`<ol>
      <li>Open Forge's web address in <b>Chrome</b>.</li>
      <li>Tap <b>⋮</b> at the top right.</li>
      <li>Tap <b>Add to Home screen</b> (or <b>Install app</b>), then <b>Install</b>.</li>
      <li>Open Forge from your home screen or app drawer.</li>
    </ol>
    ${install && html`<button class="btn primary block" onClick=${install}><${Icon} name="download" />Install now</button>`}`}
    <div class="card">
      <b>Important about your data</b>
      <p class="small mt8">${which === 'android'
        ? 'On Android the installed app and Chrome share the same data, so anything you logged in the browser is already there.'
        : 'On iPhone, the Home Screen app keeps its own data, separate from the browser tab. If you already logged in the browser, back it up there first (Settings → Backup & Restore), then restore that file inside the Home Screen app.'}</p>
    </div>
  </div>`;
}

export function BackupGuide() {
  return html`<div class="help">
    <p class="small">Forge has no account and no server: everything lives in the app on this phone. Deleting the app, clearing ${isAndroid ? 'Chrome\u2019s site data' : 'Safari website data'}, or losing the phone erases it. A backup is one small file you keep somewhere safe.</p>
    <h3>Make a backup</h3>
    <ol>
      <li>Go to <b>You → Settings → Backup & Restore</b>.</li>
      <li>Choose whether to include progress photos (bigger file), then tap <b>Back Up Now</b>.</li>
      ${isAndroid
        ? html`<li>In the share sheet choose <b>Drive</b> (or <b>Files</b>). If no share sheet opens, the file is saved to <b>Downloads</b>.</li>`
        : html`<li>In the share sheet tap <b>Save to Files</b>, pick <b>iCloud Drive</b>, and tap <b>Save</b>.</li>`}
    </ol>
    <p class="small muted">Do it every week or two. Home shows a reminder when your last backup is more than 14 days old.</p>
    <h3>Restore</h3>
    <ol>
      <li>Go to <b>You → Settings → Backup & Restore</b> and tap <b>Choose backup file</b>.</li>
      <li>Pick the newest <code>forge-backup-….json</code>. It replaces everything in the app.</li>
    </ol>
    <p class="small muted">The same steps move Forge to a new phone, or into a freshly re-added Home Screen app.</p>
    <button class="btn primary block mt12" onClick=${() => go('/more/backup')}>Open Backup & Restore</button>
  </div>`;
}

export function HealthGuide({ compact }) {
  const s = useStore();
  return html`<div class="help">
    <p class="small">Web apps can't read Apple Health directly. A Shortcut can: it reads your numbers and copies them as one line of text, and Forge's <b>Paste from Apple Health</b> button (in Morning Check-In) fills everything in. You build it once in the Shortcuts app.</p>
    <h3>Build the Shortcut</h3>
    <ol>
      <li>Open <b>Shortcuts</b>, tap <b>+</b>, and name it <b>Forge Health</b>.</li>
      <li>Add <b>Find Health Samples</b>: Type <b>Steps</b>, Start Date <b>is yesterday</b>. Then add <b>Calculate Statistics</b> → <b>Sum</b>.</li>
      <li>Add <b>Find Health Samples</b>: Type <b>Resting Heart Rate</b>, sorted by Start Date, <b>Latest First</b>, Limit <b>1</b>. Repeat for <b>Heart Rate Variability</b>${compact ? '' : ', and optionally Body Fat Percentage, VO₂ Max and Weight'}.</li>
      <li>For Apple Watch calories: <b>Find Health Samples</b> Type <b>Active Energy</b>, Start Date <b>is yesterday</b>, then <b>Calculate Statistics</b> → <b>Sum</b>. Repeat for <b>Resting Energy</b>. Forge only compares these with your own normal; they never get added to your targets.</li>
      <li>Optional, sleep: <b>Find Health Samples</b> Type <b>Sleep Analysis</b> in the last 1 day, then <b>Calculate Statistics</b> → <b>Sum</b> of the duration. Sleep is the fiddly one; if it won't total, skip it and type sleep yourself.</li>
      <li>Add a <b>Text</b> action and type: <code>forge steps= active= restingenergy= sleep= rhr= hrv=</code>, putting each result's variable right after its <code>=</code>.</li>
      <li>Add <b>Copy to Clipboard</b> at the end.</li>
    </ol>
    <h3>Use it each morning</h3>
    <ol>
      <li>Run <b>Forge Health</b> (add it to your Home Screen, the Action button, or Back Tap for one tap).</li>
      <li>Open Forge → <b>+</b> → <b>Morning check-in</b> → <b>Paste from Apple Health</b>, then <b>Save</b>.</li>
    </ol>
    <p class="small muted">Action names can differ slightly between iOS versions. Forge accepts values in any order, like <code>sleep=7.4 rhr=56</code>, and sleep in hours or minutes. The first time you paste, iPhone asks to allow it: tap <b>Allow Paste</b>. Nothing leaves your phone.</p>
    ${!compact && html`<div class="toggle-row card mt12" style="padding:12px 16px">
      <span class="rt">I've set up the Shortcut</span>
      <${Toggle} checked=${s.tracking?.shortcut} label="Shortcut set up" onChange=${(v) => update((st) => { st.tracking.shortcut = v; })} />
    </div>`}
    ${!isIOS && html`<p class="small muted">On Android, Health Connect has no web access and no Shortcuts equivalent, so enter these in Morning Check-In by hand.</p>`}
  </div>`;
}

function MotivationGuide() {
  return html`<div class="help">
    <h3>Quests</h3>
    <p class="small">Three daily quests, a few weekly ones and monthly challenges, all chosen from your own data. Daily quests favor what you've been missing lately. Weekly and monthly targets are set from the weeks and month before, so they grow as you do. Bonus quests appear when your data shows something specific, like a lift stuck at the same weight for three weeks ("Break the Plateau").</p>
    <h3>Streaks and shields</h3>
    <p class="small">Workouts count each planned workout in a row, by the week, so rest days never break it. Protein and logging count days. Weekly goals count weeks where every core quest got done. Each such week also earns a Streak Shield (hold up to 3), used automatically to cover one missed day or one short week.</p>
    <h3>Ghost Mode</h3>
    <p class="small">Your last 30 days against yourself 30 days ago, 90 days ago, or your first month: weight, lifts, consistency, volume, nutrition and health. Wins count only when the numbers actually moved the right way.</p>
    <h3>Coach</h3>
    <p class="small">Short notes after workouts, at milestones, after a tough week and when nutrition slips. Every note is written from your logs, offline, and never claims progress your data doesn't show.</p>
  </div>`;
}

const TOPICS = [
  ['install', 'Install the App', 'install', '#9c88ff', InstallGuide],
  ['backup', 'Back Up Your Data', 'backup', '#3fc4e8', BackupGuide],
  ['health', 'Connect Apple Health', 'heart', '#ff5fb4', HealthGuide],
  ['motivation', 'Quests, Streaks & Ghost Mode', 'achievement', '#f5c451', MotivationGuide],
];

export function Help() {
  const topic = parseRoute().params.topic;
  const t = TOPICS.find(([k]) => k === topic);
  if (t) {
    const C = t[4];
    return html`<div class="screen"><${Header} title=${t[1]} backTo="" /><${C} /></div>`;
  }
  return html`<div class="screen">
    <${Header} title="Help & support" backTo="" />
    ${TOPICS.map(([k, label, g, c]) => html`<button class="row-card" onClick=${() => go(`/more/help?topic=${k}`)}>
      <span class="rc-ic"><${Glyph} name=${g} color=${c} /></span><div class="grow rt">${label}</div><span class="chev"><${Icon} name="right" /></span></button>`)}
    <button class="row-card" onClick=${() => go('/more/about')}>
      <span class="rc-ic"><${Glyph} name="help" color="#a3a3b0" /></span><div class="grow rt">How Forge works</div><span class="chev"><${Icon} name="right" /></span></button>
    <p class="footnote mt12">Forge runs entirely on your phone. There's no account, support inbox or server that holds your data, so keep a backup.</p>
  </div>`;
}
