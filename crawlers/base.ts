import { chromium, type Page, type Browser } from 'playwright';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import type { SiteConfig, CrawlResult, JobPosting, SiteScraper } from './types.js';
import { enrichPosting } from './opportunity.js';
import { enrichDetailDates } from './detail-dates.js';
import { matchesRule, validateRules } from '../web/exclusions.js';
import { PartialCrawlError } from './partial-crawl.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
// Invalid data fails loudly before crawling; never silently disable the user's rules.
const LEARNED_RULES = validateRules(JSON.parse(readFileSync(join(rootDir, 'data', 'learned-exclusions.json'), 'utf-8'))).rules;

function loadKeywords(filename: string): string[] {
  const content = readFileSync(join(rootDir, filename), 'utf-8');
  return content.split('\n').map(l => l.trim()).filter(Boolean);
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch({ headless: true });
}

export async function crawlSite(
  browser: Browser,
  config: SiteConfig,
  scraper: SiteScraper,
  timeoutMs = 30000,
  siteTimeoutMs = 90000
): Promise<CrawlResult> {
  let activeContext: import('playwright').BrowserContext | undefined;
  let collected: JobPosting[] = [];
  const run = async (): Promise<CrawlResult> => {
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      locale: 'ko-KR',
    });
    activeContext = context;
    const page = await context.newPage();

    try {
      // goto 실패 시 최대 2회 재시도 (ERR_CONNECTION_RESET 등 일시적 오류 대비)
      let lastError: Error | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (attempt > 0) await page.waitForTimeout(2000 * attempt);
          await page.goto(config.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
          lastError = null;
          break;
        } catch (e: any) {
          lastError = e;
          if (attempt < 2) console.log(`  ⚠️ [${config.id}] 연결 실패, 재시도 ${attempt + 1}/2...`);
        }
      }
      if (lastError) throw lastError;

      await page.waitForTimeout(2000);
      let collectionError: string | undefined;
      try { collected = await scraper(page, config); }
      catch (error) {
        if (!(error instanceof PartialCrawlError)) throw error;
        collected = error.postings; collectionError = error.message;
      }
      collected = collected.filter(p => passesExclusions(p, config.type || 'job'));
      const postings = await enrichDetailDates(page, collected);
      return {
        site: config,
        postings: filterJobPostings(postings, config.id, !!collectionError),
        crawledAt: new Date().toISOString(),
        error: collectionError,
        warnings: postings.some(p => p.detailWarning) ? [`${postings.filter(p => p.detailWarning).length}건 상세 접수기간 미확인`] : [],
      };
    } catch (error: any) {
      return {
        site: config,
        postings: filterJobPostings(collected, config.id, true),
        crawledAt: new Date().toISOString(),
        error: error?.message || 'Unknown error',
      };
    } finally {
      await context.close();
    }
  };

  // 사이트당 최대 실행 시간 제한
  let timer: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<CrawlResult>((_, reject) =>
    timer = setTimeout(() => reject(new Error(`사이트 타임아웃 (${siteTimeoutMs / 1000}초 초과)`)), siteTimeoutMs)
  );

  return Promise.race([run(), timeoutPromise]).catch((err: any) => ({
    site: config,
    postings: filterJobPostings(collected, config.id, true),
    crawledAt: new Date().toISOString(),
    error: err?.message || 'Unknown error',
  })).finally(async () => { clearTimeout(timer); await activeContext?.close().catch(() => {}); });
}

/** 날짜 문자열을 YYYY-MM-DD 형식으로 정규화 */
export function normalizeDate(raw: string): string {
  const cleaned = raw.replace(/\s/g, '').replace(/\./g, '-').replace(/\/$/, '').replace(/-$/, '');
  // YYYY-MM-DD
  const m1 = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m1) return `${m1[1]}-${m1[2].padStart(2, '0')}-${m1[3].padStart(2, '0')}`;
  // YY-MM-DD
  const m2 = cleaned.match(/^(\d{2})-(\d{1,2})-(\d{1,2})/);
  if (m2) return `20${m2[1]}-${m2[2].padStart(2, '0')}-${m2[3].padStart(2, '0')}`;
  return raw.trim();
}

/** 텍스트에서 날짜 추출 */
export function extractDates(text: string): string[] {
  const regex = /(20\d{2}|\d{2})[-./년]\s*(0?[1-9]|1[0-2])[-./월]\s*(0?[1-9]|[12]\d|3[01])일?/g;
  const dates: string[] = [];
  let match;
  while ((match = regex.exec(text)) !== null) {
    let year = parseInt(match[1], 10);
    if (year < 100) year += 2000;
    const month = match[2].padStart(2, '0');
    const day = match[3].padStart(2, '0');
    dates.push(`${year}-${month}-${day}`);
  }
  return dates;
}

/** 상세 URL에서 공고를 식별하는 파라미터만 남기기 (목록 페이지·정렬·검색 상태가 붙으면 같은 공고의 ID가 달라짐) */
export function keepQuery(url: string, keys: string[]): string {
  const u = new URL(url);
  const kept = new URLSearchParams();
  for (const key of keys) { const v = u.searchParams.get(key); if (v !== null) kept.set(key, v); }
  u.search = kept.toString();
  return u.toString();
}

/** 텍스트를 최대 길이로 잘라내기 */
export function truncate(text: string, maxLen = 80): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLen ? cleaned.substring(0, maxLen) + '...' : cleaned;
}

