// Reine Spiellogik ohne Darstellung. Läuft im Browser und unter Node.

export const SIZE = 10;
export const GOAL = SIZE * SIZE;

// rows: erlaubte Reihendifferenz, cols: maximale Spaltendifferenz
export const TYPES = {
  ladder: { dir: 1, rows: [1, 4], cols: 3, label: 'Leiter' },
  rocket: { dir: 1, rows: [3, 6], cols: 5, label: 'Rakete' },
  flower: { dir: 1, rows: [1, 3], cols: 2, label: 'Blume' },
  snake: { dir: -1, rows: [1, 5], cols: 4, label: 'Schlange' },
  slide: { dir: -1, rows: [1, 3], cols: 3, label: 'Rutschbahn' },
};

const BOARD_PLAN = [
  'rocket', 'snake', 'snake', 'snake', 'snake', 'ladder', 'ladder',
  'ladder', 'ladder', 'slide', 'slide', 'flower', 'flower',
];
const SPECIAL_PLAN = ['again', 'again', 'again', 'pause', 'pause'];

/** Feldnummer 1 bis 100 zu Reihe und Spalte, Zählung in Schlangenlinie. */
export function cellToGrid(cell) {
  const i = cell - 1;
  const row = Math.floor(i / SIZE);
  const k = i % SIZE;
  return { row, col: row % 2 === 0 ? k : SIZE - 1 - k };
}

export function gridToCell(row, col) {
  return row * SIZE + (row % 2 === 0 ? col : SIZE - 1 - col) + 1;
}

const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

export function rollDie(rng = Math.random) {
  return randInt(rng, 1, 6);
}

function cross(p, q, r) {
  return (q.col - p.col) * (r.row - p.row) - (q.row - p.row) * (r.col - p.col);
}

function pointNearSegment(p, a, b) {
  const dc = b.col - a.col;
  const dr = b.row - a.row;
  const t = Math.max(0, Math.min(1, ((p.col - a.col) * dc + (p.row - a.row) * dr) / (dc * dc + dr * dr)));
  return Math.hypot(p.col - a.col - t * dc, p.row - a.row - t * dr) < 0.6;
}

/** Zählt, wie stark sich zwei Elemente auf dem Brett in die Quere kommen. */
function conflict(e, f) {
  const [a, b, c, d] = [e.from, e.to, f.from, f.to].map(cellToGrid);
  const crossing = cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
  const near = [pointNearSegment(c, a, b), pointNearSegment(d, a, b), pointNearSegment(a, c, d), pointNearSegment(b, c, d)];
  return (crossing ? 2 : 0) + near.filter(Boolean).length;
}

function usedCells(elements, specials) {
  const used = new Set([1, GOAL]);
  for (const e of elements) used.add(e.from).add(e.to);
  for (const s of specials) used.add(s.cell);
  return used;
}

/** Sucht einen freien Platz, der andere Elemente möglichst wenig kreuzt. */
function findPlace(type, others, blocked, rng) {
  const rule = TYPES[type];
  let best = null;
  let bestScore = Infinity;
  for (let tries = 0, found = 0; tries < 3000 && found < 60; tries++) {
    const from = randInt(rng, 2, GOAL - 1);
    const a = cellToGrid(from);
    const row = a.row + rule.dir * randInt(rng, ...rule.rows);
    const col = a.col + randInt(rng, -rule.cols, rule.cols);
    if (row < 0 || row >= SIZE || col < 0 || col >= SIZE) continue;
    const to = gridToCell(row, col);
    if (blocked.has(from) || blocked.has(to)) continue;
    found++;
    const place = { from, to };
    const score = others.reduce((sum, o) => sum + conflict(place, o), 0);
    if (score < bestScore) [best, bestScore] = [place, score];
    if (score === 0) break;
  }
  return best;
}

export function createBoard(rng = Math.random) {
  const elements = [];
  BOARD_PLAN.forEach((type, id) => {
    const place = findPlace(type, elements, usedCells(elements, []), rng);
    elements.push({ id, type, ...place });
  });
  const specials = [];
  for (const type of SPECIAL_PLAN) {
    const used = usedCells(elements, specials);
    let cell;
    do cell = randInt(rng, 3, GOAL - 2); while (used.has(cell));
    specials.push({ type, cell });
  }
  return { elements, specials };
}

/**
 * Versetzt ein zufälliges Element. Felder mit Figuren bleiben frei, damit
 * niemand ohne eigenen Zug auf einem Element steht.
 */
export function moveRandomElement(board, pawnCells, rng = Math.random) {
  const element = board.elements[randInt(rng, 0, board.elements.length - 1)];
  const others = board.elements.filter((e) => e !== element);
  const blocked = usedCells(board.elements, board.specials);
  for (const c of pawnCells) blocked.add(c);
  const place = findPlace(element.type, others, blocked, rng);
  if (!place) return null;
  Object.assign(element, place);
  return element;
}

export function createGame(players, { exact = false, board = createBoard() } = {}) {
  return {
    board,
    exact,
    players: players.map((p) => ({ ...p, cell: 1, skip: false })),
    current: 0,
    winner: null,
  };
}

/**
 * Führt einen Wurf für die aktuelle Figur aus und meldet, was passiert:
 * path (Felder der Reihe nach), element, special und win.
 */
export function applyRoll(game, value) {
  const player = game.players[game.current];
  const path = [];
  let cell = player.cell;
  let step = 1;
  for (let i = 0; i < value; i++) {
    if (cell === GOAL) {
      if (!game.exact) break;
      step = -1;
    }
    cell += step;
    path.push(cell);
  }
  const element = game.board.elements.find((e) => e.from === cell) ?? null;
  if (element) cell = element.to;
  const special = game.board.specials.find((s) => s.cell === cell)?.type ?? null;
  player.cell = cell;
  if (special === 'pause') player.skip = true;
  if (cell === GOAL) game.winner = game.current;
  return { path, element, special, win: cell === GOAL };
}

/** Gibt weiter. Liefert übersprungene Figuren und ob eine Runde voll ist. */
export function nextPlayer(game) {
  const skipped = [];
  let roundDone = false;
  for (;;) {
    game.current = (game.current + 1) % game.players.length;
    if (game.current === 0) roundDone = true;
    const player = game.players[game.current];
    if (!player.skip) return { skipped, roundDone };
    player.skip = false;
    skipped.push(game.current);
  }
}
