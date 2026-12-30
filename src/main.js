// Spielablauf und Bedienung.
import { GOAL, TYPES, applyRoll, createGame, moveRandomElement, nextPlayer, rollDie } from './logic.js';
import { createWorld } from './world.js';
import { setMuted, sound, unlock } from './audio.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#e23a2e', '#2f6fd6', '#f2a900', '#8a4fc9'];
const COLOR_NAMES = ['Rot', 'Blau', 'Gelb', 'Violett'];
const KINDS = { human: 'Mensch', cpu: 'Computer', off: 'Aus' };
const STORE = 'leiterlispiel';

const settings = {
  players: [
    { name: 'Spieler 1', kind: 'human' },
    { name: 'Computer', kind: 'cpu' },
    { name: 'Spieler 3', kind: 'off' },
    { name: 'Spieler 4', kind: 'off' },
  ],
  wander: true,
  exact: false,
  muted: false,
  fast: false,
};
try {
  const saved = JSON.parse(localStorage.getItem(STORE));
  if (Array.isArray(saved?.players) && saved.players.length === 4) Object.assign(settings, saved);
} catch { /* unlesbare Einstellungen: Standard verwenden */ }

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch { /* privater Modus: Einstellungen gelten nur für diese Sitzung */ }
}

let world;
let game = null;
let run = 0; // zählt Partien, damit eine abgebrochene Partie nichts mehr tut
let pendingRoll = null;

function say(text) {
  $('message').textContent = text;
}

function renderPlayers() {
  $('players').replaceChildren(...game.players.map((p, i) => {
    const li = document.createElement('li');
    li.style.setProperty('--color', p.color);
    if (i === game.current) li.setAttribute('aria-current', 'true');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.name;
    const cell = document.createElement('span');
    cell.className = 'cell';
    cell.textContent = p.cell === GOAL ? 'Ziel' : p.skip ? `${p.cell}, Pause` : p.cell;
    li.append(name, cell);
    return li;
  }));
}

function waitForRoll() {
  const button = $('roll');
  button.disabled = false;
  if (!$('setup').open) button.focus({ preventScroll: true });
  return new Promise((resolve) => {
    pendingRoll = () => {
      pendingRoll = null;
      button.disabled = true;
      resolve();
    };
  });
}

function rideText(name, element) {
  const { from, to } = element;
  return {
    ladder: `${name} klettert die Leiter hoch: von ${from} auf ${to}.`,
    rocket: `${name} fliegt mit der Rakete von ${from} auf ${to}!`,
    flower: `Die Blume trägt ${name} von ${from} auf ${to}.`,
    snake: `Die Schlange verschluckt ${name}: von ${from} zurück auf ${to}.`,
    slide: `${name} rutscht von ${from} hinunter auf ${to}.`,
  }[element.type];
}

async function play() {
  const id = ++run;
  const alive = () => id === run;
  const g = game;
  while (g.winner === null) {
    const i = g.current;
    const player = g.players[i];
    world.setActive(i);
    renderPlayers();
    if (player.kind === 'human') {
      say(`${player.name} ist am Zug.`);
      await waitForRoll();
    } else {
      say(`${player.name} würfelt.`);
      await world.wait(600);
    }
    if (!alive()) return;

    const value = rollDie();
    await world.throwDie(value);
    if (!alive()) return;
    say(`${player.name} würfelt eine ${value}.`);
    await world.wait(250);
    const result = applyRoll(g, value);
    await world.walk(i, result.path);
    if (!alive()) return;
    if (result.element) {
      say(rideText(player.name, result.element));
      await world.ride(i, result.element);
      if (!alive()) return;
    }
    renderPlayers();
    if (result.win) break;
    if (result.special === 'again') {
      sound.again();
      say(`Stern! ${player.name} darf nochmals würfeln.`);
      await world.wait(900);
      if (!alive()) return;
      continue;
    }
    if (result.special === 'pause') {
      sound.pause();
      say(`Pause! ${player.name} setzt eine Runde aus.`);
      await world.wait(1100);
      if (!alive()) return;
    }

    const { skipped, roundDone } = nextPlayer(g);
    for (const s of skipped) {
      say(`${g.players[s].name} setzt aus.`);
      await world.wait(900);
      if (!alive()) return;
    }
    if (roundDone && settings.wander) {
      const moved = moveRandomElement(g.board, g.players.map((p) => p.cell));
      if (moved) {
        say(`Das Brett bewegt sich: ${TYPES[moved.type].label} neu von ${moved.from} auf ${moved.to}.`);
        await world.relocate(moved, g.board);
        if (!alive()) return;
      }
    }
  }
  const winner = g.players[g.winner];
  say(`${winner.name} ist im Ziel und gewinnt!`);
  $('again').hidden = false;
  $('roll').hidden = true;
  await world.celebrate(g.winner);
}

