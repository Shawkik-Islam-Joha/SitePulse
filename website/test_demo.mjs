// Run against the actual static files, without visiting external sites.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({channel:'chromium'});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route(/^https?:/,route=>route.abort());
  await page.clock.install();
  await page.goto(new URL('./public/index.html',import.meta.url).href);
  await page.evaluate(()=>document.fonts.ready);
  const button = name=>page.getByRole('button',{name,exact:true});
  const time = page.getByRole('timer');
  assert.equal(await time.innerText(),'25:00');
  for (const width of [320,360,390,550,700,701,751,901,1080,1280]) {
    await page.setViewportSize({width,height:1000});
    const clipped = await page.evaluate(()=>{
      const elements = document.querySelectorAll('.demo,.tabs,.tabs button,.focus-preview,.preview-main,.preview-side,.preview-options');
      return [...elements].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className || el.innerText);
    });
    assert.deepEqual(clipped,[],width+'px preview overflow: '+clipped.join(', '));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if (width===390 || width===1280) {
      await page.screenshot({path:'captures/demo-'+width+'.png',animations:'disabled'});
    }
  }
  await button('15 min').click();
  assert.equal(await time.innerText(),'15:00');
  await page.getByLabel('Reddit').uncheck();
  await button('Start demo').click();
  assert.equal(await page.locator('.preview-ring [role=status]').innerText(),'1 site selected');
  await button('Dashboard').click();
  assert.ok(await page.locator('.graph').isVisible());
  await page.clock.fastForward(65000);
  await button('Focus Mode').click();
  assert.match(await time.innerText(),/^13:5[0-5]$/);
  await button('End demo').click();
  const totals=page.locator('.preview-totals b');
  assert.deepEqual(await totals.allTextContents(),['2','50']);
  await button('Start demo').click();
  await page.clock.fastForward(901000);
  await button('Start demo').waitFor();
  assert.deepEqual(await totals.allTextContents(),['3','65']);
  await button('Switch to dark theme').click();
  await page.locator('.demo').screenshot({path:'captures/demo-dark.png',animations:'disabled'});
  for (const view of ['limits','categories','recap','focus']) {
    await page.locator('[data-try="'+view+'"]').click();
    assert.equal(await page.locator('[data-view="'+view+'"]').getAttribute('aria-pressed'),'true');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS responsive preview, themes, timer completion, cancellation, view navigation');
} finally {
  await browser.close();
}
