import assert from 'node:assert/strict';
import test from 'node:test';
import { assessEligibility, classifyLifecycle, enrichPosting, stablePostingId } from './opportunity.js';
import { filterJobPostings, passesExclusions } from './base.js';
import { analyzeSources } from './diff.js';
import type { JobPosting } from './types.js';

const base: JobPosting = {
  title: '박물관 학예 보조 모집', organization: '테스트박물관', regDate: '2026-01-01',
  deadlineDate: null, url: 'https://example.com/view?id=10&utm_source=test',
};

test('partial source with no matching postings remains partial; failed and unvisited sources are errors', () => {
  const site = { id: 'test-source', name: '테스트 소스', url: 'https://example.com' };
  const analyzed = analyzeSources([
    { site, postings: [], crawledAt: '2026-10-05T00:00:00Z', error: '첫 페이지만 확인', coverage: 'partial' },
    { site: { ...site, id: 'failed-source' }, postings: [], crawledAt: '2026-10-05T00:00:00Z', error: '접속 실패', coverage: 'failed' },
    { site: { ...site, id: 'unvisited-source' }, postings: [], crawledAt: '2026-10-05T00:00:00Z', error: 'Chrome 미확인', coverage: 'unvisited' },
  ] as any, []);
  assert.deepEqual(analyzed.map(source => source.status), ['PARTIAL', 'ERROR', 'ERROR']);
  assert.match(analyzed[0].message, /^부분 확인:/);
});

test('같은 상세 URL은 추적 파라미터와 무관하게 같은 ID를 만든다', () => {
  const a = stablePostingId('museum', base);
  const b = stablePostingId('museum', { ...base, url: 'https://example.com/view?id=10&utm_campaign=other' });
  assert.equal(a, b);
});

test('오래됐지만 미래 마감일이 있으면 장기 모집으로 보존한다', () => {
  const status = classifyLifecycle({ ...base, deadlineDate: '2026-12-31' }, new Date('2026-09-27T00:00:00+09:00'));
  assert.equal(status, 'active_long');
});

test('현재 모집 상태가 확인되지 않은 부분 수집 공고는 미확인 상태로 둔다', () => {
  assert.equal(classifyLifecycle({ ...base, status: '상태 미확인' }, new Date('2026-09-30T00:00:00+09:00')), 'stale_unknown');
  assert.equal(classifyLifecycle({ ...base, regDate: '2026-09-29', recordKind: 'program_info', status: '모집일정 미확인' }, new Date('2026-09-30T00:00:00+09:00')), 'fresh');
});

test('서버 시간대와 무관하게 한국 날짜로 31일 경계 판정', () => {
  const posting = { ...base, regDate: '2026-08-28' };
  assert.equal(classifyLifecycle(posting, new Date('2026-09-27T23:55:00Z')), 'fresh');
  assert.equal(classifyLifecycle(posting, new Date('2026-09-28T01:43:00Z')), 'fresh');
  assert.equal(classifyLifecycle(posting, new Date('2026-09-28T15:00:00Z')), 'stale_unknown');
  assert.equal(classifyLifecycle({ ...posting, deadlineDate: '2026-09-28' }, new Date('2026-09-28T01:43:00Z')), 'fresh');
});

test('오래된 모집중 표시 공고는 장기 모집으로 구분, 모집완료는 종료', () => {
  assert.equal(classifyLifecycle({ ...base, status: '모집중' }, new Date('2026-09-28T01:43:00Z')), 'active_long');
  assert.equal(classifyLifecycle({ ...base, status: '모집완료' }, new Date('2026-09-28T01:43:00Z')), 'closed');
});

test('마감일이 없는 오래된 공고는 삭제 대신 상태로 구분한다', () => {
  const status = classifyLifecycle(base, new Date('2026-09-27T00:00:00+09:00'));
  assert.equal(status, 'stale_unknown');
});

test('일정과 적합도·긴급도를 파생한다', () => {
  const posting = enrichPosting({ ...base, regDate: '2026-09-20', deadlineDate: '2026-09-30' }, 'museum', new Date('2026-09-27T00:00:00+09:00'));
  assert.ok(posting.scheduleEvents?.some(event => event.type === 'application_end'));
  assert.ok((posting.fitScore || 0) > 0);
  assert.equal(posting.urgencyScore, 90);
});

test('학교 기간제교사는 제외 키워드 1차 관문에서 제거한다', () => {
  const postings = filterJobPostings([{
    ...base, title: '기간제교사(체육) 채용 공고', organization: '테스트고등학교',
  }], 'school');
  assert.equal(postings.length, 0);
});

