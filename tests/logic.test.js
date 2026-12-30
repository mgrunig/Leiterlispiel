import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOAL, TYPES, applyRoll, cellToGrid, createBoard, createGame, gridToCell,
  moveRandomElement, nextPlayer, rollDie,
} from '../src/logic.js';

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertValid(board) {
  const cells = [...board.elements.flatMap((e) => [e.from, e.to]), ...board.specials.map((s) => s.cell)];
  assert.equal(new Set(cells).size, cells.length, 'jedes Feld nur einmal belegt');
  assert.ok(cells.every((c) => c > 1 && c < GOAL), 'Start und Ziel bleiben frei');
  for (const e of board.elements) {
    const rule = TYPES[e.type];
    const a = cellToGrid(e.from);
    const b = cellToGrid(e.to);
    const rows = (b.row - a.row) * rule.dir;
    assert.ok(rows >= rule.rows[0] && rows <= rule.rows[1]);
    assert.ok(Math.abs(b.col - a.col) <= rule.cols);
  }
}

const empty = () => ({ elements: [], specials: [] });
const two = [{ name: 'A' }, { name: 'B' }];

test('Feldnummern laufen in Schlangenlinie', () => {
  assert.deepEqual(cellToGrid(1), { row: 0, col: 0 });
  assert.deepEqual(cellToGrid(10), { row: 0, col: 9 });
  assert.deepEqual(cellToGrid(11), { row: 1, col: 9 });
  assert.deepEqual(cellToGrid(100), { row: 9, col: 0 });
  for (let c = 1; c <= GOAL; c++) {
    const { row, col } = cellToGrid(c);
    assert.equal(gridToCell(row, col), c);
  }
});

test('Zufällige Bretter sind gültig', () => {
  for (let s = 0; s < 300; s++) assertValid(createBoard(seeded(s)));
});

test('Wandernde Elemente bleiben gültig und meiden Figuren', () => {
  const rng = seeded(7);
  const board = createBoard(rng);
  for (let i = 0; i < 500; i++) {
    const pawns = [rollDie(rng) * 15, rollDie(rng) * 9];
    const moved = moveRandomElement(board, pawns, rng);
    assertValid(board);
    if (moved) assert.ok(!pawns.includes(moved.from) && !pawns.includes(moved.to));
  }
});

test('Element versetzt die Figur', () => {
  const board = { elements: [{ id: 0, type: 'ladder', from: 4, to: 25 }], specials: [] };
  const game = createGame(two, { board });
  const r = applyRoll(game, 3);
  assert.deepEqual(r.path, [2, 3, 4]);
  assert.equal(r.element.id, 0);
  assert.equal(game.players[0].cell, 25);
});

test('Ziel: ohne genauen Wurf gewonnen, mit genauem Wurf zurück', () => {
  const loose = createGame(two, { board: empty() });
  loose.players[0].cell = 98;
  assert.deepEqual(applyRoll(loose, 5), { path: [99, 100], element: null, special: null, win: true });
  assert.equal(loose.winner, 0);

  const exact = createGame(two, { board: empty(), exact: true });
  exact.players[0].cell = 98;
  assert.deepEqual(applyRoll(exact, 5).path, [99, 100, 99, 98, 97]);
  assert.equal(exact.winner, null);
});

test('Aussetzen gilt genau einmal', () => {
  const game = createGame(two, { board: { elements: [], specials: [{ type: 'pause', cell: 3 }] } });
  assert.equal(applyRoll(game, 2).special, 'pause');
  assert.deepEqual(nextPlayer(game), { skipped: [], roundDone: false });
  assert.deepEqual(nextPlayer(game), { skipped: [0], roundDone: true });
  assert.equal(game.current, 1);
  nextPlayer(game);
  assert.equal(game.current, 0);
});

test('Ganze Partien enden, auch mit Wandern und genauem Ziel', () => {
  const lengths = [];
  for (let s = 0; s < 1000; s++) {
    const rng = seeded(s);
    const game = createGame(two, { exact: s % 2 === 0, board: createBoard(rng) });
    let turns = 0;
    while (game.winner === null) {
      assert.ok(++turns < 5000, 'Partie endet nicht');
      const r = applyRoll(game, rollDie(rng));
      if (r.win || r.special === 'again') continue;
      if (nextPlayer(game).roundDone) moveRandomElement(game.board, game.players.map((p) => p.cell), rng);
    }
    lengths.push(turns);
  }
  lengths.sort((a, b) => a - b);
  console.log(`Median ${lengths[500]} Würfe, 95 % unter ${lengths[950]}`);
});
