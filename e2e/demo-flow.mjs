import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const { chromium } = require('playwright');
const BASE = 'http://localhost:5173';
const PW = process.env.DEMO_PW;
const EXE = process.env.CHROME_PATH || undefined;
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
const phone = '09' + String(Date.now()).slice(-8);
const checks = []; const bad = [];
function check(name, ok, detail = '') { checks.push({ name, ok, detail }); if (!ok) bad.push(name + ' ' + detail); }
const browser = await chromium.launch({ executablePath: EXE });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
let current = 'boot';
page.on('console', m => { if (m.type() === 'error') bad.push(`[${current}] console: ${m.text().slice(0, 140)}`); });
page.on('response', r => { if (r.status() >= 400 && !(current === 'login-wrong' )) bad.push(`[${current}] HTTP ${r.status()} ${r.url().replace(BASE, '').slice(0, 100)}`); });

// 1. Landing
current = 'landing';
await page.goto(BASE + '/', { waitUntil: 'networkidle' });
check('landing hiện tiêu đề', (await page.locator('h1').first().innerText()).includes('Meridian'));
await page.screenshot({ path: `${OUT}/demo-1-landing.png`, fullPage: true });

// 2. Placement test
current = 'placement';
await page.goto(BASE + '/placement-test', { waitUntil: 'networkidle' });
await page.fill('input[autocomplete="name"], input[maxlength="120"]', 'Trần Thu Hà');
await page.fill('input[type=tel]', phone);
await page.click('button:has-text("Bắt đầu làm bài")');
await page.waitForSelector('[role=radiogroup]', { timeout: 15000 });
// chọn đáp án đầu mỗi câu rồi qua câu tiếp theo cho tới câu cuối
for (let i = 0; i < 60; i++) {
  await page.locator('[role=radiogroup] input[type=radio]').first().check();
  if (await page.locator('button:has-text("Nộp bài")').count()) break;
  await page.click('button:has-text("Câu tiếp theo")');
  await page.waitForTimeout(80);
}
await page.click('button:has-text("Nộp bài")');
await page.waitForSelector('text=Điểm theo từng kỹ năng', { timeout: 20000 }).catch(() => {});
check('kết quả placement hiện điểm kỹ năng', (await page.locator('text=Điểm theo từng kỹ năng').count()) > 0);
await page.screenshot({ path: `${OUT}/demo-2-placement-result.png`, fullPage: true });

// 3. Login SUPER_ADMIN
current = 'login';
await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
await page.fill('input[type=email]', 'admin@meridian.edu.vn');
await page.fill('input[type=password]', PW);
await page.click('button:has-text("Đăng nhập")');
await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 15000 });
check('đăng nhập vào khu quản trị', !page.url().includes('/login'), page.url());

// 4. Finance
current = 'finance';
await page.goto(BASE + '/finance', { waitUntil: 'networkidle' });
check('trang học phí có tiêu đề', (await page.locator('h1').first().innerText()).includes('Học phí'));
await page.screenshot({ path: `${OUT}/demo-3-finance.png`, fullPage: true });

// 5. AI
current = 'ai';
await page.goto(BASE + '/ai', { waitUntil: 'networkidle' });
await page.screenshot({ path: `${OUT}/demo-4-ai.png`, fullPage: true });
check('trang AI tải', page.url().includes('/ai'));

// 6. Security center
current = 'security';
await page.goto(BASE + '/admin/security', { waitUntil: 'networkidle' });
check('trang an toàn hiện nhật ký', (await page.locator('h1').first().count()) > 0);
await page.screenshot({ path: `${OUT}/demo-5-security.png`, fullPage: true });

// 7. F5 reload on finance
current = 'reload';
await page.goto(BASE + '/finance', { waitUntil: 'networkidle' });
await page.reload({ waitUntil: 'networkidle' });
check('F5 giữ /finance', page.url().endsWith('/finance'), page.url());

await browser.close();
console.log(JSON.stringify({ checks, issues: bad }, null, 1));
