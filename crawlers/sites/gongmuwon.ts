// 국가공무원 채용시스템(gongmuwon.gosi.kr) 경력경쟁채용 공고
// 국가유산청·국립중앙박물관 등의 경력채용은 기관 자체 게시판과 나라일터에도 실리므로 이 소스는 교차검증용이다.
// 겹치는 공고는 secondary-sources.ts가 빼고 secondaryDuplicates에 남기며, 다른 곳에서 빠진 공고만 목록에 더해진다.
// 전 부처 공고가 섞여 있어 관련 기관(TARGET_ORG) 공고와, 다른 기관이라도 제목이 학예·유산 직무인 공고만 남긴다.
import type { Page } from 'playwright';
import type { JobPosting, SiteConfig } from '../types';
import { truncate } from '../base';
import { submitList } from '../navigation.js';
import { PartialCrawlError } from '../partial-crawl.js';
import { periodFields } from '../schedule.js';

export const config: SiteConfig = {
  id: 'gongmuwon',
  name: '국가공무원 채용시스템(경력채용)',
  url: 'https://gongmuwon.gosi.kr/crrut/RpaApTestPbancLst.do',
};

const MAX_PAGES = 5;
const LOOKBACK_DAYS = 31;
// 2024-05~2026-12 목록 164건을 검토해 정한 기관(2026-12-16). 경찰·해경·우정 등은 관련 직무가 없어 제외
const TARGET_ORG = /국가유산청|한국전통문화대학교|박물관|미술관|국립중앙도서관/;
const TARGET_TITLE = /학예|문화유산|문화재|박물관|미술관/;

export interface GongmuwonRow { id: string; title: string; org: string; period: string; posted: string; }

/** 목록의 두 자리 연도 표기("26.12.22.(화)~ 26.12.24.(목)")를 네 자리로 바꾼다. */
export function fullYear(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\([일월화수목금토]\)/g, '')
    .replace(/(?<!\d)(\d{2})\.(\d{2})\.(\d{2})\.?/g, '20$1-$2-$3').trim();
}

export function isTarget(row: Pick<GongmuwonRow, 'org' | 'title'>): boolean {
  return TARGET_ORG.test(row.org) || TARGET_TITLE.test(row.title);
}

export function toPosting(row: GongmuwonRow): JobPosting {
  return {
    title: truncate(row.title),
    organization: row.org,
    regDate: fullYear(row.posted).match(/\d{4}-\d{2}-\d{2}/)?.[0] || '',
    url: `https://gongmuwon.gosi.kr/crrut/RpaApTestPbancDtl.do?rcrutNtId=${row.id}`,
    postingId: row.id,
    ...periodFields(fullYear(row.period)),
  } as JobPosting;
}

async function readRows(page: Page): Promise<GongmuwonRow[]> {
  // 브라우저로 넘기는 함수 안에 이름 붙은 함수를 두면 tsx 변환(__name) 때문에 실패하므로 선택자 배열을 펼쳐 읽는다
  const cells = await page.$$eval('ul.tbody[id^="addNtc_"]', (rows, selectors) => rows.map(row =>
    [row.id.replace('addNtc_', ''), ...selectors.map(s => (row.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim())]),
  ['li.subj a', 'li.logo', 'li[data-title="원서접수기간"]', 'li[data-title="게시일"]']);
  return cells.map(([id, title, org, period, posted]) => ({ id, title, org, period, posted })).filter(row => row.id && row.title);
}

export async function scrape(page: Page): Promise<JobPosting[]> {
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
  const found = new Map<string, JobPosting>();
  for (let pageNum = 1; pageNum <= MAX_PAGES; pageNum++) {
    try {
      if (pageNum > 1) {
        const link = page.locator(`.pagination a[onclick*="fn_goPage(${pageNum})"]`).first();
        if (!await link.count()) break;
        await submitList(page, () => link.click(), '.tbody');
      }
      const rows = await readRows(page);
      if (!rows.length) throw new Error('목록 행을 찾지 못함');
      const postings = rows.map(toPosting);
      rows.forEach((row, i) => { if (isTarget(row)) found.set(row.id, postings[i]); });
      const oldest = postings.map(p => p.regDate).filter(Boolean).sort()[0];
      if (oldest && oldest < cutoff) break;
    } catch (error) {
      throw new PartialCrawlError(`국가공무원 채용시스템 ${pageNum}페이지 수집 실패: ${error instanceof Error ? error.message.split('\n')[0] : error}`, [...found.values()]);
    }
  }
  return [...found.values()];
}
