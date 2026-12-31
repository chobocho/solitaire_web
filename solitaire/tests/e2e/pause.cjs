// 시계가 멈춘 동안 판이 흐려지는가: 멈춘 채 수를 궁리할 수 없게. 창을 닫으면 다시 또렷하다. 끝의 연출과 결과 창에서는 보인다.
// 실행: ./build.sh && node tests/e2e/pause.cjs [그림을 둘 폴더]   (playwright 가 있어야 한다)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path'), fs = require('fs');
const URL_ = require('url').pathToFileURL(path.resolve(__dirname, '../../../release/index.html')).href, OUT = process.argv[2];
if (OUT) fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const blur = page => page.evaluate(() => Number(/blur\(([\d.]+)px\)/.exec(getComputedStyle(document.getElementById('game-canvas')).filter)?.[1] ?? 0));
  async function check(width, height) {
    const page = await browser.newPage({ viewport: { width, height } }), at = `${width}x${height}`, errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('solitaire.settings', '{"sfx":false,"fx":false,"logo":false}'));
    await page.goto(URL_);
    await page.click('#overlay-start-btn');
    await page.waitForTimeout(300);
    assert.equal(await blur(page), 0, `${at} 두는 중`);
    const panel = page.locator('#panel'), press = name => panel.getByRole('button', { name, exact: true }).click();
    const shows = {
      pause: () => page.click('#btn-pause'), settings: () => page.click('#btn-settings'), help: () => page.keyboard.press('F1'),
      new: () => page.click('#btn-new'), restart: () => page.click('#btn-restart'), exit: () => page.click('#btn-exit'),
    };
    for (const [id, show] of Object.entries(shows)) {
      await show();
      assert.ok(await blur(page) >= 12, `${at} ${id}: 흐려지지 않음`);
      if (id === 'exit') {                                             // "닫기"는 창만 닫는 말로 읽힐 수 있다
        const text = await panel.textContent();
        assert.ok(text.includes('게임을 종료할까요?') && !text.includes('닫'), text);
        assert.equal(await panel.getByRole('button', { name: '종료', exact: true }).count(), 1);
      }
      if (OUT) await page.screenshot({ path: path.join(OUT, `${id}_${at}.png`) });
      await page.keyboard.press('Escape');
      assert.equal(await blur(page), 0, `${at} ${id}: 닫은 뒤`);
    }
    // 다시 하기와 포기: 연출이 시작되는 순간부터 보인다
    await shows.restart(); await press('다시 하기');
    assert.equal(await blur(page), 0, `${at} 다시 하기의 연출`);
    await page.waitForFunction(() => !document.getElementById('btn-pause').disabled); await page.waitForTimeout(1500);
    assert.equal(await blur(page), 0, `${at} 다시 시작한 판`);
    await shows.settings(); await press('이 판 포기');
    assert.ok(await blur(page) >= 12, `${at} 포기를 묻는 창`);
    await press('포기');
    assert.equal(await blur(page), 0, `${at} 포기의 연출`);
    await page.waitForSelector('#panel .result');
    assert.equal(await blur(page), 0, `${at} 결과 창`);
    await press('새 게임');
    assert.equal(await blur(page), 0, `${at} 다음 판`);
    assert.deepEqual(errors, []); await page.close(); console.log('통과: ' + at);
  }
  const all = await Promise.allSettled([[374, 800], [844, 390], [1920, 1080]].map(s => check(...s)));
  await browser.close();
  for (const r of all) if (r.status === 'rejected') { console.log('실패: ' + r.reason.message); process.exitCode = 1; }
})();
