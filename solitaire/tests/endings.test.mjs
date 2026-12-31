// 끝의 연출: 이김(분수), 포기(불), 다시 하기(걷기)와 타는 소리. 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeckIndex as D } from '../dist/deck.js';
import { Card } from '../dist/card.js';

// 연출은 작은 캔버스에 미리 그려 둔다. 시험에서는 아무 부름이나 받는 가짜면 된다.
const fakeCanvas = (W = 800, H = 600) => ({
  width: W, height: H, clientWidth: W, clientHeight: H,
  getContext() {
    return this.ctx ??= new Proxy({ canvas: this }, { get: (o, k) => k in o ? o[k]
      : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
      : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {} });
  },
});
globalThis.document ??= { createElement: () => fakeCanvas() };
globalThis.window ??= { devicePixelRatio: 1 };
globalThis.Path2D ??= class {};
const { Fountain, jetPose } = await import('../dist/endings.js');
const { Renderer } = await import('../dist/renderer.js');
const { SolitaireGame } = await import('../dist/solitaire.js');
const { SoundManager } = await import('../dist/sound.js');

/** 스톡, 웨이스트, 태블로에 카드가 있는 판. 그려진 카드를 drawn 에 적는다. */
function board() {
  const game = new SolitaireGame(), renderer = new Renderer(fakeCanvas()), drawn = [];
  game.deal(7);
  for (let i = 0; i < 6; i++) game.flipStock();
  renderer.art.draw = (_ctx, name, x, y) => drawn.push({ name, x, y });
  return { game, renderer, drawn, L: renderer.getLayout() };
}
/** dt 초씩 끝까지 돌리고 done 이 불린 시각을 돌려준다. */
function runOut(renderer, start, dt) {
  let t = 0, ready = null;
  start(() => { ready = t; });
  while (renderer.ending && t < 20) { t += dt; renderer._stepEnding(dt); }
  return { ready, end: t };
}

test('포기: 불이 닿기 전에는 판과 똑같다. 뒤집힌 카드는 뒷면이고 앞면이 드러나지 않는다', () => {
  const { game, renderer, drawn, L } = board();
  renderer.startFailEffect(game, () => {});
  renderer._stepEnding(0.001);
  const tab = drawn.filter(d => d.y >= L.tableauY);
  assert.equal(tab.length, 28); assert.equal(tab.filter(d => d.name === null).length, 21, '뒷면');
  assert.ok(drawn.some(d => d.name === null && d.x === L.stockX && d.y === L.topRowY), '스톡');
  assert.ok(drawn.some(d => d.name === game.getDeck(D.Waste).top().imageName), '웨이스트');
  const ys = tab.filter(d => d.x === L.tabX[6]).map(d => d.y);
  assert.deepEqual(ys, [...ys].sort((a, b) => a - b), '아래에 깔린 것부터');
});

test('포기: 불은 아래에서 위로 번지고, 끝나기 전에 모든 카드에 닿는다', () => {
  const { game, renderer, L } = board();
  renderer.startFailEffect(game, () => {});
  const e = renderer.ending, at = (x, y) => e.when[e.index(x, y)];
  for (const c of e.cards) for (const [u, v] of [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5], [0.1, 0.9], [0.9, 0.9]]) {
    const w = at(c.x + L.cardW * u, c.y + L.cardH * v);
    assert.ok(w >= 0 && w <= 1.03, `닿는 때 ${w}`);
  }
  const x = L.tabX[3] + L.cardW / 2;
  assert.ok(at(x, renderer.getDeckBottomY(D.Tab4, game) - 4) < at(x, L.topRowY + 4));
});

test('연출의 길이는 화면 갱신의 빠르기와 상관없고, 끝나면 한 번만 알린다', () => {
  for (const [name, lo, hi] of [['startFailEffect', 1.7, 1.9], ['startSweepEffect', 0.5, 0.65]]) {
    for (const dt of [1 / 120, 1 / 60, 1 / 10]) {
      const { game, renderer } = board();
      let n = 0;
      const r = runOut(renderer, done => renderer[name](game, () => { n++; done(); }), dt);
      assert.equal(n, 1); assert.ok(r.ready >= lo && r.ready <= hi + dt, `${name} ${dt} ${r.ready}`);
    }
  }
});

