import assert from 'node:assert/strict';
import process from 'node:process';
import { chromium } from 'playwright';

const url = process.env.CHART_QA_URL || 'http://127.0.0.1:5173/tests/fixtures/chart-tools.html';
const browser = await chromium.launch({ channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
try {
  // The guest chart uses the full tool catalog even at phone widths.
  const guest = await browser.newPage({viewport:{width:390,height:740},isMobile:true,hasTouch:true});
  await guest.goto(url + '?studies&rail=guest');
  await guest.getByRole('button',{name:'Close indicators',exact:true}).tap();
  const trash = guest.locator('[data-v4-drawing-control="delete"]');
  const pos = await trash.boundingBox();
  assert.ok(pos && pos.y >= 0 && pos.y + pos.height <= guest.viewportSize().height);
  const catalog = guest.getByRole('region',{name:'Drawing and analysis tools'});
  const distance = await catalog.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  assert.ok(distance > 0, 'catalog must scroll independently');
  assert.deepEqual(await trash.boundingBox(),pos);
  await guest.close();
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport:mobile ? {width:390,height:844} : {width:1280,height:800},
      isMobile:mobile, hasTouch:mobile,
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(5000);
    const press = button => mobile ? button.tap() : button.click();
    const control = name => page.locator('[data-v4-drawing-control="' + name + '"]');
    const count = n => page.waitForFunction(expected => window.chartToolsQA?.drawings().length === expected, n);
    const toggle = page.locator('[data-acg-mobile-audit-palette-toggle]');
    await page.goto(url + '?studies&rail=' + (mobile ? 'mobile' : 'desktop'));
    await press(page.getByRole('button',{name:'Close indicators',exact:true}));
    await page.waitForSelector('[data-acg-chart-history-ready=true]');
    if (mobile) await press(toggle);
    assert.equal(await control('delete').isDisabled(), true);
    for (const [mode, initial] of [['Strong','S'], ['Weak','W'], ['Off','']]) {
      await press(control('snap'));
      const flyout = page.getByRole('dialog',{name:'Magnet mode'});
      const bounds = await flyout.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width);
      await press(flyout.getByRole('button',{name:new RegExp('^' + mode)}));
      assert.equal(await control('snap').textContent(), initial);
    }
    await press(control('pin'));
    await press(page.getByRole('button',{name:'Horizontal line',exact:true}));
    if (mobile) await press(toggle);
    const box = await page.locator('.fixture-chart svg.touch-none').boundingBox();
    const point = y => mobile ? page.touchscreen.tap(box.x+175,box.y+y) : page.mouse.click(box.x+175,box.y+y);
    await point(160);
    await count(1);
    await point(260);
    await count(2);
    const original = await page.evaluate(() => window.chartToolsQA.drawings().map(d=>d.id));
    if (mobile) await press(toggle);
    await press(control('pin'));
    await press(page.getByRole('button',{name:'Select / move',exact:true}));
    if (mobile) await press(toggle);
    await point(260);
    await page.locator('[aria-label="Delete selected drawing"]').waitFor();
    if (mobile) await press(toggle);
    await press(control('lock'));
    await page.keyboard.press('Delete');
    assert.equal(await control('delete').isDisabled(), true);
    await count(2);
    await press(control('lock'));
    if (mobile) await press(toggle);
    await press(control('delete'));
    await count(1);
    assert.deepEqual(await page.evaluate(() => window.chartToolsQA.drawings().map(d=>d.id)), [original[0]]);
    await press(page.locator('.acg-draw-undo button'));
    await count(2);
    if (mobile) await press(toggle);
    await press(control('visibility'));
    assert.equal(await control('delete').isDisabled(), true);
    await press(control('visibility'));
    await press(control('delete'));
    const confirm = page.getByRole('dialog',{name:'Delete drawings'});
    await press(confirm.getByRole('button',{name:'Cancel'}));
    await count(2);
    await press(control('delete'));
    await press(confirm.getByRole('button',{name:'Delete',exact:true}));
    await count(0);
    await page.keyboard.press('Control+z');
    await count(2);
    await page.keyboard.press('Control+Shift+z');
    await count(0);
    await page.reload();
    await count(0);
    assert.deepEqual(errors,[]);
    console.log(mobile?'Mobile':'Desktop','drawing controls passed');
    await page.close();
  }
} finally {
  await browser.close();
}
