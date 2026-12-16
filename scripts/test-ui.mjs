import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { examEvents } from '../web/model.js';
const port = process.env.PORT || '4174';
const baseUrl = process.env.WF_UI_BASE_URL || `http://127.0.0.1:${port}`;
const server = process.env.WF_UI_BASE_URL ? null : spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: port }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
let browser;
let programInfoVerified = true;
try {
  if (server) await once(server.stdout, 'data');
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(baseUrl);
  await page.waitForFunction(() => document.querySelector('#loading').style.display === 'none');
  // 채용 화면의 기관 유형: 유형별 건수 합이 전체와 같고, 고르면 그 유형만 남는다
  const typeCounts = await page.locator('#institution-type option').evaluateAll(options => options.map(o => [o.value, Number(o.textContent.match(/\((\d+)\)/)[1])]));
  assert.equal(typeCounts.length, 6);
  assert.equal(typeCounts.slice(1).reduce((n, [, count]) => n + count, 0), typeCounts[0][1]);
  await page.selectOption('#institution-type', 'museum');
  assert.equal(await page.locator('.posting').count(), typeCounts[1][1]);
  assert.ok((await page.locator('.kind-badge').allTextContents()).every(text => text === '박물관'));
  await page.selectOption('#institution-type', 'all');
  await page.click('#flip-btn');
  assert.equal(await page.locator('#job-controls').isVisible(), false);
  await page.waitForSelector('.posting');
  assert.equal(await page.locator('#experience-type').inputValue(), 'nonvolunteer');
  assert.equal(await page.locator('.kind-badge').filter({ hasText: '자원봉사' }).count(), 0);
  assert.ok(await page.locator('.kind-badge').filter({ hasText: '인턴' }).count() > 0);
  const equalActions = async () => {
    const card = page.locator('.posting').first();
    const sizes = await card.locator('.icon-actions button').evaluateAll(buttons => buttons.map(b => ({ cssWidth: getComputedStyle(b).width, cssHeight: getComputedStyle(b).height, label: b.getAttribute('aria-label') })));
    // 원문·즐겨찾기·숨기기는 32×32 아이콘 한 줄, 그 아래 112×32 보고서 버튼
    assert.equal(sizes.length, 3); sizes.forEach(s => { assert.equal(s.cssWidth, '32px'); assert.equal(s.cssHeight, '32px'); assert.ok(s.label); });
    const report = card.locator('.report-btn');
    assert.equal(await report.evaluate(b => getComputedStyle(b).width), '112px');
    // 보고서는 접혀 있다가 버튼으로 열리고 닫힌다
    assert.equal(await card.locator('.posting-report').isVisible(), false);
    await report.click();
    assert.equal(await card.locator('.posting-report').isVisible(), true);
    assert.equal(await report.getAttribute('aria-expanded'), 'true');
    await report.click();
    assert.equal(await card.locator('.posting-report').isVisible(), false);
  };
  await equalActions();
  const p = JSON.parse(await readFile('web/experience-results.json', 'utf8')).find(r => r.site.id === 'work24-youth').postings.find(p => p.userVisible);
  const title = await page.locator('.posting-title').first().textContent();
  await page.locator('.fav-btn').first().click();
  assert.equal(await page.locator('.fav-btn').first().getAttribute('aria-pressed'), 'true');
  await equalActions();
  await page.click('#favorites-btn');
  assert.equal(await page.locator('.posting').count(), 1);
  assert.ok((await page.locator('.posting-title').textContent()).includes(title.trim()));
  await page.click('#scheduler-btn');
  assert.ok(await page.locator('.cal-event').count() > 0);
  assert.equal(await page.locator('#show-posted').isChecked(), false);
  // 공채 일정표는 즐겨찾기와 별개로 표와 달력에 나오고, 체크를 끄면 달력에서 사라진다
  assert.equal(await page.locator('#exam-plan li').count(), 7);
  const [examYear, examMonth] = examEvents()[0].date.split('-').map(Number);
  for (let i = 0; i < 36; i++) {
    const [year, month] = (await page.locator('#cal-title').textContent()).match(/\d+/g).map(Number);
    if (year === examYear && month === examMonth) break;
    await page.click(year * 12 + month < examYear * 12 + examMonth ? '#cal-next' : '#cal-prev');
  }
  assert.ok(await page.locator('.cal-event.exam').count() > 0);
  await page.uncheck('#show-exams');
  assert.equal(await page.locator('.cal-event.exam').count(), 0);
  await page.check('#show-exams');
  await mkdir('.test-artifacts', { recursive: true });
  await page.screenshot({ path: '.test-artifacts/scheduler.png', fullPage: true });
  // A missing source must not erase the user's saved copy.
  await page.route('**/experience-results.json', route => route.fulfill({ json: [] }));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#loading').style.display === 'none');
  await page.click('#favorites-btn');
  assert.equal(await page.locator('.posting').count(), 1);
  assert.ok((await page.locator('.posting').textContent()).includes('저장 당시 사본 보존'));
  await page.unroute('**/experience-results.json');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#loading').style.display === 'none');
  await page.click('#flip-btn');
  await page.screenshot({ path: '.test-artifacts/experience.png', fullPage: false, animations: 'disabled' });
  await page.selectOption('#record-kind', 'program_info');
  if (await page.locator('.posting').count()) {
    assert.ok((await page.locator('.posting-list').textContent()).includes('미래내일'));
  } else {
    // Only an explicitly confirmed upstream failure permits this unavailable-data check.
    assert.ok(process.env.WF_UI_BASE_URL, '로컬 사업 안내 회귀 데이터가 없습니다.');
    const sourceData = await (await fetch(new URL('experience-results.json', baseUrl))).json();
    const failed = sourceData.find(r => r.site.id === 'gjf-youth' && r.error);
    assert.ok(failed, '사업 안내 0건인데 확인된 소스 오류가 없습니다.');
    assert.ok((await page.locator('#source-status p').filter({ hasText: failed.site.name }).textContent()).includes('실패'));
    programInfoVerified = false;
    console.log('주의: 공개 사업 안내는 경기일자리재단 연결 실패로 원자료 미확인. 사업 안내 실데이터 검증은 제외하며 오류 표시만 확인했습니다.');
  }
  await page.screenshot({ path: '.test-artifacts/program-info.png', fullPage: false, animations: 'disabled' });
  if (!programInfoVerified) await page.selectOption('#record-kind', 'recruitment');
  await page.setViewportSize({ width: 390, height: 844 });
  await equalActions();
  await page.screenshot({ path: '.test-artifacts/mobile.png', fullPage: false, animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  // Synthetic fixtures exist only in an isolated test browser, never in collected JSON.
  await page.evaluate(() => {
    const now = new Date();
    const future = new Date(now.getFullYear(), now.getMonth() + 1, 15);
    const date = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-15`;
    const records = {};
    for (let i = 0; i < 5; i++) records[`fixture-${i}`] = { posting: { stableId: `fixture-${i}`, siteId: 'fixture', title: `달력 회귀 ${i}`, deadlineDate: i === 4 ? null : date, regDate: '2026-01-01', url: 'https://example.org' }, savedAt: new Date().toISOString() };
    localStorage.setItem('wf_favorites_v2', JSON.stringify({ version: 2, records, unresolved: [] }));
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#loading').style.display === 'none');
  await page.click('#scheduler-btn');
  const nextMonth = new Date(); nextMonth.setMonth(nextMonth.getMonth() + 1, 15);
  assert.equal(await page.locator('#cal-title').textContent(), `${nextMonth.getFullYear()}년 ${nextMonth.getMonth() + 1}월`);
  await page.locator('.cal-cell summary').click();
  assert.equal(await page.locator('.cal-cell details .cal-event:visible').count(), 1);
  assert.ok((await page.locator('#undated-favorites').textContent()).includes('달력 회귀 4'));
  // Four distinct fixture postings: after hiding three, the fourth is excluded locally.
  const fixture = Array.from({ length: 4 }, (_, i) => ({ title: `특수장비검사관 ${i + 1}차 모집`, organization: `기관${i + 1}`, stableId: `learn-${i}`, regDate: `2026-09-0${i + 1}`, deadlineDate: '2099-12-31', url: `https://example.org/view/${i}`, userVisible: true }));
  await page.route('**/results.json', route => route.fulfill({ json: [{ site: { id: 'fixture', name: '검증 기관', url: 'https://example.org' }, crawledAt: new Date().toISOString(), postings: fixture }] }));
  await page.reload(); await page.waitForFunction(() => document.querySelector('#loading').style.display === 'none');
  assert.equal(await page.locator('.posting').count(), 4);
  for (let i = 0; i < 3; i++) await page.locator('.posting-hide-btn').first().click();
  assert.equal(await page.locator('.posting').count(), 0);
  await page.locator('#exclusion-controls summary').click();
  assert.ok((await page.locator('#learned-rules').textContent()).includes('서로 다른 3건'));
  const downloadEvent = page.waitForEvent('download'); await page.click('#exclusion-export');
  const download = await downloadEvent;
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(exported.rules[0].keyword, '특수장비검사관');
  assert.equal(exported.rules[0].count, 3);
  await page.reload(); await page.waitForFunction(() => document.querySelector('#loading').style.display === 'none');
  assert.equal(await page.locator('.posting').count(), 0);
  await page.locator('#exclusion-controls summary').click();
  await page.locator('.learned-rule button').click();
  assert.equal(await page.locator('.posting').count(), 1);
  await page.click('#show-hidden-btn'); assert.equal(await page.locator('.posting').count(), 4);
  await equalActions();
  await page.locator('.posting-hide-btn').first().click();
  assert.equal(await page.locator('.learned-rule').count(), 0);
  await page.screenshot({ path: '.test-artifacts/hidden-learning-mobile.png', fullPage: true, animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  console.log(`UI 검증 통과 (${baseUrl}): 비봉사 공고·즐겨찾기 보존·달력·모바일·아이콘 버튼·보고서 펼침·3건 숨김 학습/내보내기/해제. 사업 안내 실데이터: ${programInfoVerified ? '통과' : '소스 실패로 미검증 (오류 표시 확인)'}. 로컬 데이터 표본: ${p.title}`);
} finally { await browser?.close(); server?.kill(); }