function startGame() {
  const players = settings.players
    .map((p, i) => ({ ...p, name: p.name.trim() || COLOR_NAMES[i], color: COLORS[i] }))
    .filter((p) => p.kind !== 'off');
  game = createGame(players, { exact: settings.exact });
  pendingRoll = null;
  $('roll').disabled = true;
  $('roll').hidden = false;
  $('again').hidden = true;
  world.reset(game);
  renderPlayers();
  play();
  fit();
}

function fit() {
  const compact = innerWidth < 760;
  world.resize({
    top: compact ? $('top').getBoundingClientRect().bottom : 12,
    bottom: innerHeight - $('bar').getBoundingClientRect().top,
  });
}

// --- Startdialog
function buildSetup() {
  const list = $('setup-players');
  settings.players.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.setProperty('--color', COLORS[i]);
    const name = document.createElement('input');
    Object.assign(name, { type: 'text', value: p.name, maxLength: 16, autocomplete: 'off' });
    name.setAttribute('aria-label', `Name Figur ${COLOR_NAMES[i]}`);
    name.addEventListener('input', () => { p.name = name.value; });
    const kind = document.createElement('select');
    kind.setAttribute('aria-label', `Figur ${COLOR_NAMES[i]} gespielt von`);
    for (const [value, label] of Object.entries(KINDS)) kind.add(new Option(label, value, false, p.kind === value));
    const sync = () => {
      p.kind = kind.value;
      name.disabled = p.kind === 'off';
      $('start').disabled = settings.players.every((q) => q.kind === 'off');
    };
    kind.addEventListener('change', sync);
    row.append(name, kind);
    list.append(row);
    sync();
  });
  for (const key of ['wander', 'exact']) {
    $(key).checked = settings[key];
    $(key).addEventListener('change', () => { settings[key] = $(key).checked; });
  }
  $('setup-form').addEventListener('submit', (event) => {
    event.preventDefault();
    unlock();
    save();
    $('setup').close();
    startGame();
  });
}

function syncToggles() {
  $('mute').textContent = settings.muted ? 'Ton aus' : 'Ton an';
  $('speed').textContent = settings.fast ? 'Tempo doppelt' : 'Tempo normal';
  setMuted(settings.muted);
  world.setSpeed(settings.fast ? 2 : 1);
}

function init() {
  try {
    world = createWorld($('stage'));
  } catch (error) {
    console.error(error);
    $('nowebgl').hidden = false;
    return;
  }
  buildSetup();
  syncToggles();

  const roll = () => {
    unlock();
    pendingRoll?.();
  };
  $('roll').addEventListener('click', roll);
  $('again').addEventListener('click', startGame);
  $('new').addEventListener('click', () => $('setup').showModal());
  $('mute').addEventListener('click', () => { settings.muted = !settings.muted; syncToggles(); save(); });
  $('speed').addEventListener('click', () => { settings.fast = !settings.fast; syncToggles(); save(); });
  addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || $('setup').open || event.target.closest?.('button')) return;
    event.preventDefault();
    if (!event.repeat) roll();
  });
  // Klick auf den Würfel zählt nur, wenn dabei nicht die Kamera gedreht wurde
  let down = null;
  $('stage').addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  $('stage').addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6 && world.hitsDie(e)) roll();
    down = null;
  });
  addEventListener('resize', fit);

  // Hinter dem Startdialog spielt der Computer gegen sich selbst
  const demo = settings.players;
  settings.players = COLOR_NAMES.map((name) => ({ name, kind: 'cpu' }));
  startGame();
  settings.players = demo;
  $('setup').showModal();

  let last = performance.now();
  requestAnimationFrame(function frame(now) {
    world.tick(Math.max(0, now - last) / 1000);
    last = now;
    requestAnimationFrame(frame);
  });

  // Für Tests: Spielzeit ohne Bildschirmtakt vorspulen
  window.leiterlispiel = {
    get game() { return game; },
    async advance(ms) {
      for (let t = 0; t < ms; t += 16) {
        world.tick(0.016);
        for (let n = 0; n < 12; n++) await null;
      }
    },
  };
}

init();
