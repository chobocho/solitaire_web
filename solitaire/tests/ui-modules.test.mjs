// 화면을 모르는 모듈: 배치, 손맛, 비행, 설정, 꾸미기, 도움말. 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { calcLayout, columnYs, CARD_RATIO } from '../dist/layout.js';
import { FxClock, squash, freezeMs, SLAM_MS } from '../dist/feel.js';
import { Flights, cardKey, poseOf } from '../dist/flights.js';
import { defaultSettings, parseSettings } from '../dist/settings.js';
import { BACKGROUNDS, BACKS, FRONTS, bgImage, frontCell } from '../dist/theme.js';
import { HELP, PRIVACY_TITLE, PRIVACY_URL, isJihee } from '../dist/help.js';
import { Card, Figure } from '../dist/card.js';
import { FoundationDeck, TableauDeck, DeckIndex } from '../dist/deck.js';
import { SolitaireGame } from '../dist/solitaire.js';

const root = new URL('../', import.meta.url);
/** 판이 놓이는 칸의 크기(창에서 위아래 띠를 뺀 것) */
const BOARDS = [[344, 760], [882, 300], [832, 690], [750, 710], [1920, 1015], [1080, 1790], [360, 520], [374, 680], [844, 340], [374, 300], [667, 280]];

test('배치: 어느 크기에서도 카드가 화면 안에 있고 겹치지 않는다', () => {
  for (const [W, H] of BOARDS) {
    const L = calcLayout(W, H);
    assert.ok(L.tabX[0] >= 0 && L.tabX[6] + L.cardW <= W, `${W}x${H} 폭`);
    for (let i = 1; i < 7; i++) assert.ok(L.tabX[i] >= L.tabX[i - 1] + L.cardW + 2);
    assert.ok(L.tableauY >= L.topRowY + L.cardH);
    assert.ok(Math.abs(L.cardH / L.cardW - CARD_RATIO) < 0.03);
    // 가장 긴 줄: 뒤집힌 6장 위에 K 부터 A 까지 13장
    const ys = columnYs([...Array(6).fill(false), ...Array(13).fill(true)], L);
    assert.ok(ys.at(-1) + L.cardH <= H + 1, `${W}x${H} 긴 줄이 넘침: ${ys.at(-1) + L.cardH}`);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1], `${W}x${H} 카드가 포개짐`);
  }
});

test('시계: 멈춘 동안 시각이 그대로이고, 풀리면 건너뛰지 않고 이어진다', () => {
  const c = new FxClock();
  assert.equal(c.now(1000), 1000);
  c.hitStop(50, 1000);
  assert.equal(c.now(1000), 1000);
  assert.equal(c.now(1049), 1000);
  assert.equal(c.now(1050), 1000);
  assert.equal(c.now(1060), 1010);
  c.hitStop(50, 1100); c.hitStop(50, 1120);            // 겹치면 늦게 끝나는 쪽까지만
  assert.equal(c.now(1169), 1050);
  assert.equal(c.now(1180), 1060);
  // 어떤 순서로 불러도 뒤로 가지 않는다
  let prev = 0;
  for (let t = 1180; t < 1400; t += 7) { if (t % 3 === 0) c.hitStop(20, t); const n = c.now(t); assert.ok(n >= prev); prev = n; }
});

test('손맛: 눌림은 끝에서 0 이고, 세기가 클수록 오래 멈춘다', () => {
  assert.ok(Math.abs(squash(1, 0.2)) < 1e-9);
  assert.ok(freezeMs(0) === 0 && freezeMs(1) < freezeMs(2));
});

const spot = (card, x, y, deck, open = card.isOpen) => [cardKey(card), { card, x, y, deck, open }];
const openCard = (f, n) => { const c = new Card(f, n); c.open(); return c; };

