import test from 'node:test';
import assert from 'node:assert/strict';
import { fullYear, isTarget, toPosting } from './gongmuwon.js';
import { dropSecondaryDuplicates } from '../secondary-sources.js';
import { passesExclusions } from '../base.js';
import type { CrawlResult, JobPosting } from '../types.js';

// 2026-12-16 화면에서 확인한 실제 공고
const A14 = { id: '18331002026A14', org: '국가유산청', title: '국가유산청 공무원 경력경쟁채용시험 공고(전문임기제 나, 다급)', period: '26.12.22.(화)~ 26.12.24.(목)', posted: '26.12.14.(월) 17:00' };
const A13 = { id: '18331002026A13', org: '국가유산청', title: '국가유산청 공무원 경력경쟁채용 공고(전문임기제)', period: '26.12.17.(목)~ 26.12.21.(월)', posted: '26.12.11.(금) 10:00' };
const A07 = { id: '13710272026A07', org: '국립중앙박물관', title: '2026년 국립중앙박물관 전문경력관 나군(전시 디자인) 경력경쟁채용 공고', period: '26.12.10.(목)~ 26.12.14.(월)', posted: '26.12.04.(금) 10:00' };

const result = (id: string, postings: JobPosting[]): CrawlResult =>
  ({ site: { id, name: id, url: `https://example.com/${id}` }, crawledAt: '2026-12-16T00:00:00Z', postings });
const original = (title: string, organization: string, regDate: string, deadlineDate: string | null): JobPosting =>
  ({ title, organization, regDate, deadlineDate, url: null });

test('두 자리 연도 목록 날짜를 등록일과 접수기간으로 나눈다', () => {
  assert.equal(fullYear('26.12.14.(월) 17:00'), '2026-12-14 17:00');
  const p = toPosting(A14);
  assert.deepEqual([p.regDate, p.applicationStartAt, p.applicationEndAt, p.deadlineDate], ['2026-12-14', '2026-12-22', '2026-12-24', '2026-12-24']);
  assert.equal(p.url, 'https://gongmuwon.gosi.kr/crrut/RpaApTestPbancDtl.do?rcrutNtId=18331002026A14');
});

test('관련 기관과 학예 직무만 대상으로 삼는다', () => {
  assert.ok(isTarget(A14));
  assert.ok(isTarget({ org: '소방청', title: '소방청 연구직공무원(학예연구사) 경력경쟁채용시험 공고' }));
  assert.ok(!isTarget({ org: '해양경찰청', title: '2026년 3차 해양경찰청 소속 일반직공무원 경력경쟁채용시험 공고' }));
  assert.ok(passesExclusions(toPosting(A14), 'job'));
});

test('기존 게시판에 있는 공고는 교차검증 기록으로만 남고, 마감일이 다른 새 공고는 살아남는다', () => {
  const out = dropSecondaryDuplicates([
    result('khs', [original('국가유산청 공무원 경력경쟁채용 공고', '국가유산청', '2026-12-11', '2026-12-21')]),
    result('museum-go-kr', [original('2026년 국립중앙박물관 전문경력관 나군(전시 디자인) 공무원 경력경쟁채용 공고', '국립중앙박물관', '2026-12-10', '2026-12-14')]),
    result('gongmuwon', [A14, A13, A07].map(toPosting)),
  ]).find(r => r.site.id === 'gongmuwon')!;
  assert.deepEqual(out.postings.map(p => p.postingId), [A14.id]);
  assert.deepEqual(out.secondaryDuplicates?.map(d => d.matchedSiteId), ['khs', 'museum-go-kr']);
});
