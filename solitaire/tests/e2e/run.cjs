// 배포본(release/index.html)을 진짜 브라우저에서 둔다: 솔버의 풀이를 마우스로 끝까지, 전화기의 손가락, 설정, 이어하기, 포기.
// 실행: ./build.sh && node tests/e2e/run.cjs   (playwright 가 있어야 한다)
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path');
const URL_ = require('url').pathToFileURL(path.resolve(__dirname, '../../../release/index.html')).href;
const SHOTS = process.argv[2];

(async () => {
  const at = f => import(require('url').pathToFileURL(path.resolve(__dirname, '../../dist', f)));
  const [{ calcLayout, columnYs }, { SolitaireGame }, { solve, layoutFromSeed }, { DeckIndex: D }] =
    await Promise.all(['layout.js', 'solitaire.js', 'solver.js', 'deck.js'].map(at));
  const browser = await chromium.launch();

  /** 화면 하나. 게임과 같은 배치 함수로 카드의 자리를 구하고, 같은 판을 규칙 코드로 나란히 둔다(그림자 판). */
  async function open(opts) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('request', r => { if (/^(https?|file):/.test(r.url()) && r.url() !== URL_) errors.push('바깥 요청 ' + r.url()); });
    // 그린 횟수를 센다
    await page.addInitScript(() => { const raf = requestAnimationFrame; window.__frames = 0; window.__still = () => new Promise(ok => { const n = window.__frames; raf(() => raf(() => raf(() => ok(n === window.__frames)))); }); window.requestAnimationFrame = f => raf(t => { window.__frames++; f(t); }); });
    await page.goto(URL_);
    await page.click('#splash'); await page.waitForSelector('#splash', { state: 'detached' });     // 시작 로고를 눌러 넘긴다(logo.cjs 가 따로 본다)
    await page.waitForFunction(() => document.querySelector('#bg').style.backgroundImage);
    const g = { page, ctx, errors, shadow: new SolitaireGame() };
    g.moves = async () => Number(await page.textContent('#moves-value'));
    // 그리기가 멎을 때까지. 시간으로 재면 컴퓨터가 바쁠 때 한 프레임이 늦은 것을 멎은 것으로 잘못 본다: 화면이 세 번 갱신되는 동안 그리지 않아야 멎은 것이다.
    g.settle = async () => {
      for (let i = 0; i < 150; i++) if (await page.evaluate(() => window.__still())) return;
      throw new Error('그리기가 멎지 않는다');
    };
    g.adopt = async () => { const info = await page.textContent('#game-info'); g.shadow.deal(Number(info.match(/#(\d+)/)[1]), info.endsWith('·3장') ? 3 : 1); await g.settle(); };
    g.at = async (deck, fromTop = 0) => {                   // 덱의 위에서 fromTop 번째 카드를 잡을 자리
      const box = await page.locator('#game-canvas').boundingBox(), L = calcLayout(box.width, box.height);
      const cards = g.shadow.getDeck(deck).toArray(), n = cards.length;
      let x, y = L.topRowY + L.cardH * 0.4;
      if (deck >= D.Tab1 && deck <= D.Tab7) { x = L.tabX[deck - D.Tab1]; y = (n ? columnYs(cards.map(c => c.isOpen), L)[n - 1 - fromTop] : L.tableauY) + 7; }
      else if (deck === D.Stock) x = L.stockX;
      else if (deck === D.Waste) x = L.wasteX + Math.max(0, Math.min(3, n) - 1) * L.wasteGap;
      else x = L.foundX[deck - D.Found1];
      return [box.x + x + L.cardW * 0.6, box.y + y];
    };
    return g;
  }
  const done = async (g, name) => { assert.deepEqual(g.errors, [], name); await g.ctx.close(); console.log('통과: ' + name); };

  // ── 1. 마우스로 끝까지 두어 이긴다 ─────────────────────────────────────
  async function playToWin(draw = 1) {
    const g = await open({ viewport: { width: 1280, height: 800 } }), { page, shadow } = g;
    // 앞의 수백 수는 이펙트를 끄고 빠르게, 마지막 열두 수는 켜고 둔다.
    const toggleFx = async () => { await page.click('#btn-settings'); await page.click('.toggle:has-text("이펙트")'); await page.keyboard.press('Escape'); };
    if (draw === 3) { await page.click('#start-settings'); await page.click('#panel [data-draw="3"]'); await page.keyboard.press('Escape'); }
    await page.click('#overlay-start-btn'); await g.adopt(); await toggleFx(); assert.equal(shadow.draw, draw);
    const r = solve(layoutFromSeed(shadow.seed), { maxNodes: 5000, draw });
    assert.equal(r.status, 'solved');
    let n = 0;
    const flip = async () => { await page.mouse.click(...await g.at(D.Stock)); assert.ok(shadow.flipStock()); n++; await g.settle(); };
    const drag = async (from, to, count) => {
      const [x, y] = await g.at(from, count - 1), [tx, ty] = await g.at(to);
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + tx) / 2, (y + ty) / 2); await page.mouse.move(tx, ty); await page.mouse.up();
      assert.ok(from === D.Waste ? shadow.moveFromWaste(to) : shadow.moveCard(from, to, count)); n++;
      if (shadow.state !== 'win') await g.settle();
      assert.equal(await g.moves(), shadow.moveCount, `수 ${n}: ${from}→${to}`);
    };
    const bring = async card => { while (true) { const w = shadow.getDeck(D.Waste).top(); if (w && (w.figure - 1) * 13 + w.number - 1 === card) return; await flip(); } };
    let shot = false;
    for (const [i, m] of r.moves.entries()) {
      if (i === r.moves.length - 12) await toggleFx();
      if (m.kind === 'tableau') await drag(D.Tab1 + m.from, D.Tab1 + m.to, m.count);
      else {
        const to = m.kind === 'toFoundation' ? D.Found1 + Math.floor(m.card / 13) : D.Tab1 + m.to;
        if (m.kind === 'wasteToTableau' || m.from === 'waste') { await bring(m.card); await drag(D.Waste, to, 1); } else await drag(D.Tab1 + m.from, to, 1);
      }
      if (SHOTS && draw === 1 && !shot && i >= r.moves.length / 2) { shot = true; await page.screenshot({ path: path.join(SHOTS, 'play.png') }); }
    }
    assert.equal(shadow.state, 'win');
    await page.waitForTimeout(1900); if (SHOTS && draw === 1) await page.screenshot({ path: path.join(SHOTS, 'win1.png') });
    await page.waitForTimeout(1500); if (SHOTS && draw === 1) await page.screenshot({ path: path.join(SHOTS, 'win2.png') });
    await page.waitForSelector('.result', { timeout: 20000 });
    if (SHOTS && draw === 1) await page.screenshot({ path: path.join(SHOTS, 'win3.png') });
    assert.match(await page.textContent('.result'), /모두 올렸어요/);
    const easy = await page.evaluate(draw => JSON.parse(localStorage[draw === 3 ? 'solitaire.stats.draw3' : 'solitaire.stats']).levels.easy, draw);
    assert.deepEqual([easy.played, easy.won, easy.bestMoves], [1, 1, shadow.moveCount], '이긴 판이 통계에 한 번 들어간다');
    await page.reload(); await page.waitForTimeout(400);
    assert.equal(await page.isVisible('#overlay-continue-btn'), false, '이긴 판은 이어하기에 남지 않는다');
    await done(g, `${draw === 3 ? '세' : '한'} 장 뽑기: 마우스로 ${n}수를 두어 이김`);
  }

  // ── 2. 전화기: 스톡 연타, 두 번 누르기, 손가락으로 끌기, 이어하기 ───────
  async function phone() {
    const { defaultBrowserType: _, ...dev } = devices['Pixel 7'];
    const g = await open(dev), { page, shadow } = g, cdp = await g.ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await page.tap('#overlay-start-btn'); await g.adopt();
    const stock = await g.at(D.Stock);
    for (let i = 0; i < 10; i++) { await touch('touchStart', ...stock); await touch('touchEnd'); shadow.flipStock(); await page.waitForTimeout(90); }
    assert.equal(await g.moves(), 10, '빠르게 열 번 눌러도 한 번도 빠지지 않는다');
    await g.settle();
    // 둘 수 있는 태블로의 수를 손가락으로. 없으면 스톡을 더 넘긴다.
    let done_ = 0;
    for (let turn = 0; turn < 60 && done_ < 3; turn++) {
      let hit = null;
      for (const from of [D.Waste, 5, 6, 7, 8, 9, 10, 11]) for (let to = 5; to <= 11 && !hit; to++) {
        const deck = shadow.getDeck(from), top = deck.top();
        if (from !== to && top?.isOpen && shadow.getDeck(to).canAccept(top) && !(from > 4 && from < 12 && deck.size() === 1)) hit = [from, to];
      }
      if (!hit) { await touch('touchStart', ...stock); await touch('touchEnd'); shadow.flipStock(); await page.waitForTimeout(60); continue; }
      await g.settle();
      const [x, y] = await g.at(hit[0]), [tx, ty] = await g.at(hit[1]);
      await touch('touchStart', x, y); await touch('touchMove', (x + tx) / 2, (y + ty) / 2); await touch('touchMove', tx, ty);
      if (SHOTS && done_ === 0) await page.screenshot({ path: path.join(SHOTS, 'drag.png') });
      await touch('touchEnd');
      assert.ok(hit[0] === D.Waste ? shadow.moveFromWaste(hit[1]) : shadow.moveCard(hit[0], hit[1], 1)); done_++;
      if (SHOTS && done_ === 1) { await page.waitForTimeout(120); await page.screenshot({ path: path.join(SHOTS, 'land.png') }); }
      await g.settle(); assert.equal(await g.moves(), shadow.moveCount);
    }
    assert.ok(done_ > 0);
    // 엉뚱한 곳에 놓으면 돌아가고 수가 늘지 않는다
    const tab = [5, 6, 7, 8, 9, 10, 11].find(d => shadow.getDeck(d).top()), [x, y] = await g.at(tab), before = await g.moves();
    await touch('touchStart', x, y); await touch('touchMove', 200, 600); await touch('touchMove', 200, 640); await touch('touchEnd'); await g.settle();
    assert.equal(await g.moves(), before);
    // 가만히 있으면 그리지 않는다
    const f0 = await page.evaluate(() => window.__frames); await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => window.__frames) - f0, 0, '쉬는 동안의 프레임');
    // 닫았다 열어 이어하기
    await page.waitForTimeout(900); await page.reload();
    await page.waitForSelector('#overlay-continue-btn:visible'); await page.tap('#overlay-continue-btn'); await page.waitForTimeout(300);
    assert.equal(await g.moves(), before, '이어하기'); assert.match(await page.textContent('#game-info'), new RegExp(`#${shadow.seed} `));
    // 포기의 연출을 손가락으로 건너뛴다. 그 누름이 결과 창의 단추를 누르지 않는다
    await page.tap('#btn-settings'); await page.tap('text=이 판 포기'); await page.tap('.btn.stop'); await page.waitForTimeout(500);
    const mid = page.viewportSize(); await touch('touchStart', mid.width / 2, mid.height / 2); await touch('touchEnd');
    assert.equal(await page.isVisible('.result'), true, '눌러서 건너뛰기'); await page.waitForTimeout(400); assert.equal(await page.isVisible('.result'), true);
    await done(g, '전화기: 연타, 끌기, 쉬는 동안 0프레임, 이어하기, 건너뛰기');
  }

  // ── 3. 꾸미기가 바로 바뀌고 남는다. 포기한 판은 되살아나지 않는다 ───────
  async function settings() {
    const g = await open({ viewport: { width: 900, height: 700 } }), { page } = g;
    await page.click('#overlay-start-btn'); await g.settle();
    const pixels = () => page.evaluate(() => { const c = document.getElementById('game-canvas'); return c.toDataURL().length + ':' + c.toDataURL().slice(2000, 2400); });
    let last = await pixels(); const bgOf = () => page.evaluate(() => document.getElementById('bg').style.backgroundImage), bg0 = await bgOf();
    await page.click('#btn-settings'); await page.click('[data-row=look]');
    for (const pick of ['front:big', 'front:classic', 'back:blue', 'back:ring', 'back:classic']) {
      await page.click(`[data-pick="${pick}"]`); await page.waitForTimeout(250); await g.settle();
      const now = await pixels(); assert.notEqual(now, last, `${pick} 이 판에 바로 보인다`); last = now;
    }
    await page.click('[data-pick="bg:blue"]');
    assert.notEqual(await bgOf(), bg0);
    await page.keyboard.press('Escape');
    assert.match(await page.textContent('[data-row=look]'), /파란 펠트 · 클래식 · 클래식/);
    await page.click('.toggle:has-text("효과음")'); await page.click('.toggle:has-text("음악")'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.reload(); await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage['solitaire.settings'])),
      { bg: 'blue', front: 'classic', back: 'classic', sfx: false, music: true, vibrate: true, fx: true, logo: true, draw: 1 });
    // 창이 떠 있는 동안 판의 글쇠가 먹지 않는다
    await page.click('#overlay-start-btn'); await g.settle(); const m = await g.moves();
    await page.keyboard.press('F1'); await page.keyboard.press('s'); await page.keyboard.press('s'); await page.keyboard.press('F1');
    assert.equal(await g.moves(), m); await page.keyboard.press('s'); assert.equal(await g.moves(), m + 1);
    await page.waitForTimeout(300); await page.keyboard.press('z'); assert.equal(await page.isDisabled('#btn-undo'), true);
    // 포기: 연출 도중에 글쇠를 눌러도 되살아나지 않고, 다시 열면 이어하기가 없다
    await page.click('#btn-settings'); await page.click('text=이 판 포기'); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'giveup.png') });
    await page.click('.btn.stop'); await page.waitForTimeout(900);
    // 글쇠를 누르면 건너뛰어 바로 결과다. 이어지는 글쇠는 결과 창에 막힌다
    await page.keyboard.press(' '); assert.equal(await page.isVisible('.result'), true, '건너뛰기');
    for (const k of ['s', 'n', 'z']) await page.keyboard.press(k);
    assert.equal(await page.isVisible('.result'), true);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'lose.png') });
    await page.waitForTimeout(900); await page.reload(); await page.waitForTimeout(500);
    assert.equal(await page.isVisible('#overlay-continue-btn'), false);
    await done(g, '꾸미기와 저장, 창과 글쇠, 포기');
  }

  // ── 4. 자동완성: 한 장씩, 도중에 새 게임을 해도 섞이지 않는다 ───────────
  async function auto() {
    const g = await open({ viewport: { width: 1100, height: 800 } }), { page, shadow } = g;
    // 에이스가 보이는 판이 나올 때까지
    for (let i = 0; i < 30; i++) {
      if (i === 0) await page.click('#overlay-start-btn'); else { await page.keyboard.press('n'); await page.click('.btn.stop'); }
      await g.adopt(); if (shadow.canAutoMove()) break;
    }
    assert.ok(shadow.canAutoMove());
    await page.click('#btn-auto-complete');
    while (shadow.autoMoveOne() !== null);
    await page.waitForFunction(n => Number(document.getElementById('moves-value').textContent) === n, shadow.moveCount);
    await g.settle(); assert.equal(await page.isDisabled('#btn-auto-complete'), true);
    // 되돌리기로 처음까지, 다시 하기
    while (shadow.canUndo) { shadow.undo(); await page.keyboard.press('z'); }
    assert.equal(await page.isDisabled('#btn-undo'), true);
    const seed = await page.textContent('#game-info');
    await page.keyboard.press('s'); await page.click('#btn-restart'); await page.click('.btn.stop');
    await page.waitForFunction(() => document.getElementById('moves-value').textContent === '0', null, { timeout: 15000 });
    assert.equal(await page.textContent('#game-info'), seed, '같은 배열');
    await g.settle(); await page.click('#btn-auto-complete'); await page.keyboard.press('n'); await page.click('.btn.stop'); await g.settle();
    assert.equal(await g.moves(), 0);
    await done(g, '자동완성, 되돌리기, 다시 하기');
  }

  // ── 5. 타일이 정말 읽히고, 음악의 이음매가 들리지 않는다 ───────────────
  async function media() {
    const g = await open({ viewport: { width: 900, height: 700 } }), { MUSIC_LOOP } = await at('sound.js');
    const r = await g.page.evaluate(async ({ start, length }) => {
      const size = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.onerror = no; i.src = src; });
      const url = css => css.match(/url\("([^"]+)"\)/)[1];
      const tiles = [await size(url(getComputedStyle(document.getElementById('bg')).backgroundImage)), await size(url(getComputedStyle(document.getElementById('app'), '::before').backgroundImage))];
      const uri = SOLITAIRE_ASSETS['asset/snd/onecard_music_table.mp3'], bytes = Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), c => c.charCodeAt(0));
      const RATE = 44100, buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.buffer), d = buf.getChannelData(0);
      // 이음매의 앞뒤 0.1초가 한 바퀴 떨어진 자리와 같은 소리인가. 다르면 그만큼이 튀는 소리다.
      const a = Math.round(start * RATE), n = Math.round(length * RATE); let diff = 0, all = 0;
      for (let i = a - 4410; i < a + 4410; i++) { diff += (d[i] - d[i + n]) ** 2; all += d[i] ** 2; }
      return { tiles, seam: Math.sqrt(diff / all), room: buf.duration - start - length, loud: Math.sqrt(all / 8820) };
    }, MUSIC_LOOP);
    assert.deepEqual(r.tiles, [128, 128]);
    assert.ok(r.loud > 0.001 && r.seam < 0.1 && r.room > 0.1, `음악의 이음매 ${JSON.stringify(r)}`);
    await done(g, `배경 타일과 음악의 이음매 (차이 ${(r.seam * 100).toFixed(1)}%)`);
  }

  const all = await Promise.allSettled([playToWin(), playToWin(3), phone(), settings(), auto(), media()]);
  await browser.close();
  for (const r of all) if (r.status === 'rejected') { console.error('실패:', r.reason); process.exitCode = 1; }
})();