test('타 버린 카드는 새 판을 시작할 때까지 판에 되살아나지 않는다. 건너뛰어도 그렇다', () => {
  for (const cut of [false, true]) {
    const { game, renderer } = board();
    renderer.startFailEffect(game, () => {});
    if (cut) { renderer._stepEnding(0.5); renderer.cutEnding(); } else while (renderer.ending) renderer._stepEnding(0.1);
    for (let d = 0; d <= D.Tab7; d++) assert.equal(renderer._isGone(d), true);
    renderer.resetEffects();
    assert.equal(renderer._isGone(D.Tab1), false);
  }
});

test('다시 하기: 모든 카드가 스톡의 자리로 모이고, 닿기 전에 뒷면이 된다', () => {
  const { game, renderer, drawn, L } = board();
  renderer.startSweepEffect(game, () => {});
  const e = renderer.ending;
  drawn.length = 0; e.draw(renderer.ctx, renderer.art, 0.001);
  assert.ok(drawn.filter(d => d.name !== null).length >= 8, '처음에는 앞면이 보인다');
  drawn.length = 0; e.draw(renderer.ctx, renderer.art, e.ready);
  assert.deepEqual(drawn, [{ name: null, x: L.stockX, y: L.topRowY }]);
});

test('승리: 어느 화면에서도 카드가 판 밖으로 새지 않고 바닥을 고루 쓴다', () => {
  for (const [W, H] of [[1280, 740], [800, 600], [374, 660], [844, 350]]) {
    const L = new Renderer(fakeCanvas(W, H)).getLayout(), s = { W, H, cardW: L.cardW, cardH: L.cardH, dpr: 1 }, cards = [];
    for (let f = 1; f <= 4; f++) for (let n = 1; n <= 13; n++) { const card = new Card(f, n); card.open(); cards.push({ card, x: L.foundX[f - 1], y: L.topRowY }); }
    const e = new Fountain(cards, s), hits = [0, 0, 0, 0];
    for (const j of e.jets) {
      for (let t = j.t0; t < 2.4; t += 0.02) {
        const p = jetPose(j, s, e.g, t);
        assert.ok(p.x >= s.cardW / 2 - 1e-6 && p.x <= W - s.cardW / 2 + 1e-6 && p.y <= H - s.cardH / 2 + 1e-6 && p.y >= 0, `${W}x${H} ${p.x},${p.y}`);
      }
      hits[Math.min(3, Math.floor(jetPose(j, s, e.g, j.t0 + j.fall).x / W * 4))]++;
    }
    assert.ok(hits.every(n => n >= 4), `${W}x${H} ${hits}`);
    assert.ok(e.beats.every((b, i) => i === 0 || b.at >= e.beats[i - 1].at) && e.beats.at(-1).at < e.ready && e.ready <= 4.6);
    assert.equal(new Set(e.jets.map(j => j.ring)).size, 52);
  }
});

test('이펙트를 끄면 바로 다음으로 넘어간다', () => {
  const { game, renderer } = board();
  renderer.fx = false;
  let n = 0;
  for (const k of ['startFailEffect', 'startWinEffect', 'startSweepEffect']) renderer[k](game, () => n++);
  assert.equal(n, 3); assert.equal(renderer.ending, null);
});

test('타는 소리: 효과음을 켰을 때만 나고, 찢어지지 않으며, 건너뛰면 한 번만 끊는다', async () => {
  let started = 0, stopped = 0, d;
  const gain = () => ({ gain: { value: 1, setTargetAtTime() {} }, connect: () => ({ connect() {} }) });
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  globalThis.AudioContext = class {
    state = 'running'; destination = {};
    decodeAudioData() { return Promise.resolve({ duration: 1 }); }
    createGain() { return gain(); }
    createBuffer(_c, n) { d = new Float32Array(n); return { getChannelData: () => d }; }
    createBufferSource() { return { playbackRate: {}, connect: () => ({ connect() {} }), start() { started++; }, stop() { stopped++; } }; }
  };
  const s = new SoundManager();
  s.burn(); s.init();
  s.sfx = false; s.burn(); assert.equal(started, 0);
  s.sfx = true; s.burn(); assert.equal(started, 1);
  const peak = d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.05 && peak <= 1, `가장 큰 값 ${peak}`);
  assert.ok(Math.abs(d[0]) < 0.01 && Math.abs(d.at(-1)) < 0.01);
  s.stopBurn(); s.stopBurn(); assert.equal(stopped, 1);
});
