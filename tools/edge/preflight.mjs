// Only on an isolated Linux CI desktop, using a disposable browser profile.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { checkLayout, checkQuickActions } from './dashboard-preflight.mjs';
import { sampleHistory } from './samples.mjs';

const [, , root, channel] = process.argv;
const edge = channel === 'msedge';
const context = await chromium.launchPersistentContext('', {
  channel,
  headless: false,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  locale: 'en-US',
  ignoreDefaultArgs: ['--disable-extensions'],
  args: edge ? [] : ['--load-extension=' + root, '--disable-extensions-except=' + root]
});
context.setDefaultTimeout(12000);
const button = (page, name) => page.getByRole('button', {name, exact:true});
const errors = [];
const server = createServer((req, res) => res.end('Local timing fixture'));
const waitForWelcome = async () => {
  for (let i=0; i<60; i++) {
    const tab = context.pages().find(p => p.url().endsWith('/src/welcome/welcome.html'));
    if (tab) return tab;
    await delay(250);
  }
  throw Error('Welcome page missing after install.');
};
try {
  if (edge) {
    // Edge does not support Chromium's automation switch for unpacked extensions.
    // Use the ordinary developer UI and native folder chooser instead.
    const manager = await context.newPage();
    await manager.goto('edge://extensions/');
    await manager.bringToFront();
    const developer = manager.locator('fluent-switch#dev-switch')
      .or(manager.getByRole('switch',{name:/developer mode/i})).first();
    const load = manager.getByText(/load unpacked/i).first();
    if (!(await load.isVisible())) await developer.click();
    try {
      await load.waitFor();
    } catch (err) {
      console.log('Edge controls:', (await manager.locator('body').ariaSnapshot()).slice(0,2200));
      console.log('Developer mode control:', await developer.evaluate(el=>el.outerHTML));
      throw err;
    }
    const xdo = (...args) => execFileSync('xdotool',args,{encoding:'utf8'}).trim();
    const before = xdo('getactivewindow');
    const opened = load.click().catch(e => console.log(e.message));
    for (let i=0;i<40 && xdo('getactivewindow')===before;i++) await delay(200);
    assert.notEqual(xdo('getactivewindow'),before,'Expected a native folder picker');
    console.log('Folder picker:',xdo('getactivewindow','getwindowname'));
    // The disposable home has one package folder sorted before standard folders.
    // GTK can leave Open disabled if a path is entered in the Recent view.
    const chooser=xdo('getactivewindow');
    const geometry=Object.fromEntries(xdo('getwindowgeometry','--shell',chooser)
      .split('\n').map(pair=>pair.split('=')));
    const click=(x,y)=>{
      assert.equal(xdo('getactivewindow'),chooser);
      xdo('mousemove','--window',chooser,String(x),String(y),'click','1');
    };
    await delay(550);
    xdo('key','alt+Home');
    await delay(900);
    click(245,85);
    await delay(400);
    click(Number(geometry.WIDTH)-50,Number(geometry.HEIGHT)-23);
    await opened;
    await delay(2500);
    if (!context.pages().some(p=>p.url().includes('/welcome/'))) {
      console.log('Window after selection:',xdo('getactivewindow','getwindowname'));
      console.log('Manager state:',(await manager.locator('body').ariaSnapshot()).slice(-1700));
    }
  }
  const welcome = await waitForWelcome();
  const base = welcome.url().split('/src/')[0];
  const dash = base+'/src/dashboard/dashboard.html';
  const shot = async (p,name) => {
    await p.setViewportSize({width:1280,height:800});
    await p.mouse.move(1,1);
    await p.evaluate(()=>document.fonts.ready);
    await delay(950);
    if (edge) await p.screenshot({path:'captures/'+name+'.png',animations:'disabled'});
  };
  context.on('weberror', e => errors.push(e.error().message));
  await button(welcome,'Enable tracking').waitFor();
  console.log('Browser:',await welcome.evaluate(()=>navigator.userAgent));
  console.log('Extension:', await welcome.evaluate(()=>chrome.runtime.getManifest().version));
  const view = welcome;
  const toggle = view.getByRole('switch',{name:'Toggle website tracking'});
  await button(view,'Keep tracking off').click();
  await view.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const web = await context.newPage();
  await web.goto('http://127.0.0.1:'+server.address().port+'/example');
  await web.bringToFront();
  await delay(1600);
  await view.bringToFront();
  const saved = () => view.evaluate(()=>chrome.storage.local.get(null));
  const paused = await saved();
  assert.equal(paused.activeSession,null);
  assert.equal(Object.keys(paused).filter(k=>k.startsWith('day:')).length,0);
  console.log('PASS first-run decline stores no visits');
  await view.goto(base+'/src/welcome/welcome.html');
  await button(view,'Enable tracking').click();
  await view.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  await web.bringToFront();
  await delay(3000);
  await view.bringToFront();
  await view.reload();
  await view.getByText('127.0.0.1',{exact:true}).first().waitFor();
  await web.close();
  console.log('PASS explicit opt-in and local tab timing');
  const nav = async (label,title=label) => {
    await button(view,label).click();
    await view.getByRole('heading',{name:title,exact:true}).first().waitFor();
  };
  // Exercise real local tabs in the disposable profile without granting file access.
  await nav('Settings');
  const fileSwitch = view.getByRole('switch', {name:'Track local files', exact:true});
  assert.equal(await fileSwitch.getAttribute('aria-checked'), 'false');
  const dir = await mkdtemp(join(tmpdir(), 'privateFolder-'));
  const fixture = await context.newPage();
  const flush = async () => {
    const result = await view.evaluate(() => chrome.runtime.sendMessage({type:'FLUSH_NOW'}));
    assert.ok(result.ok, result.error);
  };
  const checkPrivacy = async () => {
    const data = await view.evaluate(async () => {
      const { exportAllData } = await import('/src/shared/storage.js');
      return Promise.all([chrome.storage.local.get(null), chrome.storage.session.get(null), exportAllData()]);
    });
    assert.doesNotMatch(JSON.stringify(data), /privateFolder|privateName|privateTitle|privateQuery|file:\/\//i);
    return data[0];
  };
  try {
    const path = join(dir,'privateName one.html');
    await writeFile(path,'<title>privateTitle</title><p>Disposable fixture</p>');
    await fixture.goto(pathToFileURL(path).href+'?privateQuery');
    await fixture.bringToFront();
    await flush();
    await delay(600);
    await flush();
    const off = await checkPrivacy();
    assert.equal(off.activeSession,null);
    assert.ok(!JSON.stringify(off).includes('local:html'));
    await view.bringToFront();
    await fileSwitch.click();
    await view.waitForFunction(async () => (await chrome.storage.local.get('settings')).settings.trackLocalFiles);
    await fixture.bringToFront();
    await flush();
    assert.equal((await checkPrivacy()).activeSession?.domain,'local:html');
    await delay(1300);
    await flush();
    const pdf = join(dir, 'privateName two.pdf');
    await fixture.pdf({path:pdf});
    await fixture.goto(pathToFileURL(pdf).href+'#page=1',{waitUntil:'commit'});
    await fixture.bringToFront();
    await delay(1600);
    await flush();
    assert.equal((await checkPrivacy()).activeSession?.domain,'local:pdf');
    await delay(1200);
    await flush();
    await view.bringToFront();
    await fileSwitch.click();
    await view.waitForFunction(async () => !(await chrome.storage.local.get('settings')).settings.trackLocalFiles);
    await fixture.bringToFront();
    await flush();
    assert.equal((await checkPrivacy()).activeSession,null);
    await view.bringToFront();
    await nav('Dashboard');
    const filter = view.getByLabel('Filter by category');
    await filter.selectOption({label:'Local Files'});
    await view.locator('.site-row').filter({hasText:'Local HTML'}).waitFor();
    const pdfRow = view.locator('.site-row').filter({hasText:'Local PDFs'});
    await pdfRow.waitFor();
    assert.equal(await view.locator('.site-row img').count(),0);
    await pdfRow.click();
    const detail = view.getByRole('dialog');
    await button(detail,'Delete history').waitFor();
    assert.equal(await button(detail,'Set 30m Limit').count(),0);
    await button(detail,'Done').click();
    await filter.selectOption('all');
    await view.getByRole('region',{name:'Local file statistics'}).waitFor();
    const webTime = state => Object.entries(state).filter(([key])=>key.startsWith('day:'))
      .reduce((sum,[,day])=>sum+(day?.sites?.['127.0.0.1']?.ms || 0),0);
    const webBefore = webTime(await saved());
    assert.ok(webBefore > 0);
    await nav('Settings');
    await view.getByLabel('Local PDFs',{exact:true}).uncheck();
    await view.waitForFunction(async()=> (await chrome.storage.local.get('settings')).settings.excludedFileTypes.includes('local:pdf'));
    await view.getByRole('switch',{name:'Include local files in daily goal'}).click();
    await view.waitForFunction(async()=> !(await chrome.storage.local.get('settings')).settings.includeFilesInGoal);
    await fileSwitch.click();
    await view.waitForFunction(async()=> (await chrome.storage.local.get('settings')).settings.trackLocalFiles);
    await fixture.bringToFront();
    await flush();
    assert.equal((await checkPrivacy()).activeSession,null);
    await view.bringToFront();
    await fileSwitch.click();
    await view.waitForFunction(async()=> !(await chrome.storage.local.get('settings')).settings.trackLocalFiles);
    await button(view,'Delete all local file history').click();
    await button(view.getByRole('dialog'),'Delete file history').click();
    await view.waitForFunction(async()=>Object.entries(await chrome.storage.local.get(null))
      .every(([key,day])=>!key.startsWith('day:') || !Object.keys(day?.sites || {}).some(host=>host.startsWith('local:'))));
    console.log('PASS file records removed from local storage');
    await button(view,'Delete all local file history').waitFor({state:'detached'});
    const cleared = await checkPrivacy();
    assert.equal(webTime(cleared),webBefore);
    for (const [key, day] of Object.entries(cleared)) {
      if (key.startsWith('day:') && day) assert.doesNotMatch(JSON.stringify(day), /local:/);
    }
    console.log('PASS file type filter, goal preference and file-only deletion');
    const reminder = view.getByRole('switch',{name:'Backup reminder',exact:true});
    assert.equal(await reminder.getAttribute('aria-checked'),'false');
    await reminder.click();
    await view.waitForFunction(async()=> Boolean((await chrome.storage.local.get('backupReminder')).backupReminder.nextOn));
    // Simulate a due date without sending a real OS notification in CI.
    await view.evaluate(async()=>{
      const {getDayKey}=await import('/src/shared/utils.js');
      await chrome.storage.local.set({backupReminder:{nextOn:getDayKey(),notifiedOn:getDayKey(),requestedOn:''}});
    });
    await nav('Dashboard');
    await button(view,'Remind me in 7 days').click();
    await view.locator('.backup-banner').waitFor({state:'detached'});
    assert.equal(await view.evaluate(async()=>{
      const {getDayKey,addDays}=await import('/src/shared/utils.js');
      return (await chrome.storage.local.get('backupReminder')).backupReminder.nextOn === addDays(getDayKey(),7);
    }),true);
    console.log('PASS opt-in backup reminder and dashboard snooze');
    await nav('Settings');
    const [json] = await Promise.all([
      view.waitForEvent('download'), button(view,'Export JSON Backup').click()
    ]);
    assert.equal(await json.failure(),null);
    const raw = await readFile(await json.path(),'utf8');
    assert.doesNotMatch(raw,/privateFolder|privateName|privateTitle|privateQuery|file:\/\//i);
    const snapshot = JSON.parse(raw);
    assert.equal(snapshot.app,'SitePulse');
    assert.equal(Object.hasOwn(snapshot,'backupReminder'),false);
    assert.equal(Object.hasOwn(snapshot.settings,'excludedFileTypes'),false);
    await view.waitForFunction(async()=>{
      const {getDayKey,addDays}=await import('/src/shared/utils.js');
      const {backupReminder} = await chrome.storage.local.get('backupReminder');
      return backupReminder.requestedOn===getDayKey() && backupReminder.nextOn===addDays(getDayKey(),30);
    });
    console.log('PASS manual JSON export and 30-day reminder reset');
    console.log('PASS local HTML and PDF opt-in, storage privacy, dashboard and opt-out');
  } finally {
    await fixture.close();
    await rm(dir,{recursive:true,force:true});
  }
  await nav('Usage Limits');
  await button(view,'Add Limit').click();
  const dialog=view.getByRole('dialog');
  await dialog.getByLabel('Website domain').fill('example.test');
  await dialog.getByLabel('Minutes').fill('70');
  await button(dialog,'Add Limit').click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByLabel('Minutes').fill('15');
  await button(dialog,'Add Limit').click();
  await dialog.waitFor({state:'hidden'});
  // Keep two real editors open against one saved rule. The second save
  // must preserve the first and report the conflict inside its own dialog.
  const other = await context.newPage();
  try {
    await other.goto(dash + '#limits');
    const editor = other.getByRole('dialog');
    await other.getByRole('button',{name:/^Edit limit for /}).click();
    await editor.getByLabel('Minutes').fill('25');
    await view.bringToFront();
    await view.getByRole('button',{name:/^Edit limit for /}).click();
    await dialog.getByLabel('Minutes').fill('20');
    await button(dialog,'Save Changes').click();
    await dialog.waitFor({state:'hidden'});
    await other.bringToFront();
    await button(editor,'Save Changes').click();
    await editor.getByRole('alert').filter({hasText:/changed/i}).waitFor();
    assert.equal(await editor.getByLabel('Minutes').inputValue(), '25');
    assert.equal((await saved()).limits[0].limitMs, 20 * 60000);
    console.log('PASS two open editors, stale save rejected with an accessible error');
  } finally {
    await other.close();
    await view.bringToFront();
  }
  await button(view,'Limit history').click();
  await dialog.getByText('example.test',{exact:true}).waitFor();
  await view.keyboard.press('Escape');
  await nav('Fix Problems');
  console.log('PASS limit validation, history, diagnostics');
  const prompt = page => page.getByRole('dialog',{name:'Pause tracking?',exact:true});
  assert.equal(await view.locator('#pauseControl select').count(),0);
  await toggle.click();
  await prompt(view).waitFor();
  assert.equal((await saved()).settings.trackingEnabled,true);
  await view.keyboard.press('Escape');
  await prompt(view).waitFor({state:'detached'});
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.ok(await toggle.evaluate(el=>el===document.activeElement));
  await nav('Settings');
  const setting = view.getByRole('switch',{name:'Website tracking',exact:true});
  await setting.click();
  await button(prompt(view),'Cancel').click();
  assert.equal(await setting.getAttribute('aria-checked'),'true');
  await setting.click();
  await button(prompt(view),'5 minutes').click();
  await view.locator('#sidebarTrackingToggle[aria-checked=false]').waitFor();
  assert.equal((await saved()).paused.until - (await saved()).paused.startedAt,300000);
  await toggle.click();
  await view.locator('#sidebarTrackingToggle[aria-checked=true]').waitFor();
  assert.equal((await saved()).paused,null);
  console.log('PASS dashboard Escape, settings Cancel, timed pause and one-click resume');

  const popup=await context.newPage();
  await popup.setViewportSize({width:388,height:548});
  await popup.goto(base+'/src/popup/popup.html');
  await popup.locator('#trackingToggle[aria-checked=true]').waitFor();
  const popupToggle=popup.getByRole('switch',{name:'Toggle website tracking'});
  assert.equal(await popup.locator('#pauseControl select').count(),0);
  await popupToggle.click();
  const picker=prompt(popup);
  await picker.waitFor();
  assert.equal(await picker.getByRole('button').count(),7);
  assert.ok(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight));
  await popup.mouse.click(3,3);
  await picker.waitFor({state:'detached'});
  assert.equal((await saved()).settings.trackingEnabled,true);
  // Another dashboard may be open while an old prompt is still visible.
  await view.bringToFront();
  await toggle.click();
  await prompt(view).waitFor();
  await popup.bringToFront();
  await popupToggle.click();
  await button(picker,'15 minutes').click();
  await prompt(view).waitFor({state:'detached'});
  const timed = (await saved()).paused;
  assert.equal(timed.until-timed.startedAt,900000);
  console.log('PASS compact prompt, outside click and stale dialog dismissal');
  await button(popup,'Resume now').waitFor();
  await view.bringToFront();
  await view.reload();
  await button(view,'Resume now').click();
  await popup.bringToFront();
  await popup.locator('#trackingToggle[aria-checked=true]').waitFor();
  console.log('PASS temporary pause in popup and resume from reloaded dashboard');
  await popup.getByRole('tab',{name:'Usage Limits'}).click();
  await popup.getByText('example.test',{exact:true}).waitFor();
  await popupToggle.click();
  await button(picker,'Until I turn it back on').click();
  await popup.locator('#trackingToggle[aria-checked=false]').waitFor();
  assert.equal((await saved()).paused,null);
  await popup.close();
  await view.bringToFront();
  assert.equal((await saved()).settings.trackingEnabled,false);
  console.log('PASS popup pause and persistence');
  // Browser-level tests use only a local web server and a disposable profile.
  await nav('Focus Mode');
  const minutes = view.getByRole('spinbutton',{name:'Custom minutes'});
  await button(view,'45 min').click();
  assert.equal(await minutes.inputValue(),'45');
  await minutes.fill('241');
  await button(view,'Start focus').click();
  assert.equal((await saved()).focus?.active ?? null,null);
  await button(view,'Add a focus-only rule').click();
  const ruleEditor = view.getByRole('dialog',{name:'New blocking rule'});
  await ruleEditor.waitFor();
  assert.equal(await ruleEditor.getByRole('combobox',{name:'When'}).inputValue(),'focus');
  const jsonInput = ruleEditor.locator('input[type=file]');
  const importList = items => jsonInput.setInputFiles({
    name:'domains.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(items))
  });
  await importList(['site.test/path']);
  await ruleEditor.getByText(/Invalid domain at entry/).waitFor();
  await importList(['127.0.0.1','127.0.0.1']);
  await ruleEditor.getByText(/1 new · 1 total/).waitFor();
  assert.equal((await saved()).blocking?.rules.length ?? 0,0);
  await ruleEditor.getByRole('checkbox',{name:/Strict mode/}).check();
  await button(ruleEditor,'Save rule').click();
  await ruleEditor.waitFor({state:'detached'});
  await view.getByRole('switch',{name:'Block 127.0.0.1'}).waitFor();
  await shot(view,'07-blocking');
  await nav('Focus Mode');
  assert.ok(await view.getByRole('checkbox',{name:'Apply focus-only rules'}).isChecked());
  await minutes.fill('32');
  await button(view,'Start focus').click();
  await button(view,'End session').waitFor();
  const running = (await saved()).focus.active;
  assert.equal(running.until-running.start,32*60000);
  assert.equal(running.block,true);
  await view.reload();
  await button(view,'End session').waitFor();
  assert.equal((await saved()).focus.active.id,running.id);
  await shot(view,'08-focus');
  const compact = await context.newPage();
  await compact.setViewportSize({width:388,height:548});
  await compact.goto(base+'/src/popup/popup.html');
  await button(compact,'Manage').waitFor();
  assert.match(await compact.locator('#focusClock').textContent(),/^31:\d\d$/);
  const blockedTab = await context.newPage();
  const localSite = 'http://127.0.0.1:'+server.address().port+'/';
  await blockedTab.bringToFront();
  await blockedTab.goto(localSite+'private-page?mock-secret=1',{waitUntil:'commit'});
  await blockedTab.waitForURL(base+'/src/blocked/blocked.html#*');
  await blockedTab.getByRole('heading',{name:'Focus Mode is active'}).waitFor();
  await blockedTab.getByText(/Strict mode is active/).waitFor();
  assert.ok(await blockedTab.locator('#snoozeBtn').isHidden());
  const temporary = await blockedTab.evaluate(()=>chrome.storage.session.get(null));
  assert.doesNotMatch(JSON.stringify([await saved(),temporary]),/private-page|mock-secret/);
  assert.equal((await saved()).activeSession,null);
  await shot(blockedTab,'09-blocked');
  const endSession = async () => {
    await view.bringToFront();
    await button(view,'End session').click();
    await button(view.getByRole('dialog'),'End session').click();
    await button(view,'Start focus').waitFor();
    assert.equal((await saved()).focus.active,null);
  };
  await endSession();
  await blockedTab.bringToFront();
  await button(blockedTab,'Open site homepage').click();
  await blockedTab.waitForURL(localSite);
  await blockedTab.close();
  console.log('PASS focus presets, validation, JSON preview, strict blocking while paused, private return and timer recovery');
  await compact.bringToFront();
  await button(compact,'Start 25 min').click();
  await button(compact,'Manage').waitFor();
  const quick = (await saved()).focus.active;
  assert.equal(quick.until-quick.start,25*60000);
  await compact.close();
  await endSession();
  assert.equal((await saved()).focus.today,null);

  // Complete a real timer, including the end of the rule. No clock mocking
  // or synthetic writes to the service worker's storage in this scenario.
  await minutes.fill('1');
  await button(view,'Start focus').click();
  await button(view,'End session').waitFor();
  const last = (await saved()).focus.active;
  assert.equal(last.until-last.start,60000);
  const expiryTab = await context.newPage();
  await expiryTab.bringToFront();
  await expiryTab.goto(localSite+'focus-finish',{waitUntil:'commit'});
  await expiryTab.waitForURL(base+'/src/blocked/blocked.html#*');
  await expiryTab.getByRole('heading',{name:'Focus Mode is active'}).waitFor();
  const returnHome = button(expiryTab,'Open site homepage');
  await returnHome.waitFor({timeout:85000});
  assert.ok(Date.now() >= last.until);
  await returnHome.click();
  await expiryTab.waitForURL(localSite);
  await flush();
  assert.equal(expiryTab.url(),localSite);
  await expiryTab.close();
  await view.bringToFront();
  await button(view,'Start focus').waitFor();
  await view.reload();
  await button(view,'Start focus').waitFor();
  assert.deepEqual(await view.locator('.focus-stats strong').allTextContents(),['1','1']);
  const finished = await saved();
  assert.equal(finished.focus.active,null);
  assert.equal(finished.focus.today.count,1);
  assert.equal(finished.focus.today.minutes,1);
  assert.equal(finished.settings.trackingEnabled,false);
  assert.equal(finished.activeSession,null);
  console.log('PASS real one-minute Focus Mode session, unblock on expiry, single completion and paused tracking');
  await nav('Website Blocking');
  await button(view,'Edit rule for 127.0.0.1').click();
  const editRule = view.getByRole('dialog',{name:'Edit blocking rule'});
  await editRule.getByRole('combobox',{name:'When'}).selectOption('schedule');
  await editRule.getByLabel('Start time').fill('22:00');
  await editRule.getByLabel('End time').fill('02:00');
  await button(editRule,'Save rule').click();
  await view.getByText(/22:00–02:00 the next day/).waitFor();
  assert.deepEqual((await saved()).blocking.rules[0].days,[1,2,3,4,5]);
  // Round-trip the domain list and check a website exception independently
  // of tracking consent. All destinations remain inside this test server.
  const [domainFile] = await Promise.all([
    view.waitForEvent('download'), button(view,'Export domains for 127.0.0.1').click()
  ]);
  assert.deepEqual(JSON.parse(await readFile(await domainFile.path(),'utf8')),['127.0.0.1']);
  const changeExceptions = async value => {
    await button(view,'Edit allowlist').click();
    const edit = view.getByRole('dialog',{name:'Edit allowlist'});
    await edit.getByRole('textbox',{name:'Allowed domains'}).fill(value);
    await button(edit,'Save allowlist').click();
    await edit.waitFor({state:'detached'});
    await view.getByText('Allowlist · '+Number(Boolean(value)),{exact:true}).waitFor();
  };
  await changeExceptions('127.0.0.1');
  await button(view,'Edit rule for 127.0.0.1').click();
  await editRule.getByRole('combobox',{name:'When'}).selectOption('always');
  await editRule.getByRole('checkbox',{name:/Strict mode/}).uncheck();
  await button(editRule,'Save rule').click();
  await editRule.waitFor({state:'detached'});
  await view.locator('.blocking-row').getByText('Always',{exact:true}).waitFor();
  const allowedTab = await context.newPage();
  await allowedTab.bringToFront();
  await allowedTab.goto(localSite+'allowed');
  const flushTab = () => view.evaluate(()=>chrome.runtime.sendMessage({type:'FLUSH_NOW'}));
  assert.ok((await flushTab()).ok);
  assert.equal(allowedTab.url(),localSite+'allowed');
  await view.bringToFront();
  await changeExceptions('');
  await allowedTab.bringToFront();
  await allowedTab.waitForURL(base+'/src/blocked/blocked.html#*');
  await button(allowedTab,'Allow 5 minutes').click();
  await allowedTab.waitForURL(localSite);
  assert.ok((await flushTab()).ok);
  assert.equal(allowedTab.url(),localSite);
  assert.equal((await saved()).activeSession,null);
  await allowedTab.close();
  await view.bringToFront();
  console.log('PASS domain export, allowlist priority, always-on blocking and five-minute website break');
  await button(view,'Delete rule for 127.0.0.1').click();
  await button(view.getByRole('dialog'),'Delete').click();
  await button(view,'Add websites').waitFor();
  assert.equal((await saved()).blocking.rules.length,0);
  console.log('PASS popup quick start, cross-tab timer sync, overnight schedule editing and rule deletion');
  // Collect both UI results even if one of the independent workflows fails.
  let quickError;
  try {
    await checkQuickActions({view,context,base,localSite,saved,edge});
  } catch (error) {
    quickError = error;
    console.log('Quick Actions failed',error);
    await view.bringToFront();
  }
  // All captures use a synthetic dataset. No browsing profile is reused.
  // Drain tab-close activity before replacing the extension's day records.
  await view.bringToFront();
  assert.ok((await flushTab()).ok);
  await view.evaluate(sampleHistory);
  await view.goto(dash+'#overview');
  await view.reload();
  await view.getByLabel('Date range preset').selectOption('7d');
  await view.locator('.site-row').first().waitFor();
  await view.locator('.insights .insight').first().waitFor();
  assert.ok(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('PASS Smart Insights with synthetic history');
  await shot(view,'01-dashboard');
  // Fresh test profiles have no icon for the synthetic history. Confirm the
  // browser placeholder leaves a letter, and an actual image still wins.
  const firstAvatar = view.locator('.site-row .site-avatar').first();
  await firstAvatar.locator('img').waitFor({state:'detached'});
  assert.equal(await firstAvatar.locator('.site-avatar-letter').innerText(), 'G');
  await view.evaluate(async () => {
    const {createSiteAvatar} = await import('/src/shared/icons.js');
    const sample = createSiteAvatar('fixture.invalid');
    const img = sample.querySelector('img');
    img.loading = 'eager';
    img.src = chrome.runtime.getURL('icons/icon48.png');
    sample.id = 'example-avatar';
    document.body.append(sample);
  });
  await view.locator('#example-avatar.has-img').waitFor();
  await view.locator('#example-avatar').evaluate(el=>el.remove());
  console.log('PASS browser placeholder fallback and distinct icon');

  await view.locator('.site-row').first().click();
  await dialog.waitFor();
  await shot(view,'02-site-details');
  await view.keyboard.press('Escape');
  await checkLayout({view,context,dash,shot,saved});
  if (quickError) throw quickError;
  await nav('Usage Limits');
  await shot(view,'03-limits');
  await nav('Categories');
  await shot(view,'04-categories');
  await nav('Recap','Your Recap');
  await button(view,'Week').click();
  await shot(view,'05-recap');
  const [png]=await Promise.all([view.waitForEvent('download'),button(view,'Save PNG without names').click()]);
  assert.equal(await png.failure(),null);
  await nav('Settings');
  await view.getByLabel('History retention',{exact:true}).selectOption('30');
  await button(view,'Review change').click();
  await button(dialog,'Cancel').click();
  await view.locator('.snackbar').first().waitFor({state:'detached'});
  await view.reload();
  await view.getByLabel('History retention',{exact:true}).waitFor();
  await button(view,'Factory Reset').evaluate(node=>node.scrollIntoView({block:'end',behavior:'instant'}));
  await view.getByText('Data & Privacy',{exact:true}).waitFor();
  await shot(view,'06-privacy');
  assert.ok(await button(view,'Factory Reset').evaluate(node=>node.getBoundingClientRect().bottom <= innerHeight+1));
  await button(view,'Factory Reset').click();
  await button(dialog,'Reset Everything').click();
  await view.locator('#sidebarTrackingToggle[aria-checked=false]').waitFor();
  assert.equal((await saved()).settings.trackingEnabled,false);
  assert.deepEqual(errors,[]);
  console.log('PASS privacy, masked PNG, reset and zero uncaught errors');
  if (edge) console.log('PASS Edge dashboard and blocking screenshots');
} catch (err) {
  for(const p of context.pages()) {
    if (p.url().startsWith('edge://extensions') || p.url().startsWith('chrome-extension://')) {
      if (p.url().includes('/src/blocked/')) {
        // Diagnostic flags only. Do not write session tokens or destinations to CI.
        console.log('Redirect state', await p.evaluate(async()=>{
          const tab = await chrome.tabs.getCurrent();
          const key = 'block:' + tab.id;
          const rec = (await chrome.storage.session.get(key))[key];
          const token = location.hash.slice(1);
          const reply = await chrome.runtime.sendMessage({type:'GET_BLOCK',token});
          return {receipt:Boolean(rec),matches:rec?.token===token,active:tab.url===location.href,
            reply:reply.ok,reason:reply.reason,expired:reply.expired};
        }).catch(()=>null));
      }
      console.log('Errors:',errors,(await p.locator('[role=alert],.snackbar').allTextContents().catch(()=>[])).slice(-4));
      console.log('Visible controls:',(await p.locator('body').innerText({timeout:2000}).catch(()=>'' )).slice(0,460));
    }
  }
  throw err;
} finally {
  server.close();
  await context.close();
}
