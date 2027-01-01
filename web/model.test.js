import assert from 'node:assert/strict';
import test from 'node:test';
import { scheduleOf, syncFavorites, emptyFavorites, identity, legacyKey, safeUrl, isActive, institutionType, EXAM_PLAN, examEvents, validDate } from './model.js';
const p = { siteId: 'test', title: '박물관 인턴', stableId: 'test:id:123', regDate: '2026-09-27', deadlineDate: '2026-10-03', programStartAt: '2026-10-10', scheduleEvents: [{ type: 'posted', date: '2026-09-27' }] };
test('등록 이벤트만 있어도 접수 마감·활동기간 병합, 등록일 기본 숨김', () => {
  assert.deepEqual(scheduleOf(p).map(e => e.type), ['application_end', 'program_start']);
  assert.equal(scheduleOf(p, true).length, 3);
});
test('즐겨찾기 마이그레이션과 미연결 키 보존', () => {
  const store = syncFavorites(emptyFavorites(), [p], [legacyKey(p), 'gone::이전 공고']);
  assert.ok(store.records[identity(p)]);
  assert.deepEqual(store.unresolved, ['gone::이전 공고']);
});
test('현재 목록에서 사라져도 즐겨찾기 사본·일정 유지', () => {
  const saved = syncFavorites(emptyFavorites(), [p], [legacyKey(p)]);
  const next = syncFavorites(saved, []);
  assert.equal(next.records[identity(p)].missingFromLatest, true);
  assert.equal(scheduleOf(next.records[identity(p)].posting).length, 2);
});
test('같은 ID 제목 변경 및 마감 연장 반영, 날짜 누락은 이전값 보존', () => {
  let saved = syncFavorites(emptyFavorites(), [p], [legacyKey(p)]);
  saved = syncFavorites(saved, [{ ...p, title: '박물관 인턴 수정', deadlineDate: '2026-10-15' }]);
  assert.equal(saved.records[identity(p)].posting.title, '박물관 인턴 수정');
  assert.deepEqual(scheduleOf(saved.records[identity(p)].posting).filter(e => e.type === 'application_end').map(e => e.date), ['2026-10-15']);
  saved = syncFavorites(saved, [{ ...p, deadlineDate: null, programStartAt: null, scheduleEvents: [] }]);
  assert.equal(saved.records[identity(p)].retainedDates, true);
  assert.equal(saved.records[identity(p)].posting.deadlineDate, '2026-10-15');
});
test('추정 접수일 제외, 원문 링크 프로토콜 제한, 명시적 마감 보존', () => {
  assert.equal(scheduleOf({ scheduleEvents: [{ type: 'application_start', date: '2026-09-20', source: 'inferred' }] }).length, 0);
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(isActive({ deadlineDate: '2026-09-27' }, '2026-09-27'), true);
  assert.equal(isActive({ deadlineDate: '2026-09-26' }, '2026-09-27'), false);
});

test('모집 상태 미확인은 기본 목록에서 숨기고 요청 시 표시한다', () => {
  const p = { status: '상태 미확인', lifecycleStatus: 'stale_unknown' };
  assert.equal(isActive(p, '2026-09-30'), false);
  assert.equal(isActive(p, '2026-09-30', true), true);
});

test('보존 공고로 즐겨찾기의 마지막 실제 확인 시각을 새로 늘리지 않음', () => {
  const saved = syncFavorites(emptyFavorites(), [p], [legacyKey(p)], '2026-09-27T00:00:00Z');
  const next = syncFavorites(saved, [{ ...p, verificationStatus: 'retained', lastConfirmedAt: '2026-09-27T00:00:00Z' }], [], '2026-09-28T00:00:00Z');
  assert.equal(next.records[identity(p)].lastSeenAt, '2026-09-27T00:00:00Z');
});

test('기관 유형은 소스가 아니라 공고의 기관으로 나눈다', () => {
  const type = (organization, title = '직원 채용 공고', siteId = 'x') => institutionType({ organization, title, siteId });
  assert.equal(type('문화체육관광부 국립중앙박물관 행정운영단'), 'museum'); // 국립이어도 박물관이 먼저
  assert.equal(type('문화체육관광부 국립현대미술관'), 'gallery');
  assert.equal(type('백범김구기념관'), 'museum');
  assert.equal(type('(재)서라벌문화유산연구원'), 'survey');
  assert.equal(type('(재)울산연구원', '채용 공고', 'kaah'), 'survey');
  assert.equal(type('국립부여문화유산연구소'), 'national');
  assert.equal(type('국가유산청'), 'national');
  assert.equal(type('한국전통문화대학교'), 'national');
  assert.equal(type('건국대 입학처'), 'other');
  assert.equal(type('김포시청'), 'other');
  assert.equal(type('노원문화재단'), 'other');
  // 제목에 기관이 없으면 상세의 부서·직무로 판단
  assert.equal(institutionType({ organization: '안양문화예술재단', title: '2027년 제1회 기간제근로자 공개채용 공고', roleText: '박물관운영부 / 학예업무 지원' }), 'museum');
  // 재단·협회·지자체 부서가 올린 공고는 제목의 기관으로 판단
  assert.equal(type('해든뮤지움'), 'museum');
  assert.equal(type('경기문화재단', '2027년 실학박물관 편의시설 근로자 채용'), 'museum');
  assert.equal(type('한국박물관협회', '건국대학교 박물관 교육사 채용공고'), 'museum');
  // 업체가 올린 체험 강사 공고는 제목에 박물관이 있어도 박물관 채용이 아니다
  assert.equal(type('(주)라라클래스', '[국립중앙박물관 및 궁궐 체험 수업] 강사 모집'), 'other');
});

test('공채 연간 일정은 날짜가 유효하고 순서가 맞으며 해당 연도 안에 있다', () => {
  for (const exam of EXAM_PLAN.exams) {
    const dates = exam.steps.flatMap(([, start, end]) => end ? [start, end] : [start]);
    assert.ok(dates.every(d => validDate(d) && d.startsWith(String(EXAM_PLAN.year))), exam.name);
    assert.deepEqual(dates, [...dates].sort(), exam.name);
  }
  const events = examEvents();
  const [, start, end] = EXAM_PLAN.exams.find(e => e.name === '9급 공채').steps[0];
  assert.ok(events.some(e => e.date === start && e.label === '9급 공채 원서접수 시작'));
  assert.ok(events.some(e => e.date === end && e.label === '9급 공채 원서접수 마감'));
  assert.ok(!events.some(e => e.label.startsWith('외교관'))); // 표에만 보이는 시험
});