test('비행: 자리가 바뀐 카드만 날고, 끝나면 한 번만 닿는다', () => {
  const a = openCard(Figure.Heart, 5), b = openCard(Figure.Spade, 6), still = openCard(Figure.Club, 1);
  const before = new Map([spot(a, 0, 0, 5), spot(b, 0, 20, 5), spot(still, 300, 0, 7)]);
  const after  = new Map([spot(a, 100, 0, 6), spot(b, 100, 20, 6), spot(still, 300, 0, 7)]);
  const f = new Flights();
  assert.equal(f.launch(before, after, 1000, { style: 'slam', strength: 1, gap: 30 }), 2);
  assert.ok(f.has(a) && f.has(b) && !f.has(still));
  assert.deepEqual([poseOf(f.all()[0], 1000).x, poseOf(f.all()[0], 1000 + SLAM_MS).x], [0, 100]);
  assert.equal(f.landed(1000 + SLAM_MS - 1).length, 0);
  const first = f.landed(1000 + SLAM_MS);
  assert.deepEqual(first.map(x => [x.card, x.last]), [[a, false]]);
  assert.deepEqual(f.landed(1000 + SLAM_MS + 30).map(x => [x.card, x.last]), [[b, true]]);
  assert.equal(f.size, 0);
});

test('비행: 도중에 다시 옮기면 날던 자리에서 이어지고, 같은 자리로 가던 것은 그대로다', () => {
  const a = openCard(Figure.Heart, 5), f = new Flights();
  f.launch(new Map([spot(a, 0, 0, 5)]), new Map([spot(a, 100, 0, 6)]), 0, { style: 'slam', strength: 2 });
  const same = f.all()[0], now = new Map([spot(a, 100, 0, 6)]);
  f.current(now, 150);
  const x = now.get(cardKey(a)).x;
  assert.ok(x > 0 && x < 100);
  f.launch(now, new Map([spot(a, 100, 0, 6)]), 150, { style: 'glide' });
  assert.equal(f.all()[0], same);                        // 세기와 남은 시간을 지킨다
  f.launch(now, new Map([spot(a, 0, 0, 5)]), 150, { style: 'glide' });
  assert.equal(f.size, 1);
  assert.equal(f.all()[0].x0, x);
});

test('설정: 모르는 값과 깨진 글자는 그 항목만 기본값', () => {
  const base = defaultSettings(400);
  assert.equal(base.front, 'big');
  assert.equal(defaultSettings(900).front, 'art');
  assert.equal(defaultSettings(900, true).fx, false);
  assert.equal(base.logo, true);
  assert.equal(parseSettings('{"logo":false}', base).logo, false);
  assert.equal(parseSettings('{"fx":true}', base).logo, true);           // 로고가 없던 때의 저장
  assert.deepEqual(parseSettings('{깨짐', base), base);
  assert.deepEqual(parseSettings(null, base), base);
  assert.deepEqual(parseSettings('{"bg":"blue","front":"없음","sfx":"네","music":true}', base), { ...base, bg: 'blue', music: true });
  assert.equal(parseSettings('{"bg":"walnut"}', base).bg, 'felt');   // 지금은 없는 배경을 골라 두었던 사람
});

test('꾸미기: 고를 수 있는 것마다 그림 파일이 있고, 52장의 칸이 겹치지 않는다', () => {
  assert.deepEqual(readdirSync(new URL('asset/img/', root)).filter(f => f.startsWith('bg_')).sort(),
    BACKGROUNDS.map(b => `bg_${b.id}.webp`).sort());   // 쓰지 않는 배경이 배포본에 섞이지 않는다
  for (const b of BACKGROUNDS) assert.ok(existsSync(new URL(bgImage(b.id), root)), b.id);
  for (const x of [...FRONTS, ...BACKS]) assert.ok(existsSync(new URL(x.sheet, root)), x.sheet);
  for (const f of FRONTS) {
    const seen = new Set();
    for (const s of 'shdc') for (const n of ['a', 2, 3, 4, 5, 6, 7, 8, 9, 10, 'j', 'q', 'k']) {
      const c = frontCell(f, `${s}${n}`);
      assert.ok(c.col >= 0 && c.col < c.cols && c.row >= 0 && c.row < c.rows);
      seen.add(`${c.col},${c.row}`);
    }
    assert.equal(seen.size, 52, f.id);
  }
});

test('도움말: 지희가 묻고 보희가 답하며, 말의 길이를 지킨다', () => {
  for (const p of HELP) {
    const says = p.blocks.filter(b => b.kind === 'say');
    assert.ok(isJihee(says[0].face), p.title);
    assert.ok(says.some(s => !isJihee(s.face)), p.title);
    assert.ok(says.length <= 5, p.title);
    for (const s of says) {
      assert.ok(existsSync(new URL(`asset/img/talk_${s.face}.webp`, root)), s.face);
      const lines = s.text.split(/(?<=[.?!])\s+/);
      assert.ok(lines.length <= 4, s.text);
      for (const l of lines) assert.ok(l.length <= 44, `${l.length}자: ${l}`);
    }
  }
});

