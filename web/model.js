// Pure data rules shared by the UI and Node regression tests.
export const TYPE_LABELS = { internship: '인턴', work_experience: '일경험·실습', volunteer: '자원봉사', project: '프로젝트', counseling: '상담·취업지원', training: '교육·훈련', financial_support: '비용지원', fair: '박람회', recurring_program: '정기 사업' };
export const EVENT_LABELS = { posted: '등록', application_start: '접수 시작', application_end: '접수 마감', program_start: '활동 시작', program_end: '활동 종료', interview: '면접', result: '발표', orientation: '사전교육', other: '기타' };
// 채용공고 기관 유형. 게시판 하나에 여러 기관 공고가 섞이므로 소스가 아니라 공고마다 기관명으로 나눈다.
export const INSTITUTION_LABELS = { museum: '박물관', gallery: '미술관', survey: '조사기관', national: '국가 기관', other: '기타 기관' };
const GALLERY = /미술관|미술문화재단|디뮤지엄|아트센터|갤러리/;
const MUSEUM = /박물관|기념관|역사관|문학관|전시관|뮤지[엄움]/;
const SURVEY = /(문화유산|문화재|문물|고고|매장유산).*(연구원|연구소|조사단)/;
// 국가유산청·문화체육관광부 산하 공공기관은 이름만으로 구분되지 않아 적어 둔다
const NATIONAL_BODIES = /국가유산진흥원|한국문화예술교육진흥원|예술경영지원센터|한국학중앙연구원|한국전통문화대학교|한국문학번역원|국사편찬위원회|동북아역사재단|한국도로공사/;
function typeOfName(name) {
  if (/협회|^$/.test(name)) return '';
  if (/\(주\)|㈜|주식회사/.test(name)) return 'other';
  if (GALLERY.test(name)) return 'gallery';
  if (MUSEUM.test(name)) return 'museum';
  if (NATIONAL_BODIES.test(name)) return 'national';
  if (SURVEY.test(name) && !/국립/.test(name)) return 'survey';
  if (/대(학교)?(\s|$)/.test(name)) return ''; // 대학 부서·연구소
  if (/(^|\s)국립|(^|\s)\S+(부|처|청)(\s|$)/.test(name) && !/(시|군|구|도|교육)청(\s|$)/.test(name)) return 'national';
  return '';
}
export function institutionType(p) {
  const org = String(p.organization || p.siteName || '').normalize('NFKC').trim();
  const direct = typeOfName(org);
  if (direct) return direct;
  // 재단·협회·지자체가 소속·회원 기관 공고를 올린 경우 제목과 상세의 부서·직무에 적힌 기관으로 판단한다
  const title = `${p.title || ''} ${p.roleText || ''}`.normalize('NFKC');
  if (GALLERY.test(title)) return 'gallery';
  if (MUSEUM.test(title)) return 'museum';
  if (NATIONAL_BODIES.test(title)) return 'national';
  return p.siteId === 'kaah' ? 'survey' : 'other';
}
// 국가공무원 공개경쟁채용 연간 일정. 한 해에 한 번 공고되는 계획이라 매주 수집하지 않고 고정한다.
// 다음 해 일정 공고(매년 11월쯤)나 변경 공고가 나오면 이 값만 바꾼다. calendar가 false면 달력 없이 표에만 보인다.
export const EXAM_PLAN = {
  year: 2027, announcedAt: '2026-11-05', checkedAt: '2026-12-16', notice: '인사혁신처 공고 제2026-595호',
  noticeUrl: 'https://gongmuwon.gosi.kr/oprut/RpaRpTestPbancDtl.do?pstId=4985',
  sourceUrl: 'https://www.korea.kr/multi/visualNewsView.do?newsId=148975475',
  note: '선발 인원·과목·응시 자격과 민간경력자·지역인재 시험 일정은 2027년 1월 초 공고 예정',
  exams: [
    { name: 'PSAT 심화', use: '5급·외교관후보자 1차 대체', steps: [['원서접수', '2027-01-18', '2027-01-22'], ['시험', '2027-02-27'], ['성적 발표', '2027-03-23']] },
    { name: 'PSAT 기본', use: '7급 1차 대체', steps: [['원서접수', '2027-05-17', '2027-05-21'], ['시험', '2027-07-10'], ['성적 발표', '2027-08-03']] },
    { name: '9급 공채', steps: [['원서접수', '2027-01-25', '2027-01-29'], ['필기시험', '2027-03-27'], ['필기 합격 발표', '2027-04-30'], ['면접', '2027-05-27', '2027-06-01'], ['최종 발표', '2027-06-16']] },
    { name: '7급 공채', steps: [['원서접수', '2027-07-12', '2027-07-16'], ['1차 합격 발표', '2027-08-20'], ['2차 시험', '2027-10-02'], ['2차 합격 발표', '2027-11-09'], ['면접', '2027-11-24', '2027-11-27'], ['최종 발표', '2027-12-09']] },
    { name: '5급 공채(행정)', steps: [['원서접수', '2027-03-04', '2027-03-08'], ['1차 합격 발표', '2027-04-16'], ['2차 시험', '2027-07-13', '2027-07-17'], ['2차 합격 발표', '2027-09-24'], ['면접', '2027-10-21', '2027-10-22'], ['최종 발표', '2027-11-05']] },
    { name: '5급 공채(과학기술)', calendar: false, steps: [['원서접수', '2027-03-04', '2027-03-08'], ['1차 합격 발표', '2027-04-16'], ['2차 시험', '2027-07-20', '2027-07-23'], ['2차 합격 발표', '2027-09-24'], ['면접', '2027-10-23'], ['최종 발표', '2027-11-05']] },
    { name: '외교관후보자', calendar: false, steps: [['원서접수', '2027-03-04', '2027-03-08'], ['1차 합격 발표', '2027-04-16'], ['2차 시험', '2027-07-13', '2027-07-17'], ['2차 합격 발표', '2027-09-24'], ['면접', '2027-10-25'], ['최종 발표', '2027-11-05']] },
  ],
};
/** 달력용 일정. 기간은 시작일과 종료일에 한 번씩 표시한다. */
export function examEvents(plan = EXAM_PLAN) {
  return plan.exams.filter(e => e.calendar !== false).flatMap(e => e.steps.flatMap(([step, start, end]) => end
    ? [{ date: start, label: `${e.name} ${step} 시작` }, { date: end, label: `${e.name} ${step} 마감`.replace('면접 마감', '면접 종료').replace('시험 마감', '시험 종료') }]
    : [{ date: start, label: `${e.name} ${step}` }])).sort((a, b) => a.date.localeCompare(b.date));
}
export const legacyKey = p => `${p.siteId}::${p.title}`;
export const identity = p => p.stableId || (p.postingId ? `${p.siteId}:id:${p.postingId}` : p.url ? `${p.siteId}:url:${p.url}` : legacyKey(p));
export const todayKST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === value;
}
export function scheduleOf(p, includePosted = false) {
  const events = (p.scheduleEvents || []).filter(e => validDate(e.date) && e.precision !== 'month' && e.precision !== 'approximate' && e.source !== 'inferred').map(e => ({ ...e }));
  const inferredStart = p.scheduleEvents?.some(e => e.type === 'application_start' && e.source === 'inferred' && e.date === p.applicationStartAt);
  const fields = { posted: p.postedAt === null ? null : p.postedAt || p.regDate, application_start: inferredStart ? null : p.applicationStartAt, application_end: p.applicationEndAt || p.deadlineDate, program_start: p.programStartAt, program_end: p.programEndAt };
  for (const [type, date] of Object.entries(fields)) if (validDate(date) && !events.some(e => e.type === type && e.date === date)) events.push({ type, date });
  return events.filter((e, i) => (includePosted || e.type !== 'posted') && events.findIndex(x => x.type === e.type && x.date === e.date && x.label === e.label) === i)
    .map(e => ({ ...e, label: e.label || EVENT_LABELS[e.type] || '일정' })).sort((a, b) => a.date.localeCompare(b.date));
}
export function emptyFavorites() { return { version: 2, records: {}, unresolved: [] }; }
export function syncFavorites(store, postings, legacy = [], now = new Date().toISOString()) {
  const next = JSON.parse(JSON.stringify(store?.version === 2 ? store : emptyFavorites()));
  const byLegacy = new Map(postings.map(p => [legacyKey(p), p]));
  for (const key of new Set([...(next.unresolved || []), ...legacy])) {
    const p = byLegacy.get(key);
    if (p && !next.records[identity(p)]) next.records[identity(p)] = { posting: p, savedAt: now };
  }
  next.unresolved = [...new Set([...(next.unresolved || []), ...legacy])].filter(key => !byLegacy.has(key));
  const current = new Map(postings.map(p => [identity(p), p]));
  for (const [id, record] of Object.entries(next.records)) {
    const p = current.get(id) || byLegacy.get(legacyKey(record.posting));
    if (p) {
      const merged = { ...record.posting, ...p };
      // Do not erase previously confirmed schedule on a partial crawl.
      for (const field of ['applicationStartAt', 'applicationEndAt', 'deadlineDate', 'programStartAt', 'programEndAt']) if (!p[field] && record.posting[field]) merged[field] = record.posting[field];
      if (p.applicationEndAt || p.deadlineDate) merged.applicationEndAt = merged.deadlineDate = p.applicationEndAt || p.deadlineDate;
      const old = scheduleOf(record.posting, true);
      const fresh = scheduleOf(p, true);
      merged.scheduleEvents = [...fresh, ...old.filter(e => !fresh.some(n => n.type === e.type))];
      next.records[id] = { ...record, posting: merged, lastSeenAt: p.verificationStatus === 'retained' ? record.lastSeenAt || p.lastConfirmedAt : now, missingFromLatest: false, retainedDates: old.some(e => !fresh.some(n => n.type === e.type)) };
    } else next.records[id] = { ...record, missingFromLatest: true };
  }
  return next;
}
export function isActive(p, today = todayKST(), includeUnverified = false) {
  if (p.lifecycleStatus === 'closed' || /^(마감|종료|모집완료|접수완료|closed)$/i.test(p.status || '')) return false;
  const end = p.applicationEndAt || p.deadlineDate;
  if (validDate(end) && end < today) return false;
  const expiredEvidence = p.verificationStatus === 'retained' && !validDate(end) && p.recordKind !== 'program_info'
    && (!p.lastConfirmedAt || Date.parse(`${today}T00:00:00+09:00`) - Date.parse(p.lastConfirmedAt) > 7 * 86400000);
  return includeUnverified || (p.lifecycleStatus !== 'stale_unknown' && !expiredEvidence);
}
export function flattenResults(results) {
  return results.flatMap(r => r.postings.map(p => ({ ...p, siteId: r.site.id, siteName: r.site.name, siteUrl: r.site.url, postingType: p.postingType || r.site.type || 'job', sourceError: r.error || null })));
}
export function relevantSources(sources, mode, activeSite = '', type = 'all') {
  const types = { 'work24-youth': ['internship', 'work_experience', 'project'], 'gjf-youth': ['recurring_program', 'work_experience', 'counseling', 'training', 'financial_support'], 'csv-culture': ['volunteer'], '1365-volunteer': ['volunteer'], 'museum-notice-volunteer': ['volunteer'] };
  return sources.filter(r => (!['job', 'experience'].includes(mode) || (r.site.type || 'job') === mode)
    && (!activeSite || r.site.id === activeSite)
    && (mode !== 'experience' || type === 'all' || (types[r.site.id] || r.postings.map(p => p.experienceType)).some(t => type === 'nonvolunteer' ? t !== 'volunteer' : t === type)));
}
export function safeUrl(value) { try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } }
