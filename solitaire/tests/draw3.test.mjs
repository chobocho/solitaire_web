// 세 장 뽑기: 규칙, 되돌리기, 저장, 풀이기, 판 목록, 통계. 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SolitaireGame } from '../dist/solitaire.js';
import { DeckIndex } from '../dist/deck.js';
import { solve, layoutFromSeed } from '../dist/solver.js';
import { classify, difficultyOfSeed, pickSeedByLfsr, DIFFICULTIES } from '../dist/difficulty.js';
import { SEEDS3 } from '../dist/seeds3.js';
import { LFSR_PERIOD } from '../dist/lfsr.js';
import { defaultSettings, parseSettings } from '../dist/settings.js';

const cid = c => (c.figure - 1) * 13 + c.number - 1;
const cards = (g, d) => g.getDeck(d).toArray().map(c => `${cid(c)}${c.isOpen ? '+' : '-'}`);
const all = g => Array.from({ length: 13 }, (_, d) => cards(g, d));
const deal = (seed, draw) => { const g = new SolitaireGame(); g.deal(seed, draw); return g; };
const sizes = g => [g.getDeck(DeckIndex.Stock).size(), g.getDeck(DeckIndex.Waste).size()];

test('세 장 뽑기: 한 번에 세 장을 넘기고 마지막에 넘긴 카드가 맨 위다', () => {
  const one = deal(8, 1), three = deal(8, 3);
  assert.deepEqual(all(one), all(three), '같은 번호는 같은 배치');
  for (let i = 0; i < 3; i++) one.flipStock();
  three.flipStock();
  assert.deepEqual(all(one), all(three));
  assert.deepEqual([one.moveCount, three.moveCount], [3, 1]);
  assert.deepEqual([one.draw, three.draw, deal(8).draw], [1, 3, 1]);
});

test('세 장 뽑기: 모자라면 남은 만큼 넘기고, 다 넘기면 같은 순서로 다시 넘긴다', () => {
  const g = deal(8, 3);
  for (const d of [DeckIndex.Stock]) { g.getDeck(d).pop(); g.getDeck(d).pop(); }     // 22장
  const first = [];
  for (let i = 0; i < 8; i++) { g.flipStock(); first.push(cid(g.getDeck(DeckIndex.Waste).top())); }
  assert.deepEqual(sizes(g), [0, 22]);
  g.flipStock(); assert.deepEqual(sizes(g), [22, 0]);
  assert.deepEqual(first.map(() => { g.flipStock(); return cid(g.getDeck(DeckIndex.Waste).top()); }), first);
});

test('세 장 뽑기: 되돌리면 넘기기 전과 똑같다 (다시 넘기기와 모자란 묶음까지)', () => {
  const g = deal(12, 3), seen = [JSON.stringify(all(g))];
  for (let i = 0; i < 20; i++) { g.flipStock(); seen.push(JSON.stringify(all(g))); }
  while (seen.pop() && seen.length) { assert.ok(g.undo()); assert.equal(JSON.stringify(all(g)), seen.at(-1)); }
  assert.equal(g.canUndo, false);
});

test('세 장 뽑기: 저장하고 이어도, 다시 하기를 해도 규칙이 남는다', () => {
  const g = deal(12, 3); g.flipStock(); g.flipStock();
  const h = new SolitaireGame(), snap = JSON.parse(JSON.stringify(g.serialize(7)));
  assert.equal(h.restore(snap), 7); assert.equal(h.draw, 3);
  h.undo(); assert.deepEqual(sizes(h), [21, 3]);
  h.flipStock(); assert.deepEqual(sizes(h), [18, 6]);
  h.restart(); h.flipStock(); assert.deepEqual(sizes(h), [21, 3]);
});

test('세 장 뽑기가 없던 때의 저장본은 한 장으로 읽고 되돌릴 수 있다', () => {
  const g = deal(12, 1); g.flipStock(); g.flipStock();
  const old = JSON.parse(JSON.stringify(g.serialize(7)));
  delete old.draw; for (const m of old.history) m.count = 0;
  const h = deal(8, 3); h.restore(old);
  assert.equal(h.draw, 1); h.undo(); assert.deepEqual(sizes(h), [23, 1]); h.flipStock(); assert.deepEqual(sizes(h), [22, 2]);
});