test('긍정 분야명이 함께 있어도 제외 키워드를 우선한다', () => {
  const postings = filterJobPostings([{
    ...base, title: '문화유산 교육강사 모집', organization: '테스트기관',
  }], 'museum');
  assert.equal(postings.length, 0);
});

test('미술 분야 문화유산 연구직은 제외어 판정에서 보존한다', () => {
  const posting = {
    ...base,
    title: '국립문화유산연구원 미술문화유산연구실 공무직근로자(연구원 가급/라급) 채용 공고',
    organization: '국립문화유산연구원',
  };
  assert.equal(passesExclusions(posting), true);
});

test("'뮤지엄'·'뮤지움' 표기도 박물관으로 보고, 비대상 직무 제외는 그대로 둔다", () => {
  for (const name of ['해든뮤지움', '인당뮤지엄']) {
    assert.equal(enrichPosting({ ...base, title: `${name} 에듀케이터 모집 공고`, organization: name }, 'museum-or-kr').relevanceTier, 'target');
    assert.equal(enrichPosting({ ...base, title: '에듀케이터 모집 공고', organization: name }, 'museum-or-kr').relevanceTier, 'adjacent');
    assert.equal(enrichPosting({ ...base, title: `${name} 환경미화원 채용`, organization: name }, 'museum-or-kr').userVisible, false);
  }
});

test('제목이 일반적이어도 상세의 부서·직무가 박물관·학예면 목표 기회로 본다', () => {
  const generic = { ...base, title: '2027년 제1회 기간제근로자 공개채용 공고', organization: '안양문화예술재단' };
  assert.equal(enrichPosting({ ...generic, roleText: '박물관운영부 / 학예업무 지원' }, 'museum-or-kr').relevanceTier, 'target');
  assert.equal(enrichPosting({ ...generic, roleText: '박물관운영부 / 환경미화' }, 'museum-or-kr').relevanceTier, 'adjacent');
  assert.equal(enrichPosting(generic, 'museum-or-kr').relevanceTier, 'adjacent');
});

test('학예 직무면 기관 유형과 관계없이, 조사기관은 이름이 달라도 노출한다', () => {
  const see = (title: string, organization: string, roleText?: string) => enrichPosting({ ...base, title, organization, roleText }, 'x').userVisible;
  assert.equal(see('[김해시] 지방임기제공무원(시사편찬/문화유산) 임용시험 공고', '김해시'), true);
  assert.equal(see('직원 채용 공고', '수원시청', '전시 및 교육 프로그램 기획운영'), true);
  assert.equal(see('(재)한화문물연구원 채용공고', '(재)한화문물연구원'), true);
  assert.equal(see('(재)두류문화연구원 채용공고', '(재)두류문화연구원'), true);
  assert.equal(see('서초문화재단 직원 채용 임용예정자 공고', '서초문화재단'), false);
  assert.equal(see('서대문자연사박물관 매력일자리사업 신규참여자 선발결과', '서대문자연사박물관'), false);
});

test('문화기관의 비대상 직무와 전형 후속 공지는 화면에서 제외한다', () => {
  const cleaner = enrichPosting({ ...base, title: '박물관 환경미화원 채용' }, 'museum');
  const result = enrichPosting({ ...base, title: '박물관 학예직 최종 합격자 발표' }, 'museum');
  assert.equal(cleaner.relevanceTier, 'low_relevance');
  assert.equal(cleaner.userVisible, false);
  assert.equal(result.relevanceTier, 'administrative_notice');
  assert.equal(result.userVisible, false);
});

test('박물관 공고는 수집하되 지원 불가 직급은 기본 노출에서 제외한다', () => {
  const filtered = filterJobPostings([{
    ...base,
    title: '[국립항공박물관] 상임이사(학예본부장) 모집공고',
    organization: '국립항공박물관',
  }], 'museum');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].eligibilityStatus, 'ineligible');
  assert.equal(filtered[0].userVisible, false);
});

test('임원급과 고경력 필수요건은 지원 가능성에서 별도로 탈락시킨다', () => {
  assert.equal(assessEligibility({ ...base, title: '상임이사 모집' }).status, 'ineligible');
  assert.equal(assessEligibility({ ...base, title: '학예직 경력 3년 이상 채용' }).status, 'needs_review');
  assert.equal(assessEligibility({ ...base, title: '학예 보조 신입 채용' }).status, 'likely_eligible');
});

test('목표 박물관의 전시 소식은 채용공고로 노출하지 않는다', () => {
  assert.equal(enrichPosting({ ...base, title: '제20회 기획전시 시간을 품은 어천역' }, 'museum').userVisible, false);
  assert.equal(enrichPosting({ ...base, title: '직원채용 채용기준 사전 공개' }, 'museum').userVisible, false);
});
