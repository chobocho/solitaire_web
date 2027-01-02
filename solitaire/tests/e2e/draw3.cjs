// 세 장 뽑기: 설정에서 고르기, 두던 판의 규칙이 바뀌지 않기, 되돌리기, 이어하기, 통계 나누기, 좁고 낮은 화면.
// 끝까지 두어 이기는 것은 run.cjs 가 본다. 실행: ./build.sh && node tests/e2e/draw3.cjs [그림을 둘 폴더]   (playwright 가 있어야 한다)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path'), fs = require('fs');
const URL_ = require('url').pathToFileURL(path.resolve(__dirname, '../../../release/index.html')).href, OUT = process.argv[2];
if (OUT) fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  async function open(width = 374, height = 800) {
    const ctx = await browser.newContext({ viewport: { width, height } }), page = await ctx.newPage(), errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => { localStorage['solitaire.settings'] ??= '{"sfx":false,"fx":false,"logo":false}'; });
    const ready = () => page.waitForFunction(() => document.querySelector('#bg').style.backgroundImage);
    await page.goto(URL_); await ready();
    const g = {
      page, panel: page.locator('#panel'),
      press: name => page.locator('#panel').getByRole('button', { name, exact: true }).click(),
      text: id => page.textContent('#' + id),
      pick: async n => { await page.click(`#panel [data-draw="${n}"]`); },
      picked: () => page.locator('#panel [data-draw][aria-pressed=true]').getAttribute('data-draw'),
      /** 저장된 판의 [뽑는 장수, 덱마다의 카드 수…]. 일시정지가 바로 저장한다. */
      piles: async () => {
        await page.click('#btn-pause'); await page.waitForTimeout(250); await page.keyboard.press('Escape');
        return page.evaluate(() => new Promise(ok => { const o = indexedDB.open('solitaire-db', 1); o.onsuccess = () => { const q = o.result.transaction('saves').objectStore('saves').get('autosave'); q.onsuccess = () => { const s = q.result; o.result.close(); ok([s.draw, ...s.decks.map(d => d.cards.length)]); }; }; }));
      },
      reload: async () => { await page.reload(); await ready(); },
      played: key => page.evaluate(k => { const s = JSON.parse(localStorage[k] ?? 'null'); return s && Object.values(s.levels).reduce((a, l) => a + l.played, 0); }, key),
      done: async () => { assert.deepEqual(errors, []); await ctx.close(); },
    };
    return g;
  }
  const { DeckIndex: D } = await import(require('url').pathToFileURL(path.resolve(__dirname, '../../dist/deck.js')));
  const ONE = 'solitaire.stats', THREE = 'solitaire.stats.draw3';
  const tests = {
    async '처음에는 한 장. 세 장을 고르면 다음 새 게임부터 바뀌고, 두던 판은 그대로다'() {
      const g = await open(), { page } = g;
      await page.click('#overlay-start-btn'); await page.keyboard.press('s');
      let p = await g.piles(); assert.deepEqual([p[0], p[1 + D.Stock], p[1 + D.Waste]], [1, 23, 1]);
      await page.click('#btn-settings'); assert.equal(await g.picked(), '1');
      assert.match(await g.panel.locator('.version').textContent(), /^버전 /);
      await g.pick(3); assert.equal(await g.picked(), '3');
      assert.equal(await g.panel.locator('.version').textContent(), '다음 새 게임부터 세 장씩 뽑습니다');
      await page.keyboard.press('Escape'); await page.keyboard.press('s');
      p = await g.piles(); assert.deepEqual([p[0], p[1 + D.Stock], p[1 + D.Waste]], [1, 22, 2], '두던 판은 한 장');
      assert.ok(!(await g.text('game-info')).includes('3장'));
      await page.keyboard.press('n'); await g.press('새 게임'); await page.keyboard.press('s');
      p = await g.piles(); assert.deepEqual([p[0], p[1 + D.Stock], p[1 + D.Waste]], [3, 21, 3]);
      assert.match(await g.text('game-info'), /^#\d+ 하·3장$/); assert.equal(await g.text('moves-value'), '1');
      assert.deepEqual([await g.played(ONE), await g.played(THREE)], [1, null], '버린 판은 한 장의 통계로');
      await page.click('#btn-settings'); assert.match(await g.panel.locator('.version').textContent(), /^버전 /);
      await g.done();
    },
    async '되돌리기, 한 바퀴 돌리기, 닫았다 이어하기, 다시 하기'() {
      const g = await open(), { page } = g, key = async (k, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(k); };
      await page.click('#start-settings'); await g.pick(3); await page.keyboard.press('Escape'); await page.click('#overlay-start-btn');
      const at = async () => { const p = await g.piles(); return [p[1 + D.Stock], p[1 + D.Waste]]; };
      await key('s', 2); assert.deepEqual(await at(), [18, 6]);
      await key('z'); assert.deepEqual(await at(), [21, 3]);
      await key('s', 7); assert.deepEqual(await at(), [0, 24]);
      await key('s'); assert.deepEqual(await at(), [24, 0]); await key('z'); assert.deepEqual(await at(), [0, 24]);
      await page.click('#btn-settings'); await g.pick(1); await page.keyboard.press('Escape');      // 설정을 바꿔도 이 판은 세 장
      const info = await g.text('game-info');
      await g.piles(); await g.reload(); await page.click('#overlay-continue-btn'); await page.waitForFunction(() => !document.getElementById('btn-pause').disabled);
      assert.equal(await g.text('game-info'), info); await key('z'); assert.deepEqual(await at(), [3, 21]);
      await page.click('#btn-restart'); await g.press('다시 하기');
      await page.waitForFunction(() => document.getElementById('moves-value').textContent === '0' && !document.getElementById('btn-pause').disabled);
      await key('s'); assert.deepEqual(await at(), [21, 3], '다시 하기도 세 장');
      await g.done();
    },
    async '통계는 따로 세고, 고른 장수부터 보이며, 보는 쪽만 지운다'() {
      const g = await open(), { page } = g;
      await page.evaluate(() => { localStorage['solitaire.stats'] = JSON.stringify({ streak: 1, bestStreak: 1, levels: { easy: { played: 7, won: 5, bestTime: 90, bestMoves: 100 } } }); });
      await page.click('#start-settings'); await g.pick(3); await page.keyboard.press('Escape'); await page.click('#overlay-start-btn'); await page.keyboard.press('s');
      await page.click('#btn-settings'); await g.press('이 판 포기'); await g.press('포기'); await page.waitForSelector('.result');
      assert.deepEqual([await g.played(ONE), await g.played(THREE)], [7, 1]);
      await g.reload(); await page.click('#start-stats');
      const all = () => g.panel.locator('.records tbody tr').first().locator('td').first().textContent();
      assert.deepEqual([await g.picked(), await all()], ['3', '1']);
      await g.pick(1); assert.deepEqual([await g.picked(), await all()], ['1', '7']);
      await g.pick(3); await g.press('기록 지우기'); assert.match(await g.panel.textContent(), /세 장 뽑기의 통계/); await g.press('지우기');
      assert.deepEqual([await g.picked(), await all()], ['3', '0']); assert.deepEqual([await g.played(ONE), await g.played(THREE)], [7, 0]);
      await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#modal'), false);
      await g.done();
    },
    async '세 장 뽑기가 없던 때의 저장된 판을 이어서 둔다'() {
      const g = await open(), { page } = g;
      await page.click('#overlay-start-btn'); await page.keyboard.press('s'); await page.keyboard.press('s'); await g.piles();
      // 이 창은 닫히면서 다시 저장하므로, 닫은 다음 새 창에서 옛 모양으로 고쳐 쓴다
      const ctx = page.context(), old = await ctx.newPage(); await page.close(); await old.goto(URL_);
      await old.evaluate(() => new Promise(ok => { const o = indexedDB.open('solitaire-db', 1); o.onsuccess = () => { const t = o.result.transaction('saves', 'readwrite'), st = t.objectStore('saves'), q = st.get('autosave');
        q.onsuccess = () => { const s = q.result; delete s.draw; for (const m of s.history) m.count = 0; st.put(s, 'autosave'); }; t.oncomplete = () => { o.result.close(); ok(); }; }; }));
      await old.evaluate(() => { localStorage['solitaire.settings'] = '{"sfx":false,"fx":false,"logo":false,"draw":3}'; });
      await old.reload(); await old.click('#overlay-continue-btn'); await old.waitForFunction(() => document.getElementById('moves-value').textContent === '2');
      assert.ok(!(await old.textContent('#game-info')).includes('3장'));
      await old.keyboard.press('z'); await old.keyboard.press('z'); assert.equal(await old.isDisabled('#btn-undo'), true);
      await g.done();
    },
  };
  // 여러 크기에서 설정과 통계의 단추, 판 정보가 잘리거나 겹치지 않는가
  for (const [w, h] of [[344, 882], [360, 640], [374, 800], [384, 798], [374, 420], [667, 331], [798, 384], [844, 390], [882, 344], [832, 750], [750, 832], [753, 1204], [1204, 753], [1920, 1080]]) {
    tests[`크기 ${w}x${h}`] = async () => {
      const g = await open(w, h), { page } = g;
      const look = () => page.evaluate(() => {
        const open = !document.getElementById('modal').classList.contains('hidden'), top = open ? document.getElementById('panel') : document.getElementById('app');
        const bs = [...top.querySelectorAll('button')].filter(b => b.offsetParent).map(b => [b.textContent.trim() || b.title, b.getBoundingClientRect()]), out = [];
        const gap = (a, b) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
        for (const [t, r] of bs) if (r.left < 0 || r.right > innerWidth + 1 || r.width < 30 || r.height < 30) out.push('자리 ' + t);
        bs.forEach(([t, r], i) => { for (const [u, q] of bs.slice(i + 1)) if (gap(r, q) < 6.5) out.push(`틈 ${gap(r, q).toFixed(1)} ${t}|${u}`); });
        for (const e of top.querySelectorAll('button, .pick, h2, td, dd')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) out.push('잘림 ' + e.textContent);
        if (!open) { const s = document.querySelector('.stats').getBoundingClientRect(); if (s.left < 0 || s.right > innerWidth) out.push('판 정보가 넘침'); for (const [t, r] of bs) if (gap(s, r) < 2) out.push('판 정보와 겹침 ' + t); }
        const b = open && top.querySelector('.body'); return { out, scroll: b ? b.scrollHeight - b.clientHeight : 0 };
      });
      const shot = n => OUT && page.screenshot({ path: path.join(OUT, `${n}_${w}x${h}.png`) }), bad = [];
      await page.click('#start-settings'); await g.pick(3); await page.keyboard.press('Escape'); await page.click('[data-level=random]'); await page.click('#overlay-start-btn');
      // 흔한 판 정보는 번호까지 다 보인다
      const say = (seed, moves, time) => page.evaluate(v => { document.querySelector('#game-info span').textContent = v[0]; document.getElementById('moves-value').textContent = v[1]; document.getElementById('timer-value').textContent = v[2]; }, [seed, moves, time]);
      await page.evaluate(() => { document.querySelector('#game-info span + span').textContent = ' 하·3장'; }); await say('#12345', '234', '12:34');
      if (await page.evaluate(() => { const e = document.querySelector('#game-info span'); return e.scrollWidth > e.clientWidth; })) bad.push('번호가 잘림'); bad.push(...(await look()).out); await shot('usual');
      await page.evaluate(() => { document.querySelector('#game-info span + span').textContent = ' 랜덤·3장'; });
      // 가장 긴 판 정보: 열 자리 번호의 랜덤 판, 네 자리 이동, 세 자리 분
      await say('#4294967295', '1234', '123:45');
      assert.match(await g.text('game-info'), / 랜덤·3장$/); bad.push(...(await look()).out); await shot('board');
      await page.click('#btn-settings'); await g.pick(1); let r = await look(); bad.push(...r.out); if (r.scroll > 1 && h > 480) bad.push(`설정 스크롤 ${r.scroll}`); await shot('settings');
      await g.press('통계'); r = await look(); bad.push(...r.out); if (r.scroll > 1 && h > 480) bad.push(`통계 스크롤 ${r.scroll}`); await shot('stats');
      assert.deepEqual(bad, []); await g.done();
    };
  }
  const names = Object.keys(tests), all = await Promise.allSettled(names.map(n => tests[n]()));
  await browser.close();
  all.forEach((r, i) => { console.log(`${r.status === 'rejected' ? '실패' : '통과'}: ${names[i]}`); if (r.status === 'rejected') { console.log('  ' + r.reason.message.slice(0, 900)); process.exitCode = 1; } });
})();
