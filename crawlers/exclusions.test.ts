import assert from 'node:assert/strict';
import test from 'node:test';
import { passesExclusions } from './base.js';
import type { JobPosting } from './types.js';
import type { LearnedRule } from '../web/exclusions.js';
const p: JobPosting = { title: '박물관 특수장비검사관 모집', organization: '테스트박물관', regDate: '2026-09-20', deadlineDate: null, url: null };
const rules: LearnedRule[] = [{ keyword: '특수장비검사관', postingType: 'job', experienceType: null, count: 3, examples: ['특수장비검사관 1차', '특수장비검사관 2차', '특수장비검사관 3차'] }];
test('박물관 항목은 수동 및 학습 제외어보다 우선 수집한다', () => {
  assert.equal(passesExclusions(p, 'job', []), true);
  assert.equal(passesExclusions(p, 'job', rules), true);
  assert.equal(passesExclusions({ ...p, title: '장애인 제한 채용', organization: '국립농업박물관' }, 'job', []), true);
  assert.equal(passesExclusions({ ...p, title: '박물관 기간제교사 미술 모집', organization: '일반 기관' }, 'job', []), true);
  assert.equal(passesExclusions({ ...p, title: '특수장비검사관 모집', organization: '일반 기관', roleText: '박물관 전시 지원 업무' }, 'job', rules), true);
  assert.equal(passesExclusions({ ...p, postingType: 'experience', experienceType: 'internship' }, 'experience', rules), true);
});

test('뮤지엄 기관은 기관명 노이즈어와 무관하게 박물관 경험으로 수집한다', () => {
  const posting: JobPosting = {
    title: '인당뮤지엄 전시 자원봉사자 모집',
    organization: '대구보건대학교 인당뮤지엄',
    regDate: '2026-10-02',
    deadlineDate: null,
    url: null,
    postingType: 'experience',
    experienceType: 'volunteer',
  };
  assert.equal(passesExclusions(posting, 'experience', rules), true);
  assert.equal(passesExclusions({ ...posting, title: '해든뮤지움 자원봉사 모집', organization: '해든뮤지움' }, 'experience', rules), true);
  assert.equal(passesExclusions({ ...posting, title: '보건소 자원봉사 모집', organization: '대구보건대학교' }, 'experience', rules), false);
});
test('미술관 직무는 임기제공무원 제외어와 무관하게 수집하되 일반 미술 직무는 제외한다', () => {
  const posting: JobPosting = {
    title: '임기제공무원(전시 기획 및 운영 분야) 경력경쟁임용시험 공고',
    organization: '대구광역시',
    roleText: '대구시립미술관 전시 기획 및 운영',
    regDate: '2026-10-15',
    deadlineDate: null,
    url: null,
    postingType: 'job',
  };
  assert.equal(passesExclusions(posting, 'job', rules), true);
  assert.equal(passesExclusions({ ...posting, title: '임기제공무원(미술 분야) 경력경쟁임용시험 공고', roleText: '일반 미술 교육' }, 'job', rules), false);
});
test('박물관 키워드가 없는 공고에는 기존 수동·학습 제외어를 적용한다', () => {
  assert.equal(passesExclusions({ ...p, title: '기간제교사 미술 모집', organization: '일반 기관' }, 'job', []), false);
  assert.equal(passesExclusions({ ...p, title: '특수장비검사관 채용', organization: '일반 기관' }, 'job', rules), false);
  assert.equal(passesExclusions({ ...p, title: '장애인 제한 채용', organization: '일반 기관' }, 'job', []), true);
});

test('제목에 학예연구가 있으면 기관 제외어와 무관하게 수집한다', () => {
  const posting = (title: string, organization: string): JobPosting => ({ title, organization, regDate: '2026-12-10', deadlineDate: null, url: null });
  assert.equal(passesExclusions(posting('소방청 연구직공무원(학예연구사) 경력경쟁채용시험 공고', '소방청'), 'job', []), true);
  assert.equal(passesExclusions(posting('2026년 제2회 해양수산부 연구직공무원(기록·학예연구사) 경력경쟁채용시험 공고', '해양수산부'), 'job', []), true);
  // 학예연구가 아닌 같은 기관 공고와 사서직은 그대로 제외한다
  assert.equal(passesExclusions(posting('소방청 임기제공무원(홍보) 경력경쟁채용시험 공고', '소방청'), 'job', []), false);
  assert.equal(passesExclusions(posting('2026년 국립중앙도서관 사서직 공무원 경력경쟁채용시험 공고', '국립중앙도서관'), 'job', []), false);
});

test('기관 유형과 관계없이 학예·전시기획·유물관리 직무는 제외어보다 먼저 수집한다', () => {
  const job = (title: string, organization = '일반 기관', roleText?: string) => passesExclusions({ title, organization, roleText, regDate: '2026-12-30', deadlineDate: null, url: null, postingType: 'job' }, 'job', []);
  assert.equal(job('[김해시] 2027년 제1회 지방임기제공무원(시사편찬/문화유산) 임용시험 공고(27.1.7 목)'), true);
  assert.equal(job('한국장애인문화예술원 채용(계약시설, 대관운영, 공연기획, 전시기획, 일반행정)'), true);
  assert.equal(job('국립경주문화유산연구소 기간제근로자(연구원 가급_고고_사진영상) 채용 공고'), true);
  assert.equal(job('임기제공무원 채용 공고', '일반 기관', '유물관리 및 전시기획'), true);
  // 학예 직무 채용이 아니면 기존 제외어를 그대로 적용한다
  assert.equal(job('[동국대] 2027학년도 1학기 강사(문화유산학/사학 등) 채용 공고'), false);
  assert.equal(job('국립문화유산연구원 공무직 근로자(시설물관리원 다급) 채용 최종합격자 공고'), false);
  assert.equal(job('충청북도역사문화연구원 문화유산돌봄센터(센터장·실장) 채용 공고'), false);
  assert.equal(job('문화재단 공연장 대관 담당 채용'), false);
});