test('도움말: ○/✕ 예시가 진짜 규칙과 같고, 적힌 수가 실제와 같다', () => {
  const FIG = { s: Figure.Spade, h: Figure.Heart, d: Figure.Diamond, c: Figure.Club };
  const card = name => openCard(FIG[name[0]], { a: 1, j: 11, q: 12, k: 13 }[name.slice(1)] ?? Number(name.slice(1)));
  let n = 0;
  for (const p of HELP) for (const b of p.blocks) if (b.kind === 'examples') for (const e of b.items) {
    const deck = e.place === 'tableau' ? new TableauDeck() : new FoundationDeck(FIG[(e.on ?? e.put)[0]]);
    if (e.on) deck.push(card(e.on));
    assert.equal(deck.canAccept(card(e.put)), e.ok, `${p.title}: ${e.on} ← ${e.put}`);
    n++;
  }
  assert.ok(n >= 8);
  const all = JSON.stringify(HELP);
  assert.ok(all.includes(`배경 ${BACKGROUNDS.length}가지, 앞면 ${FRONTS.length}가지, 뒷면 ${BACKS.length}가지`));
  assert.ok(all.includes('AI로 만들었습니다') && all.includes('SIL Open Font License'));
});

test('도움말: 개인정보처리방침이 있고, 게임이 하는 일과 맞다', () => {
  const page = HELP.at(-1);
  assert.equal(page.title, PRIVACY_TITLE);
  const text = JSON.stringify(page);
  for (const w of ['시행일', '수집하지 않습니다', '이 기기에만', '백업', '진동', '삭제', PRIVACY_URL]) assert.ok(text.includes(w), w);
  // "밖으로 보내지 않는다"고 적었다: 통신하는 코드가 생기면 방침부터 고쳐야 한다(assets.ts 의 fetch 는 묶기 전에 제 파일을 읽는 것이다).
  for (const f of readdirSync(new URL('src/', root)).filter(n => n.endsWith('.ts'))) {
    const code = readFileSync(new URL(`src/${f}`, root), 'utf8');
    assert.ok(!/XMLHttpRequest|WebSocket|sendBeacon|EventSource|RTCPeerConnection/.test(code), f);
    assert.ok(f === 'assets.ts' || !/\bfetch\(/.test(code), f);
  }
});

test('자동완성: 한 장씩 올린 결과가 한꺼번에 올린 것과 같다', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const one = new SolitaireGame(), all = new SolitaireGame();
    one.deal(seed); all.deal(seed);
    for (let i = 0; i < 12; i++) { one.flipStock(); all.flipStock(); }
    const could = one.canAutoMove();
    let n = 0;
    while (one.autoMoveOne() !== null) n++;
    assert.equal(could, n > 0);
    assert.equal(one.canAutoMove(), false);
    all.autoMoveAll();
    for (let f = DeckIndex.Found1; f <= DeckIndex.Found4; f++) assert.equal(one.getDeck(f).size(), all.getDeck(f).size(), `seed ${seed}`);
  }
});

test('포기한 판은 더 두거나 이어 갈 수 없다', () => {
  const g = new SolitaireGame();
  g.deal(3); g.pause(); g.giveUp(); g.resume();
  assert.equal(g.state, 'idle');
  assert.equal(g.flipStock(), false);
});

test('버전: 화면에 적힌 것과 package.json 이 같다', () => {
  const v = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;
  assert.ok(readFileSync(new URL('src/ui.ts', root), 'utf8').includes(`VERSION = '${v}'`));
  // 시작 로고 밑의 것은 스크립트보다 먼저 보여야 해서 index.html 에 적혀 있다
  assert.equal(/<div id="splash">.*?버전 ([\d.]+)<\/p><\/div>/.exec(readFileSync(new URL('index.html', root), 'utf8'))?.[1], v);
});

test('파비콘: 정사각형 PNG 이고, 페이지에 통째로 들어가므로 48KB 를 넘지 않는다', () => {
  const buf = readFileSync(new URL('img/icon.png', root));
  assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.ok(w === h && w >= 180, `${w}x${h}`);
  assert.ok(buf.length <= 48 * 1024, `${buf.length} bytes`);
});