/** 풀이를 진짜 규칙으로 둔다. 카드가 맨 위로 오지 않으면 실패한다. */
function play(seed, moves) {
  const g = deal(seed, 3);
  const bring = id => { for (let n = 0; n < 40; n++) { const w = g.getDeck(DeckIndex.Waste).top(); if (w && cid(w) === id) return true; if (!g.flipStock()) return false; } return false; };
  for (const m of moves) {
    const to = m.kind === 'toFoundation' ? DeckIndex.Found1 + Math.floor(m.card / 13) : DeckIndex.Tab1 + m.to;
    if (m.kind === 'tableau') assert.ok(g.moveCard(DeckIndex.Tab1 + m.from, to, m.count));
    else if (m.kind === 'wasteToTableau' || m.from === 'waste') { assert.ok(bring(m.card), `${seed}: ${m.card} 이 맨 위로 오지 않음`); assert.ok(g.moveFromWaste(to)); }
    else assert.ok(g.moveCard(DeckIndex.Tab1 + m.from, to, 1));
  }
  return g.state;
}

test('풀이기: 세 장 뽑기에서 꺼낼 수 없는 카드는 쓰지 않는다', () => {
  const pile = up => ({ down: [], up }), tableau = [pile([]), pile([]), pile([]), pile([]), pile([]), pile([]), pile([])];
  // ♣ 3, 2, A 순서로 넘어온다: 한 장씩이면 풀리고, 세 장이면 A 가 맨 위라 역시 풀린다. 거꾸로면 세 장에서는 3 만 보인다.
  for (const [talon, want] of [[[2, 1, 0], 'solved'], [[0, 1, 2], 'unsolvable']]) {
    assert.equal(solve({ tableau, talon }, { draw: 3 }).status, want);
    assert.equal(solve({ tableau, talon }).status, 'solved');
  }
});

test('판 목록: 난이도마다 표본이 세 장 뽑기로 정말 풀리고 난이도도 맞는다', () => {
  for (const d of DIFFICULTIES) {
    const list = SEEDS3[d], step = Math.floor(list.length / 12);
    for (let i = 0; i < list.length; i += step) {
      const r = solve(layoutFromSeed(list[i]), { maxNodes: 10000, draw: 3 });
      assert.equal(r.status, 'solved'); assert.equal(classify(r.nodes, 3), d);
      assert.equal(play(list[i], r.moves), 'win', `판 ${list[i]}`);
    }
  }
});

test('판 목록: 겹치지 않고 LFSR 한 바퀴에 들어가며, 난이도는 뽑는 장수마다 따로 안다', () => {
  const every = DIFFICULTIES.flatMap(d => SEEDS3[d]);
  assert.equal(new Set(every).size, every.length);
  for (const d of DIFFICULTIES) {
    assert.ok(SEEDS3[d].length >= 1000 && SEEDS3[d].length <= LFSR_PERIOD, `${d} ${SEEDS3[d].length}`);
    const r = pickSeedByLfsr(d, 1, 3); assert.ok(SEEDS3[d].includes(r.seed)); assert.equal(difficultyOfSeed(r.seed, 3), d);
  }
  assert.ok(every.some(s => difficultyOfSeed(s, 1) !== difficultyOfSeed(s, 3)));
});

test('설정: 뽑는 장수는 1과 3만 받고, 없으면 한 장이다', () => {
  const base = defaultSettings(400); assert.equal(base.draw, 1);
  assert.equal(parseSettings('{"draw":3}', base).draw, 3);
  for (const bad of ['{}', '{"draw":2}', '{"draw":"3"}', '{"draw":null}']) assert.equal(parseSettings(bad, base).draw, 1);
});

test('LFSR: 난이도마다 목록을 한 바퀴 도는 동안 같은 판이 나오지 않고, 한 바퀴 뒤에는 처음 판이 나온다', () => {
  for (const d of DIFFICULTIES) {
    const n = SEEDS3[d].length, seen = new Set();
    let state = 1000, first = 0;
    for (let i = 0; i < n; i++) { const r = pickSeedByLfsr(d, state, 3); state = r.state; first ||= r.seed; seen.add(r.seed); }
    assert.equal(seen.size, n, d);
    assert.equal(pickSeedByLfsr(d, state, 3).seed, first, d);
  }
});
