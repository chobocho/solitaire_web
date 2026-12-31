// 안드로이드 앱(solitaire2 저장소) 안에서: 뒤로 가기와 종료. 앱이 넣어 주는 통로(SolitaireApp)를 흉내 낸다.
// 실행: ./build.sh && node tests/e2e/app.cjs   (playwright 가 있어야 한다)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path');
const URL_ = require('url').pathToFileURL(path.resolve(__dirname, '../../../release/index.html')).href;

(async () => {
  const browser = await chromium.launch();
  /** inApp 이 아니면 브라우저다: 통로가 없다. */
  async function open(logo = false, inApp = true) {
    const page = await browser.newPage({ viewport: { width: 374, height: 800 } }), errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(([logo, inApp]) => {
      localStorage.setItem('solitaire.settings', JSON.stringify({ sfx: false, fx: false, logo }));
      window.sent = [];
      if (inApp) window.SolitaireApp = { postMessage: m => window.sent.push(m) };
    }, [logo, inApp]);
    await page.goto(URL_);
    const panel = page.locator('#panel');
    return {
      page, panel, errors,
      /** 앱이 하는 그대로 부른다(MainActivity.java) */
      back: async () => assert.equal(await page.evaluate(() => (window.solitaireBack ? window.solitaireBack() : 'none')), 'done', '게임이 처리했다'),
      press: name => panel.getByRole('button', { name, exact: true }).click(),
      asking: async () => await page.locator('#modal:not(.hidden)').count() === 1 && (await panel.textContent()).includes('게임을 종료할까요?'),
      closed: async () => await page.locator('#modal.hidden').count() === 1,
      sent: () => page.evaluate(() => window.sent.join()),
      done: async () => { assert.deepEqual(errors, []); await page.close(); },
    };
  }
  const tests = {
    async '"종료"를 누르면 앱에 닫아 달라고 한 번 알린다'() {
      const g = await open();
      await g.page.click('#overlay-start-btn');
      await g.page.click('#btn-exit');
      assert.equal(await g.sent(), '', '묻는 동안에는 알리지 않는다');
      await g.press('종료'); await g.page.waitForTimeout(700);
      assert.equal(await g.sent(), 'exit'); await g.done();
    },
    async '뒤로 가기: 열린 창부터 닫고, 없으면 묻고, 묻는 중에 한 번 더 누르면 종료한다'() {
      const g = await open();
      await g.page.click('#overlay-start-btn');
      await g.page.click('#btn-settings');
      await g.back(); assert.ok(await g.closed(), '설정만 닫는다');
      await g.back(); assert.ok(await g.asking(), '묻는다');
      await g.press('계속하기'); assert.ok(await g.closed(), '이어서 둔다');
      await g.back(); assert.ok(await g.asking(), '다시 묻는다'); assert.equal(await g.sent(), '');
      await g.back(); assert.equal(await g.sent(), 'exit', '두 번째 누름에 종료한다'); await g.done();
    },
    async '아무것도 누르지 않았어도 시작 화면에서 묻는다. 기록은 쌓지 않는다'() {
      const g = await open(), n = await g.page.evaluate(() => history.length);
      await g.back(); assert.ok(await g.asking());
      await g.press('계속하기');
      assert.equal(await g.page.evaluate(() => history.length), n); assert.equal(await g.sent(), ''); await g.done();
    },
    async '로고가 떠 있으면 로고만 걷는다'() {
      const g = await open(true);
      await g.back(); await g.page.waitForSelector('#splash', { state: 'detached' });
      assert.ok(await g.closed()); assert.equal(await g.sent(), ''); await g.done();
    },
    async '브라우저에서는 전과 같다: 기록을 쌓고, 묻는 중의 뒤로가기는 "계속하기"다'() {
      const g = await open(false, false);
      await g.page.click('#overlay-start-btn');
      assert.equal(await g.page.evaluate(() => history.state?.guard), 4, '쌓은 칸');
      await g.page.evaluate(() => history.back()); await g.page.waitForTimeout(200); assert.ok(await g.asking());
      await g.page.evaluate(() => history.back()); await g.page.waitForTimeout(200); assert.ok(await g.closed()); await g.done();
    },
  };
  const names = Object.keys(tests), all = await Promise.allSettled(names.map(n => tests[n]()));
  await browser.close();
  all.forEach((r, i) => { console.log(`${r.status === 'fulfilled' ? '통과' : '실패'}: ${names[i]}${r.reason ? `\n  ${r.reason.message}` : ''}`); if (r.reason) process.exitCode = 1; });
})();
