import assert from 'node:assert/strict';

const button = (page,name) => page.getByRole('button',{name,exact:true});
const checkbox = (page,name) => page.getByRole('checkbox',{name,exact:true});

export async function checkLayout({view,context,dash,shot,saved}) {
  const customize = button(view,'Customize dashboard');
  const editor = view.getByRole('dialog',{name:'Customize dashboard'});
  const order = () => view.locator('[data-widget]').evaluateAll(nodes=>nodes.map(n=>n.dataset.widget));
  const start = await order();
  const picker = name => editor.getByRole('combobox',{name,exact:true});
  const save = async()=>{
    await button(editor,'Save layout').click();
    await editor.waitFor({state:'detached'});
  };
  await customize.click();
  assert.equal(await editor.getByRole('checkbox').count(),10);
  await checkbox(editor,'Usage chart').uncheck();
  await view.keyboard.press('Escape');
  assert.deepEqual(await order(),start);
  await customize.click();
  await picker('Default date range').selectOption('30d');
  await picker('Default chart').selectOption('bar');
  await picker('Layout').selectOption('compact');
  await checkbox(editor,'Your Usage').uncheck();
  await checkbox(editor,'Usage chart').uncheck();
  await button(editor,'Move Total usage up').press('Enter');
  assert.equal(await editor.locator('.widget-row').first().getAttribute('data-id'),'time');
  await shot(view,'010-customize');
  await save();
  await view.locator('.dashboard-widgets.compact').waitFor();
  await view.reload();
  await view.locator('.dashboard-widgets.compact').waitFor();
  assert.equal(await view.getByLabel('Date range preset').inputValue(),'30d');
  assert.equal(await view.locator('.usage-chart-card,.usage-list-card').count(),0);
  await view.locator('.pie-legend-item').first().waitFor();
  assert.equal(await view.locator('.pie-card canvas').count(),2);
  const current = await saved();
  assert.equal(current.dashboard.order[0],'time');
  assert.equal(current.settings.defaultChartType,'bar');
  assert.deepEqual(current.dashboard.hidden,['chart','sites']);
  const backup = await view.evaluate(async()=>(await import('/src/shared/storage.js')).exportAllData());
  assert.deepEqual(backup.dashboard,current.dashboard);
  // Use a completed day so ongoing tracking cannot change the test case.
  const linkedDay = await view.evaluate(async()=>{
    const {getDayKey,addDays} = await import('/src/shared/utils.js');
    return addDays(getDayKey(),-1);
  });
  assert.ok(current['day:'+linkedDay]?.sites?.['github.com']);
  const linked = await context.newPage();
  try {
    await linked.goto(dash+'#overview?day='+linkedDay+'&site=github.com');
    await linked.getByRole('dialog',{name:'Website Details'}).waitFor();
    assert.equal(await linked.getByLabel('Date range preset').inputValue(),'day');
  } finally {
    await linked.close();
  }
  await view.bringToFront();
  console.log('PASS keyboard widget order, compact layout, date and chart defaults, backup and deep links with hidden widgets');

  await customize.click();
  await checkbox(editor,'Usage chart').check();
  await save();
  await view.locator('.usage-chart-card .segmented-btn.active').filter({hasText:'Bar'}).waitFor();
  await view.setViewportSize({width:390,height:800});
  assert.ok(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await view.setViewportSize({width:1280,height:800});
  await customize.click();
  const handles = editor.locator('.widget-grip');
  await handles.nth(1).dragTo(handles.first());
  assert.equal(await editor.locator('.widget-row').first().getAttribute('data-id'),'chart');
  await button(editor,'Reset layout').click();
  await button(editor,'Cancel').click();
  assert.equal((await saved()).dashboard.density,'compact');
  await customize.click();
  await button(editor,'Reset layout').click();
  await save();
  await view.locator('.dashboard-widgets.comfortable .site-row').first().waitFor();
  assert.equal(await view.getByLabel('Date range preset').inputValue(),'day');
  assert.equal((await saved()).settings.defaultChartType,'line');
  assert.deepEqual((await saved()).dashboard.hidden,[]);
  assert.deepEqual(await order(),start);
  console.log('PASS drag reorder, narrow screen, staged reset and restoration of original dashboard');
}

export async function checkQuickActions({view,context,base,localSite,saved,edge}) {
  // Use the packaged popup in its own tab. Keep the local HTTP fixture active
  // while operating the popup DOM so tabs.query sees a real external tab.
  const page = await context.newPage();
  await page.setViewportSize({width:388,height:548});
  await page.goto(base+'/src/popup/popup.html');
  await button(page,'Resume tracking').waitFor();
  await page.getByRole('tab',{name:'Usage Stats'}).press('End');
  await page.locator('#tabActions[aria-selected=true]').waitFor();
  await page.getByText('Open a website for site actions').waitFor();
  assert.equal(await button(page,'Block website').count(),0);
  const fixture = await context.newPage();
  await fixture.goto(localSite+'action-page?test-value=example');
  await fixture.bringToFront();
  const press = (name,root=page)=>button(root,name).evaluate(node=>node.click());
  const editor = page.getByRole('dialog');
  const waitSaved = () => editor.waitFor({state:'detached'});
  try {
    await page.locator('.quick-heading strong').filter({hasText:'127.0.0.1'}).waitFor();
    assert.ok(await page.locator('#popupContent').evaluate(n=>n.scrollWidth<=n.clientWidth));
    if (edge) await page.screenshot({path:'captures/011-quick-actions.png',animations:'disabled'});
    await press('Set daily limit');
    const minutes = editor.getByLabel('Daily minutes');
    await minutes.evaluate(n=>{n.value='0';});
    await press('Save limit',editor);
    assert.ok(await editor.isVisible());
    await minutes.evaluate(n=>{n.value='17';});
    await press('Save limit',editor);
    await waitSaved();
    await button(page,'Manage site limits').waitFor();
    const limits = (await saved()).limits.filter(l=>l.target==='127.0.0.1');
    assert.equal(limits.length,1);
    assert.equal(limits[0].limitMs,17*60000);
    await press('Exclude from tracking');
    // Cancel and immediately open a new action before the queued close event.
    await button(editor,'Cancel').evaluate(n=>{
      n.click();
      if (document.querySelector('.quick-dialog')) throw Error('Cancelled dialog still mounted');
      document.querySelector('[aria-label="Exclude from tracking"]').click();
    });
    assert.ok(!(await saved()).settings.excludedDomains.includes('127.0.0.1'));
    await press('Exclude website',editor);
    await waitSaved();
    await button(page,'Remove exclusion').waitFor();
    assert.ok((await saved()).settings.excludedDomains.includes('127.0.0.1'));
    await press('Remove exclusion');
    await press('Remove exclusion',editor);
    await waitSaved();
    assert.ok(!(await saved()).settings.excludedDomains.includes('127.0.0.1'));
    await press('Block website');
    await editor.getByLabel('Block when').evaluate(n=>{n.value='focus';});
    await editor.getByRole('checkbox').evaluate(n=>n.click());
    await press('Save block',editor);
    await waitSaved();
    const data = await saved();
    assert.deepEqual(data.blocking.rules[0].domains,['127.0.0.1']);
    assert.equal(data.blocking.rules[0].strict,true);
    assert.equal(data.blocking.rules[0].mode,'focus');
    assert.equal(data.settings.trackingEnabled,false);
    assert.equal(data.activeSession,null);
    assert.doesNotMatch(JSON.stringify(data),/action-page|test-value=example/);
    console.log('PASS popup target, custom daily limit, exclusion cancellation and removal, focus-only block while tracking stays paused');
    await press('Resume tracking');
    await page.locator('#trackingToggle[aria-checked=true]').waitFor();
    assert.ok((await saved()).settings.trackingEnabled);
    const opened = context.waitForEvent('page');
    await press('Today’s stats');
    const stats = await opened;
    await stats.waitForURL(base+'/src/dashboard/dashboard.html#overview?day=*');
    await stats.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
    assert.equal(await stats.getByLabel('Date range preset').inputValue(),'day');
    await stats.close();
    console.log('PASS popup keyboard navigation, unsupported tab, one-click resume and today shortcut');
  } catch (error) {
    if (!page.isClosed()) console.log('Popup controls',await page.locator('body').innerText().catch(()=>''));
    throw error;
  } finally {
    await fixture.close();
    if (!page.isClosed()) await page.close();
    await view.bringToFront();
  }
}