/** 채용과 무관한 노이즈 키워드 (noise-keywords.txt에서 로드) */
export const NOISE_KEYWORDS = loadKeywords('noise-keywords.txt');

function containsNoiseKeyword(value: string, keyword: string): boolean {
  const normalized = value.normalize('NFKC').toLowerCase();
  const normalizedKeyword = keyword.normalize('NFKC').toLowerCase();
  return normalized.includes(normalizedKeyword);
}

/** 노이즈 키워드가 포함된 공고를 필터링 (제목 기준) */
export function isJobPosting(title: string): boolean {
  return !NOISE_KEYWORDS.some(kw => containsNoiseKeyword(title, kw));
}

/** 기관명에 노이즈 키워드가 포함되어 있는지 확인 */
export function isNoiseOrganization(org: string): boolean {
  return NOISE_KEYWORDS.some(kw => containsNoiseKeyword(org, kw));
}

/** 기관 유형과 관계없이 반드시 수집하는 학예 직무(2027-01-01 사용자 지시): 학예·전시기획·유물/소장품 관리·문화유산·고고 조사 */
const CURATORIAL_DUTY = /학예|큐레이터|레지스트라|전시\s*(?:및\s*\S+\s*)?(?:프로그램\s*)?기획|유물|소장품|수장고|고고|발굴\s*조사|문화유산|국가유산|문화재(?!단)|보존\s*(?:처리|과학)/;
// 같은 낱말이 있어도 학예 직무 채용이 아닌 공고(강의, 전형 결과, 시설 직무 등)는 사용자가 정한 제외어를 그대로 적용한다
const NOT_CURATORIAL = /강사|교수|교원|교사|합격|발표|결과|예정자|해설|임원|이사|위촉|휴관|입찰|용역|청원경찰|미화|청소|시설물|조리|운전|경비/;
const HEAD_ONLY = /(?:센터|실|본부|관|팀|단)장/;
export function isCuratorialDuty(posting: Pick<JobPosting, 'title' | 'roleText'>): boolean {
  const title = (posting.title || '').normalize('NFKC');
  if (NOT_CURATORIAL.test(title) || (HEAD_ONLY.test(title) && !title.includes(','))) return false;
  return CURATORIAL_DUTY.test(`${title} ${(posting.roleText || '').normalize('NFKC')}`);
}

/** 박물관·미술관·뮤지엄과 제목의 학예연구 예외를 먼저 적용한 뒤 수동 제외어와 학습 제목 규칙을 평가한다. */
export function passesExclusions(posting: JobPosting, postingType = posting.postingType || 'job', learnedRules = LEARNED_RULES): boolean {
  // 박물관 채용·경험은 사용자가 명시적으로 수집 대상으로 지정했으므로
  // 제목 또는 기관명에 박물관/미술관/뮤지엄(뮤지움)이 있으면 수동/학습 제외어보다 우선한다.
  // 일반 "미술" 직무를 되살리지 않도록 미술관 명칭에만 좁게 적용한다.
  const isMuseumOpportunity = /박물관|미술관|뮤지[엄움]/.test([
    posting.title, posting.organization, posting.status, posting.roleText,
    posting.summary, posting.eligibilityText, posting.programPeriodText,
    ...(posting.informationLinks || []).map(link => link.label),
  ].filter(Boolean).join(' ')
    .normalize('NFKC'));
  if (isMuseumOpportunity) return true;
  // 학예연구사·학예연구관·학예연구직은 어느 기관이든 목표 직무다(2026-12-16 사용자 지시, 예: 소방청 학예연구사).
  // 본문에 스친 언급으로 넓어지지 않도록 제목만 본다. 합격자 발표 같은 후속 공지는 이후 관련성 판정에서 숨는다.
  if (/학예\s*연구/.test((posting.title || '').normalize('NFKC'))) return true;

  if (postingType === 'job' && isCuratorialDuty(posting)) return true;

  return isJobPosting(posting.title) && !isNoiseOrganization(posting.organization)
    && !matchesRule({ ...posting, postingType }, learnedRules);
}

/** 등록일이 1개월 이내인지 확인 (YYYY-MM-DD 형식 기준, 파싱 불가 시 true 반환) */
export function isWithinOneMonth(regDate: string): boolean {
  const match = regDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return true; // 날짜 파싱 불가 → 유지
  const postDate = new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]));
  const oneMonthAgo = new Date();
  oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
  return postDate >= oneMonthAgo;
}

/** 제외 키워드와 명시적 마감 상태를 적용해 현재 공고 목록 구성 */
export function filterJobPostings(postings: JobPosting[], siteId = 'unknown', includeClosed = false): JobPosting[] {
  return postings
    // 사용자가 관리하는 제외 목록을 최우선 관문으로 적용하되, 박물관 명칭이 있는
    // 항목은 명시적인 수집 대상으로서 이 제외 관문을 우회한다.
    .filter(p => passesExclusions(p))
    .map(p => enrichPosting(p, siteId))
    // 명시적으로 마감된 항목만 현재 목록에서 제외한다. 오래됐지만 모집 중인 공고와
    // 마감일 미상 공고는 상태값으로 구분해 보존한다.
    // Partial runs retain closure evidence so fallback cannot revive a known closed ID.
    .filter(p => includeClosed || p.lifecycleStatus !== 'closed');
}
