import { TYPE_LABELS, EVENT_LABELS, identity, legacyKey, todayKST, scheduleOf, emptyFavorites, syncFavorites, isActive, flattenResults, safeUrl, relevantSources, INSTITUTION_LABELS, institutionType, EXAM_PLAN, examEvents } from './model.js?v=20261216-orgtype';
import { emptyHidden, validHidden, migrateHidden, toggleHiddenRecord, hasHiddenPosting, learnRules, exportRules, matchesRule, ruleId, validateRules } from './exclusions.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STORE = 'wf_favorites_v2';
const HIDDEN_STORE = 'wf_hidden_learning_v1';
let hiddenState = emptyHidden(), learnedRules = [], serverRules = [];
let sources = [], health = [], postings = [], newIds = new Set(), favorites = emptyFavorites();
let mode = 'job', previousMode = 'job', activeSite = '', type = 'nonvolunteer', orgType = 'all', recordKind = 'recruitment', filter = 'all', showHidden = false, includeUnverified = false;
let calDate = new Date(), includePosted = false;
let storageBroken = false;
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { storageBroken = true; return fallback; } }
function write(key, value) {
  if (storageBroken) { message('저장된 데이터를 보호하기 위해 덮어쓰기를 중단했습니다. 브라우저 저장 상태를 확인하세요.'); return false; }
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { message('브라우저 저장에 실패했습니다. 백업을 내보낸 뒤 저장 공간·권한을 확인하세요.'); return false; }
}
function message(text) { $('app-message').textContent = text; }
const legacyHidden = read('wf_hidden_postings', []);
let hidden = new Set(Array.isArray(legacyHidden) ? legacyHidden : []);
if (!Array.isArray(legacyHidden) || ![...hidden].every(k => typeof k === 'string')) { storageBroken = true; hidden.clear(); }
hiddenState = read(HIDDEN_STORE, emptyHidden());
if (!validHidden(hiddenState)) { storageBroken = true; hiddenState = emptyHidden(); }
favorites = read(STORE, emptyFavorites());
if (favorites?.version !== 2 || !favorites.records || !Array.isArray(favorites.unresolved)) { storageBroken = true; favorites = emptyFavorites(); }
function favoriteId(p) { return Object.keys(favorites.records).find(id => id === identity(p) || legacyKey(favorites.records[id].posting) === legacyKey(p)); }
function toggleFavorite(p) {
  const next = structuredClone(favorites), id = favoriteId(p);
  if (id) delete next.records[id];
  else next.records[identity(p)] = { posting: p, savedAt: new Date().toISOString(), lastSeenAt: new Date().toISOString() };
  if (write(STORE, next)) { favorites = next; render(); }
}
function toggleHidden(p) {
  saveHidden(toggleHiddenRecord(hiddenState, p));
}
function updateHidden() {
  hidden = new Set(Object.values(hiddenState.records).map(r => legacyKey(r.posting)));
  learnedRules = learnRules(hiddenState);
}
function saveHidden(next) { if (write(HIDDEN_STORE, next)) { hiddenState = next; updateHidden(); render(); } }
function isHidden(p) { return hasHiddenPosting(hiddenState, p); }
function learnedExcluded(p) {
  const rules = [...learnedRules, ...serverRules].filter(r => !hiddenState.disabledRules.includes(ruleId(r)));
  return matchesRule(p, rules);
}
async function json(path) { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); }
async function init() {
  const results = await Promise.allSettled([json('./results.json'), json('./experience-results.json'), json('./new-postings.json'), json('./source-health.json'), json('./learned-exclusions.json')]);
  const errors = [];
  results.slice(0, 2).forEach((r, i) => { if (r.status === 'fulfilled') sources.push(...r.value); else errors.push(`${i ? '직무경험' : '채용'} 데이터 불러오기 실패`); });
  postings = flattenResults(sources);
  if (results[2].status === 'fulfilled') newIds = new Set(results[2].value.map(identity));
  if (results[3].status === 'fulfilled') health = results[3].value;
  if (results[4].status === 'fulfilled') serverRules = validateRules(results[4].value).rules;
  else errors.push('서버 제외 규칙 불러오기 실패');
  const migratedHidden = migrateHidden(hiddenState, [...hidden], postings);
  if (write(HIDDEN_STORE, migratedHidden)) { hiddenState = migratedHidden; write('wf_hidden_postings', []); }
  updateHidden();
  const migrated = syncFavorites(favorites, postings, read('wf_fav_postings', []));
  if (write(STORE, migrated)) { favorites = migrated; write('wf_fav_postings', []); }
  if (storageBroken) message('저장 데이터 읽기에 실패했습니다. 기존 데이터는 덮어쓰지 않았습니다.');
  else if (errors.length) message(errors.join(' / '));
  render();
}
function baseRows() {
  if (mode === 'favorites') return Object.values(favorites.records).map(r => ({ ...r.posting, savedRecord: r }));
  return postings.filter(p => p.postingType === mode && p.userVisible !== false && isActive(p, todayKST(), includeUnverified));
}
function selectRows(skipType = false) {
  let rows = baseRows();
  if (mode === 'experience') {
    rows = rows.filter(p => (p.recordKind || 'recruitment') === recordKind);
    if (!skipType) rows = rows.filter(p => type === 'all' || (type === 'nonvolunteer' ? p.experienceType !== 'volunteer' : p.experienceType === type));
  }
  if (mode === 'job' && !skipType && orgType !== 'all') rows = rows.filter(p => institutionType(p) === orgType);
  const query = $('search').value.trim().toLowerCase();
  const period = Number($('period-select').value);
  const oldest = new Date(Date.parse(`${todayKST()}T00:00:00Z`) - period * 86400000).toISOString().slice(0, 10);
  return rows.filter(p => (!activeSite || p.siteId === activeSite) && (showHidden || (!isHidden(p) && (mode === 'favorites' || !learnedExcluded(p))))
    && (filter !== 'new' || newIds.has(identity(p)))
    && (!period || (p.postedAt || p.regDate || p.applicationStartAt || '') >= oldest)
    && (!query || `${p.title} ${p.organization} ${p.siteName} ${p.roleText || ''} ${p.region || ''}`.toLowerCase().includes(query)))
    .sort((a, b) => freshRank(a) - freshRank(b) || (a.relevanceTier === 'target' ? -1 : 0) - (b.relevanceTier === 'target' ? -1 : 0) || (b.fitScore || 0) - (a.fitScore || 0) || (a.applicationEndAt || a.deadlineDate || '9999').localeCompare(b.applicationEndAt || b.deadlineDate || '9999'));
}
// 신규(NEW)와 내용이 바뀐 공고를 목록 맨 위로 올린다. 그 안에서는 기존 정렬을 따른다.
function freshRank(p) { return newIds.has(identity(p)) ? 0 : p.changeType === 'updated' ? 1 : 2; }
// 근무지역은 원문 표기를 먼저, 기관 소재지(조사값)는 조사일·출처 링크와 함께 보여 준다. 미검증 값은 그렇게 표시한다.
const ICON = {
  open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  hide: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  restore: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
function locationHtml(p) {
  const l = p.workLocation;
  if (!l) return '';
  const url = l.sourceUrl ? safeUrl(l.sourceUrl) : '';
  const src = url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">기관 사이트</a>` : '';
  const when = l.checkedAt && l.institutionArea ? ` <small>(조사 ${esc(l.checkedAt)})</small>` : '';
  return `${esc(l.text)}${when}${src}`;
}
function openSource(p) {
  // Only the verified Work24 read-only detail endpoints may be opened through POST.
  const f = p.sourceForm;
  if (f && /^https:\/\/yw\.work24\.go\.kr\/d\/a\/select(?:ItrnPrjtEsg|EntrTrvl)PrgmDtal\.do$/.test(f.action) && /^PG\d+$/.test(f.fields?.untyPrgmCtn || '')) {
    const form = document.createElement('form'); form.action = f.action; form.method = 'POST'; form.target = '_blank'; form.rel = 'noopener noreferrer';
    const input = document.createElement('input'); input.type = 'hidden'; input.name = 'untyPrgmCtn'; input.value = f.fields.untyPrgmCtn; form.append(input); document.body.append(form); form.submit(); form.remove();
  } else { const url = safeUrl(p.url || p.siteUrl); if (url) window.open(url, '_blank', 'noopener,noreferrer'); }
}
function card(p) {
  const el = document.createElement('article'); el.className = 'posting';
  const fav = !!favoriteId(p), dates = scheduleOf(p), deadline = p.applicationEndAt || p.deadlineDate;
  const saved = p.savedRecord;
  const support = p.recordKind === 'program_info';
  const badge = p.postingType === 'experience' ? TYPE_LABELS[p.experienceType] || '직무경험' : INSTITUTION_LABELS[institutionType(p)];
  const review = p.eligibilityStatus === 'ineligible' ? '지원 불가 신호' : p.eligibilityStatus === 'likely_eligible' ? '초급 직무 신호 · 자격 확정 아님' : '지원요건 미확인';
  // 카드에는 제목과 기관·접수(활동) 기간만 보이고, 자격요건·요약·경고·판단 근거는 "보고서" 패널에 모은다
  const warnings = [
    p.detailWarning,
    p.verificationStatus === 'retained' && `이번 수집에서 재확인 못함 · 이전 확인값 보존 · 마지막 확인 ${p.lastConfirmedAt || '시각 미상'} · 현재 모집 여부는 원문 확인 필요`,
    p.lifecycleStatus === 'stale_unknown' && '오래된 공고 · 마감일 미확인 (모집 중으로 확정하지 않음)',
    p.retainedSchedule && '일부 일정은 이전 확인값 보존 · 이번 상세 수집에서 재확인 못함',
    saved?.missingFromLatest && '현재 수집에서 미확인 · 저장 당시 사본 보존 (종료 확정 아님)',
    saved?.retainedDates && '일부 일정은 이전 확인값 보존 · 원문 재확인 필요',
    saved && !isActive(p) && '종료 또는 오래된 공고 · 즐겨찾기 이력으로 보존',
    saved && p.userVisible === false && '현재 추천 대상에서 제외됨 · 사용자가 저장한 기록',
    learnedExcluded(p) && '숨김 학습 제외 문구에 일치 · 즐겨찾기 사본은 보존',
  ].filter(Boolean);
  const period = support ? '접수기간 확인 전' : deadline ? `접수 ${esc(p.applicationStartAt || '시작일 미확인')} ~ ${esc(deadline)}` : /채용\s*시/.test(p.status || '') ? `접수 ${p.applicationStartAt ? `${esc(p.applicationStartAt)} ~ ` : ''}채용 시까지` : '접수 마감일 미확인';
  const activity = p.programStartAt ? ` · 활동 ${esc(p.programStartAt)} ~ ${esc(p.programEndAt || '종료일 미확인')}` : '';
  const row = (label, value) => value ? `<dt>${label}</dt><dd>${value}</dd>` : '';
  const links = (p.informationLinks || []).filter(l => safeUrl(l.url)).map(l => `<a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join(' · ');
  el.innerHTML = `<div class="posting-body"><div class="posting-title"><span class="kind-badge">${esc(badge)}</span> ${esc(p.title)} ${newIds.has(identity(p)) ? '<span class="posting-new">신규</span>' : p.changeType === 'updated' ? '<span class="posting-new posting-updated">변경</span>' : ''}</div>
    <div class="schedule-summary"><span class="posting-org-inline">${esc(p.organization || p.siteName)}</span> · ${period}${activity}${warnings.length ? ` <span class="warning-mark" title="보고서에 확인할 내용이 있습니다" aria-label="보고서에 확인할 내용 있음">${icon('alert')}</span>` : ''}</div>
    <div class="posting-report" hidden><dl>
      ${row('근무·기관 위치', locationHtml(p))}
      ${row('수집처', `${esc(p.siteName)}${p.region ? ` · ${esc(p.region)}` : ''}`)}
      ${row('구분', support ? '사업 안내 · 현재 모집 여부 미확인' : [esc(p.roleText || ''), review, p.relevanceTier === 'target' ? '목표 분야' : '인접 분야', p.lifecycleStatus === 'active_long' ? '장기 모집' : '', p.lifecycleStatus === 'rolling' ? (/채용\s*시/.test(p.status || '') ? '채용 시까지 접수' : '상시 모집') : ''].filter(Boolean).join(' · '))}
      ${row('참여대상·자격', esc(p.eligibilityText || ''))}
      ${row('요약', esc(p.summary || ''))}
      ${row('사업 운영기간', p.programPeriodText ? `${esc(p.programPeriodText)} (접수기간 아님)` : '')}
      ${row('관련 안내', links)}
      ${row('판단 근거', esc([...(p.relevanceReasons || []), ...(p.eligibilityReasons || [])].join(' / ')))}
      ${row('일정 근거', `<ul>${dates.map(e => `<li>${esc(e.date)} ${esc(e.label)}${e.evidence ? ` — ${esc(e.evidence)}` : ''}</li>`).join('') || '<li>등록일 외 확인된 일정 없음</li>'}</ul>`)}
    </dl>${warnings.map(w => `<div class="warning">${esc(w)}</div>`).join('')}<p class="posting-note">적합도 ${p.fitScore ?? '-'}점은 정렬 보조값이며 지원자격을 보장하지 않습니다.</p></div></div>
    <div class="posting-actions"><div class="icon-actions">
      <button class="source-btn icon-btn" title="원문 열기" aria-label="${esc(p.title)} 원문 열기">${icon('open')}</button>
      <button class="fav-btn icon-btn ${fav ? 'active' : ''}" title="${fav ? '즐겨찾기 해제' : '즐겨찾기'}" aria-pressed="${fav}" aria-label="${esc(p.title)} 즐겨찾기 ${fav ? '해제' : '추가'}">${icon('star')}</button>
      <button class="posting-hide-btn icon-btn" title="${isHidden(p) ? '복원' : '숨기기'}" aria-label="${esc(p.title)} ${isHidden(p) ? '복원' : '숨기기'}">${icon(isHidden(p) ? 'restore' : 'hide')}</button>
    </div><button class="report-btn" aria-expanded="false">보고서</button></div>`;
  el.querySelector('.source-btn').onclick = () => openSource(p);
  el.querySelector('.fav-btn').onclick = () => toggleFavorite(p);
  el.querySelector('.posting-hide-btn').onclick = () => toggleHidden(p);
  el.querySelector('.report-btn').onclick = event => {
    const panel = el.querySelector('.posting-report'), open = panel.hidden;
    panel.hidden = !open; event.currentTarget.setAttribute('aria-expanded', String(open));
    event.currentTarget.textContent = open ? '보고서 닫기' : '보고서';
  };
  return el;
}
function sourceStatus() {
  $('source-status').innerHTML = '<summary>수집 상태·누락 확인</summary>' + sources.map(r => {
    const stale = Date.now() - new Date(r.crawledAt).getTime() > 36 * 3600000;
    const issue = health.find(h => h.siteId === r.site.id && !['OK', 'RECOVERED'].includes(h.status));
    const coverage = r.coverage || (issue?.status === 'PARTIAL' ? 'partial' : r.error ? 'failed' : 'full');
    const observed = r.observedCount ?? r.postings.length;
    const retained = r.retainedCount || 0;
    const label = coverage === 'partial' ? `부분 확인 — 이번 확인 ${observed}건 / 이전 확인값 ${retained}건 보존${r.error ? ` · ${esc(r.error)}` : ''}`
      : coverage === 'unvisited' ? `미방문 — ${esc(r.error || '이번 실행에서 확인하지 않음')} · 이전 확인값 ${retained}건 보존`
      : coverage === 'failed' || r.error ? `수집 실패 — ${esc(r.error || issue?.message || '목록을 확인하지 못함')} · 이전 확인값 ${retained}건 보존`
      : `${r.postings.length}건 수집 / ${r.postings.filter(p => p.userVisible !== false && isActive(p)).length}건 노출 대상`;
    return `<p class="${coverage !== 'full' || stale || issue ? 'warning' : ''}">${esc(r.site.name)}: ${label}${stale ? ' · 36시간 이상 갱신 없음' : ''}${issue ? ` · ${esc(issue.status)} ${esc(issue.message)}` : ''}<br><small>시도 ${esc(r.crawledAt)}${r.lastSuccessfulAt ? ` · 마지막 전체 성공 ${esc(r.lastSuccessfulAt)}` : ''} ${(r.warnings || []).map(esc).join(' / ')}</small></p>`;
  }).join('');
}
function sourceBadge(id) {
  const source = sources.find(r => r.site.id === id);
  if (!source) return '';
  const issue = health.find(h => h.siteId === id);
  const coverage = source.coverage || (issue?.status === 'PARTIAL' ? 'partial' : source.error ? 'failed' : 'full');
  return coverage === 'partial' ? ['partial', '부분 확인'] : coverage === 'unvisited' ? ['unvisited', '미방문'] : coverage === 'failed' || source.error ? ['failed', '수집 실패'] : '';
}
function collectionWarnings() {
  const relevant = relevantSources(sources, mode, activeSite, type);
  return relevant.filter(r => r.error || Date.now() - Date.parse(r.crawledAt) > 36 * 3600000 || health.some(h => h.siteId === r.site.id && !['OK', 'RECOVERED'].includes(h.status))).length;
}
function renderExclusions() {
  $('exclusion-controls').hidden = mode === 'scheduler';
  const rules = new Map(serverRules.map(r => [ruleId(r), { ...r, server: true }]));
  learnedRules.forEach(r => rules.set(ruleId(r), { ...rules.get(ruleId(r)), ...r }));
  $('learned-rule-count').textContent = `(${rules.size}개)`;
  $('learned-rules').replaceChildren();
  for (const [id, r] of rules) {
    const active = !hiddenState.disabledRules.includes(id);
    const row = document.createElement('div'); row.className = 'learned-rule';
    const description = document.createElement('span');
    description.textContent = `“${r.keyword}” · ${r.postingType === 'job' ? '채용' : TYPE_LABELS[r.experienceType]} · 서로 다른 ${r.count}건 · ${active ? '적용' : '해제'}${r.server ? ' · 서버 반영됨' : ' · 이 브라우저에서 학습'} `;
    const button = document.createElement('button'); button.textContent = active ? '규칙 해제' : '규칙 재적용';
    button.onclick = () => { const next = structuredClone(hiddenState); next.disabledRules = active ? [...new Set([...next.disabledRules, id])] : next.disabledRules.filter(k => k !== id); saveHidden(next); };
    const evidence = document.createElement('small'); evidence.textContent = `근거: ${r.examples.join(' / ')}`;
    row.append(description, button, evidence); $('learned-rules').append(row);
  }
  if (!rules.size) $('learned-rules').textContent = '3건 이상 반복된 구체적인 제목 문구가 아직 없습니다.';
  const unresolved = Object.values(hiddenState.records).filter(r => !r.posting.postingType).length;
  $('hidden-unresolved').textContent = unresolved ? `이전 숨김 ${unresolved}건은 유형 미확인으로 보존 중입니다. 다시 수집되어 유형이 확인되면 학습에 포함합니다.` : '';
}
function render() {
  const scheduler = mode === 'scheduler';
  $('page-title').textContent = { job: '문화기관 채용공고', experience: '직무경험·취업지원', favorites: '즐겨찾기', scheduler: '즐겨찾기 스케줄러' }[mode];
  $('page-subtitle').textContent = mode === 'experience' ? '인턴, 일경험, 교육, 상담, 비용지원 공고를 모읍니다. 자원봉사는 경험 유형에서 따로 고릅니다' : '서울·경기 박물관과 문화재단 공고를 매일 모아 마감과 지원요건을 함께 보여줍니다';
  $('flip-btn').textContent = mode === 'experience' ? '채용공고' : '직무경험';
  $('favorites-btn').textContent = `즐겨찾기 ${Object.keys(favorites.records).length}`;
  $('favorites-btn').setAttribute('aria-pressed', String(mode === 'favorites'));
  $('scheduler-btn').setAttribute('aria-pressed', String(mode === 'scheduler'));
  document.querySelector('.controls').hidden = scheduler;
  document.querySelector('.site-nav-wrap').hidden = scheduler;
  $('main-content').hidden = scheduler;
  $('scheduler-view').style.display = scheduler ? 'block' : 'none';
  $('experience-controls').hidden = mode !== 'experience';
  $('job-controls').hidden = mode !== 'job';
  $('backup-controls').hidden = !['favorites', 'scheduler'].includes(mode);
  $('loading').style.display = 'none';
  const activeSources = ['favorites', 'scheduler'].includes(mode) ? sources : sources.filter(r => (r.site.type || 'job') === mode);
  $('site-count').textContent = activeSources.length;
  $('crawled-at').textContent = activeSources.length ? new Date(Math.max(...activeSources.map(r => new Date(r.crawledAt).getTime()))).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '미수집';
  $('show-hidden-bar').style.display = (hidden.size || learnedRules.length || serverRules.length) && !scheduler ? 'flex' : 'none';
  $('hidden-count-badge').textContent = `${Object.keys(hiddenState.records).length}건`;
  $('show-hidden-btn').textContent = showHidden ? '숨긴 공고 감추기' : '숨긴 공고 보기';
  document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
  sourceStatus();
  const problemCount = collectionWarnings();
  $('unverified-controls').hidden = !['job', 'experience'].includes(mode);
  renderExclusions();
  if (scheduler) { renderCalendar(); return; }
  const rows = selectRows();
  $('posting-count').textContent = rows.length;
  if (mode === 'experience') {
    const pool = selectRows(true);
    $('experience-type').innerHTML = [['nonvolunteer', '자원봉사 제외'], ['all', '전체 유형'], ...Object.entries(TYPE_LABELS)].map(([key, label]) => `<option value="${key}" ${type === key ? 'selected' : ''}>${label} (${pool.filter(p => key === 'all' || (key === 'nonvolunteer' ? p.experienceType !== 'volunteer' : p.experienceType === key)).length})</option>`).join('');
  }
  if (mode === 'job') {
    const pool = selectRows(true);
    $('institution-type').innerHTML = [['all', '전체 유형'], ...Object.entries(INSTITUTION_LABELS)].map(([key, label]) => `<option value="${key}" ${orgType === key ? 'selected' : ''}>${label} (${pool.filter(p => key === 'all' || institutionType(p) === key).length})</option>`).join('');
  }
  $('site-nav').replaceChildren();
  // 기관 유형을 고르면 그 유형 공고가 있는 수집처만 보인다
  const typed = mode === 'job' && orgType !== 'all';
  const navRows = baseRows().filter(p => !typed || institutionType(p) === orgType);
  const navSources = relevantSources(sources, mode, '', mode === 'experience' ? type : 'all');
  for (const [id, name] of new Map([...navRows.map(p => [p.siteId, p.siteName]), ...navSources.filter(r => r.error && !typed).map(r => [r.site.id, r.site.name])])) {
    const wrap = document.createElement('span'); wrap.className = 'source-nav-item';
    const b = document.createElement('button'); b.className = `site-tag${activeSite === id ? ' active' : ''}`; const state = sourceBadge(id); b.innerHTML = `${esc(name)} <span class="count">${navRows.filter(p => p.siteId === id).length}</span>${state ? ` <span class="src-state ${state[0]}"${state[0] === 'partial' ? ' title="목록 일부만 확인"' : ''}><span class="${state[0] === 'partial' ? 'sr-only' : ''}">${state[1]}</span></span>` : ''}`; b.setAttribute('aria-pressed', String(activeSite === id)); b.onclick = () => { activeSite = activeSite === id ? '' : id; render(); }; wrap.append(b);
    const url = safeUrl(sources.find(r => r.site.id === id)?.site.url);
    if (url) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.innerHTML = icon('open'); a.title = `${name} 원본 사이트`; a.setAttribute('aria-label', `${name} 원본 사이트 열기`); wrap.append(a); }
    $('site-nav').append(wrap);
  }
  $('site-nav-toggle').style.display = $('site-nav').scrollHeight > 40 ? 'inline-flex' : 'none';
  $('posting-list').style.display = rows.length ? 'flex' : 'none';
  $('posting-list').replaceChildren(...rows.map(card));
  $('empty-state').style.display = rows.length ? 'none' : 'block';
  $('empty-state').innerHTML = `<p>${problemCount ? '조건에 맞는 공고가 표시되지 않습니다. 수집 실패·불완전 소스가 있어 실제 공고 부재로 판단할 수 없습니다.' : mode === 'experience' ? '선택한 유형의 확인된 공고가 없습니다. 사업 안내 탭과 수집 상태를 확인하세요.' : '조건에 맞는 공고가 없습니다.'}</p>`;
  $('unresolved-favorites').textContent = favorites.unresolved.length ? `이전 즐겨찾기 ${favorites.unresolved.length}건은 현재 자료와 연결되지 않았습니다. 제목을 보존했으며 다시 수집되면 복구합니다: ${favorites.unresolved.join(', ')}` : '';
}
function favoriteEvents() {
  return Object.values(favorites.records).flatMap(r => scheduleOf(r.posting, includePosted).map(e => ({ ...e, posting: r.posting, record: r }))).sort((a, b) => a.date.localeCompare(b.date));
}
function eventButton(e) {
  const b = document.createElement('button'); b.className = `cal-event ${e.type === 'application_end' ? 'deadline' : e.type === 'posted' ? 'regdate' : 'program'}`;
  b.textContent = `${e.label} · ${e.posting.title}`; b.title = `${e.date} ${b.textContent}`; b.onclick = () => openSource(e.posting); return b;
}
// 공채 연간 일정은 공고가 아니라 고정된 날짜표라 즐겨찾기와 따로 보여 준다
function renderExamPlan() {
  const short = date => `${Number(date.slice(5, 7))}.${Number(date.slice(8))}`;
  const today = todayKST();
  $('exam-plan').innerHTML = `<summary>${EXAM_PLAN.year}년 국가공무원 공채 일정표</summary>
    <ul>${EXAM_PLAN.exams.map(e => `<li><strong>${esc(e.name)}</strong>${e.use ? ` <small>${esc(e.use)}</small>` : ''}<span>${e.steps.map(([step, start, end]) => `<span class="exam-step${(end || start) < today ? ' past' : ''}">${esc(step)} <b>${short(start)}${end ? `~${short(end)}` : ''}</b></span>`).join('')}</span></li>`).join('')}</ul>
    <p>${esc(EXAM_PLAN.note)}. <a href="${esc(EXAM_PLAN.noticeUrl)}" target="_blank" rel="noopener noreferrer">${esc(EXAM_PLAN.notice)}</a> · <a href="${esc(EXAM_PLAN.sourceUrl)}" target="_blank" rel="noopener noreferrer">일정 출처(정책브리핑)</a> · 확인 ${esc(EXAM_PLAN.checkedAt)}. 시험 사정으로 바뀔 수 있어 접수 전 원문을 확인하세요.</p>`;
}
function renderCalendar() {
  const year = calDate.getFullYear(), month = calDate.getMonth(), today = todayKST();
  const events = favoriteEvents(), grid = $('calendar-grid'); grid.replaceChildren();
  $('cal-title').textContent = `${year}년 ${month + 1}월`;
  $('posting-count').textContent = Object.keys(favorites.records).length;
  for (const day of ['일', '월', '화', '수', '목', '금', '토']) { const d = document.createElement('div'); d.className = 'cal-day-header'; d.textContent = day; grid.append(d); }
  const offset = new Date(year, month, 1).getDay(), count = new Date(year, month + 1, 0).getDate();
  for (let i = 0; i < offset + count; i++) {
    const cell = document.createElement('div'); cell.className = 'cal-cell'; grid.append(cell); if (i < offset) continue;
    const day = i - offset + 1, key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (key === today) cell.classList.add('today');
    const number = document.createElement('strong'); number.textContent = day; cell.append(number);
    const daily = events.filter(e => e.date === key);
    if ($('show-exams').checked) examEvents().filter(e => e.date === key).forEach(e => { const mark = document.createElement('div'); mark.className = 'cal-event exam'; mark.textContent = e.label; mark.title = `${e.date} ${e.label}`; cell.append(mark); });
    daily.slice(0, 3).forEach(e => cell.append(eventButton(e)));
    if (daily.length > 3) { const more = document.createElement('details'); more.innerHTML = `<summary>+${daily.length - 3}건 모두 보기</summary>`; daily.slice(3).forEach(e => more.append(eventButton(e))); cell.append(more); }
  }
  const upcoming = events.filter(e => e.date >= today), agenda = $('upcoming-agenda');
  agenda.innerHTML = '<h3>다가오는 일정</h3>';
  for (const e of upcoming) { const line = document.createElement('div'); line.className = 'agenda-line'; const date = document.createElement('span'); date.textContent = e.date; line.append(date, eventButton(e)); if (e.record.missingFromLatest || e.record.retainedDates) line.append(document.createTextNode(' · 이전 확인값 / 원문 재확인')); agenda.append(line); }
  if (!upcoming.length) agenda.append(document.createTextNode('확인된 향후 일정이 없습니다. 등록일을 대신 표시하지 않습니다.'));
  const undated = Object.values(favorites.records).filter(r => !scheduleOf(r.posting).length);
  $('undated-favorites').innerHTML = '<h3>접수·활동 일정 미확인</h3>';
  for (const r of undated) { const b = document.createElement('button'); b.className = 'source-btn'; b.textContent = `${r.posting.title} — 원문 확인`; b.onclick = () => openSource(r.posting); $('undated-favorites').append(b); }
  if (!undated.length) $('undated-favorites').append(document.createTextNode('없음'));
  $('cal-empty').style.display = Object.keys(favorites.records).length ? 'none' : 'block';
}
function switchMode(next) {
  if (next === 'scheduler' && mode === 'scheduler') next = previousMode;
  if (next === 'scheduler') {
    previousMode = mode;
    const first = favoriteEvents().find(e => e.date >= todayKST());
    calDate = first ? new Date(`${first.date}T12:00:00`) : new Date();
  }
  mode = next; activeSite = ''; filter = 'all'; $('search').value = ''; $('period-select').value = ''; render();
}
$('flip-btn').onclick = () => switchMode(mode === 'experience' ? 'job' : 'experience');
$('favorites-btn').onclick = () => switchMode(mode === 'favorites' ? 'job' : 'favorites');
$('scheduler-btn').onclick = () => switchMode('scheduler');
$('search').oninput = render; $('period-select').onchange = render;
$('include-unverified').onchange = e => { includeUnverified = e.target.checked; render(); };
document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { filter = b.dataset.filter; render(); });
$('experience-type').onchange = e => { type = e.target.value; render(); };
$('institution-type').onchange = e => { orgType = e.target.value; activeSite = ''; render(); };
$('record-kind').onchange = e => { recordKind = e.target.value; activeSite = ''; render(); };
$('show-hidden-btn').onclick = () => { showHidden = !showHidden; render(); };
$('clear-hidden-btn').onclick = () => saveHidden({ ...hiddenState, records: {} });
$('exclusion-export').onclick = () => {
  const payload = exportRules(hiddenState);
  // Keep previously imported server rules unless explicitly disabled in this browser.
  const rules = new Map(payload.rules.map(r => [ruleId(r), r]));
  serverRules.filter(r => !hiddenState.disabledRules.includes(ruleId(r))).forEach(r => { if (!rules.has(ruleId(r))) rules.set(ruleId(r), r); });
  payload.rules = [...rules.values()];
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `work-finder-exclusions-${todayKST()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  message(`${payload.rules.length}개 규칙을 내보냈습니다. 서버 수집 반영은 파일 가져오기와 커밋·푸시 후 적용됩니다.`);
};
$('site-nav-toggle').onclick = () => { const open = $('site-nav').classList.toggle('expanded'); $('site-nav-toggle').setAttribute('aria-expanded', String(open)); $('site-nav-toggle').querySelector('.toggle-text').textContent = open ? '기관 접기' : '기관 더보기'; };
$('cal-prev').onclick = () => { calDate.setMonth(calDate.getMonth() - 1, 1); renderCalendar(); };
$('cal-next').onclick = () => { calDate.setMonth(calDate.getMonth() + 1, 1); renderCalendar(); };
$('show-exams').onchange = renderCalendar;
renderExamPlan();
$('show-posted').onchange = e => { includePosted = e.target.checked; renderCalendar(); };
$('backup-export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(favorites, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `work-finder-favorites-${todayKST()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('backup-import').onchange = async e => {
  try {
    const file = e.target.files[0]; if (!file || file.size > 5000000) throw new Error('5MB 이하 JSON 파일을 선택하세요.');
    const data = JSON.parse(await file.text());
    if (data.version !== 2 || !data.records || typeof data.records !== 'object' || !Array.isArray(data.unresolved) || !data.unresolved.every(k => typeof k === 'string') || Object.values(data.records).some(r => !r?.posting || typeof r.posting.title !== 'string' || typeof r.posting.siteId !== 'string' || (r.posting.scheduleEvents && !Array.isArray(r.posting.scheduleEvents)))) throw new Error('유효한 Work-Finder 백업이 아닙니다.');
    const next = syncFavorites({ version: 2, records: { ...data.records, ...favorites.records }, unresolved: [...new Set([...data.unresolved, ...favorites.unresolved])] }, postings);
    if (write(STORE, next)) { favorites = next; message('즐겨찾기 백업을 병합했습니다.'); render(); }
  } catch (error) { message(`가져오기 실패: ${error.message}`); }
  e.target.value = '';
};
init().catch(error => message(`초기화 실패: ${error.message}`));
