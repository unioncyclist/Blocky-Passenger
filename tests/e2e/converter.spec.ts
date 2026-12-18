import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';

const fixtures = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures');
const fixture = (name: string) => join(fixtures, name);
const validNames = ['skin-a-classic.png', 'skin-b-legacy.png', 'skin-c-classic.png'];
const validPaths = validNames.map(fixture);

async function waitForChecks(page: Page): Promise<void> {
  await expect(page.locator('.file-status.is-pending')).toHaveCount(0, { timeout: 15_000 });
}

async function screenshotFromTop(page: Page, path: string): Promise<void> {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(120);
  await page.screenshot({ path, fullPage: true });
}

async function openInChinese(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#heroTitle')).toHaveText('让你的皮肤，坐上乘客席。');
  return errors;
}

test('loads the Fluent-themed converter with no errors or third-party requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(`${request.method()} ${request.url()}`));
  const errors = await openInChinese(page);
  await expect(page.locator('#generateButton')).toBeDisabled();
  await expect(page.locator('.queue-empty')).toBeVisible();
  await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(1);
  await screenshotFromTop(page, 'test-results/home-desktop.png');

  for (const request of requests) {
    expect(request.startsWith('GET ')).toBe(true);
    expect(new URL(request.slice(4)).origin).toBe('http://127.0.0.1:4173');
  }
  expect(errors).toEqual([]);
});

test('validates, previews, allocates and downloads the exact light patch', async ({ page }) => {
  const errors = await openInChinese(page);
  await page.locator('#fileInput').setInputFiles(validPaths);
  await waitForChecks(page);
  await expect(page.locator('.file-item')).toHaveCount(3);
  await expect(page.locator('.file-item.is-invalid')).toHaveCount(0);
  await expect(page.locator('#generateButton')).toBeEnabled();
  await expect(page.locator('#poolSummary')).toContainText('3 张不同外观占满 32 个随机槽');
  await expect(page.locator('.pool-item')).toHaveCount(3);
  const probabilities = await page.locator('.pool-prob').allTextContents();
  expect(probabilities.sort()).toEqual(['31.25%', '34.375%', '34.375%']);
  await expect(page.locator('#poolNote')).toBeVisible();
  await expect(page.locator('#previewStage')).toHaveAttribute('data-empty', 'false');
  await expect(page.locator('#previewCanvas')).toBeVisible();
  await page.locator('#previewStage').screenshot({ path: 'test-results/preview-stage.png' });
  const frontView = await page.locator('#previewCanvas').screenshot();
  await page.locator('#previewBack').click();
  const backView = await page.locator('#previewCanvas').screenshot();
  expect(backView.equals(frontView)).toBe(false);
  await page.locator('#previewReset').click();
  await expect(page.locator('#queueCount')).toContainText('3 张可用');

  // Legacy and overlay guidance are both visible in the file list.
  await expect(page.locator('.file-list')).toContainText('旧版 64×32');
  await expect(page.locator('.file-list')).toContainText('基础层之外的多余像素（例如第二层）已忽略');
  await screenshotFromTop(page, 'test-results/three-skins-desktop.png');

  await page.locator('#generateButton').click();
  await expect(page.locator('#resultPanel')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#resultTitle')).toContainText(/BlockyPassenger-Custom-[0-9a-f]{12}\.scs/);
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#downloadLink').click();
  const download = await downloadPromise;
  const suggested = download.suggestedFilename();
  expect(suggested).toMatch(/^BlockyPassenger-Custom-[0-9a-f]{12}\.scs$/);
  const saved = await download.path();
  if (!saved) throw new Error('Download has no path');
  const bytes = readFileSync(saved);
  const entries = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(entries)).toHaveLength(34);
  expect(new TextDecoder().decode(entries['manifest.sii'])).toContain('Blocky Passenger Custom Skins');
  for (let slot = 1; slot <= 32; slot++) {
    const key = `material/blocky/skin_${String(slot).padStart(2, '0')}.dds`;
    expect(entries[key]).toHaveLength(87536);
  }
  await screenshotFromTop(page, 'test-results/generated-desktop.png');
  expect(errors).toEqual([]);
});

test('a duplicate does not receive another slot and one skin means no variation', async ({ page }) => {
  const errors = await openInChinese(page);
  const a = readFileSync(fixture(validNames[0]));
  await page.locator('#fileInput').setInputFiles([
    { name: 'A.png', mimeType: 'image/png', buffer: a },
    { name: 'A-again.png', mimeType: 'image/png', buffer: a },
  ]);
  await waitForChecks(page);
  await expect(page.locator('.file-item')).toHaveCount(2);
  await expect(page.locator('.file-list')).toContainText('已合并');
  await expect(page.locator('.file-list')).toContainText('不重复计入概率');
  await expect(page.locator('.pool-item')).toHaveCount(1);
  await expect(page.locator('.pool-prob')).toHaveText('100%');
  await expect(page.locator('#poolSummary')).toContainText('不会发生皮肤随机变化');
  await expect(page.locator('#generateButton')).toBeEnabled();
  await expect(page.locator('#queueCount')).toContainText('1 张可用');
  expect(errors).toEqual([]);
});

test('blocks errors, removes them, and invalidates an existing download when inputs change', async ({ page }) => {
  const errors = await openInChinese(page);
  await page.locator('#fileInput').setInputFiles([
    fixture(validNames[0]),
    fixture('incomplete-arms.png'),
    fixture('transparent-rejected.png'),
  ]);
  await waitForChecks(page);
  await expect(page.locator('.file-item')).toHaveCount(3);
  await expect(page.locator('.file-item.is-invalid')).toHaveCount(2);
  await expect(page.locator('.file-list')).toContainText('手臂的基础层缺了模型需要使用的纹理像素');
  await expect(page.locator('.file-list')).toContainText('基础层的身体贴图存在透明像素');
  await expect(page.locator('#generateButton')).toBeDisabled();
  await expect(page.locator('#removeInvalidButton')).toBeVisible();
  await expect(page.locator('#buildHint')).toContainText('仍有错误项');
  await page.locator('#removeInvalidButton').click();
  await waitForChecks(page);
  await expect(page.locator('.file-item')).toHaveCount(1);
  await expect(page.locator('#generateButton')).toBeEnabled();

  await page.locator('#generateButton').click();
  await expect(page.locator('#resultPanel')).toBeVisible({ timeout: 20_000 });
  const oldName = await page.locator('#downloadLink').getAttribute('download');
  expect(oldName).toMatch(/\.scs$/);
  await page.locator('.file-remove').click();
  await expect(page.locator('.file-item')).toHaveCount(0);
  await expect(page.locator('#resultPanel')).toBeHidden();
  await expect(page.locator('#downloadLink')).not.toHaveAttribute('download', /./);
  await expect(page.locator('#generateButton')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('shows useful reasons for every rejected fixture', async ({ page }) => {
  const errors = await openInChinese(page);
  await page.locator('#fileInput').setInputFiles([
    fixture('incomplete-arms.png'),
    fixture('wrong-size.png'),
    fixture('corrupt-crc.png'),
    fixture('animated-rejected.png'),
  ]);
  await page.locator('#fileInput').setInputFiles({
    name: 'too-big.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(1024 * 1024 + 1),
  });
  await waitForChecks(page);
  const text = await page.locator('#fileList').textContent();
  expect(text).toContain('手臂的基础层缺了模型需要使用的纹理像素');
  expect(text).toContain('128×128');
  expect(text).toContain('PNG 文件损坏或结构无效');
  expect(text).toContain('动画 PNG');
  expect(text).toContain('超过 1 MiB');
  await expect(page.locator('.file-item.is-invalid')).toHaveCount(5);
  await expect(page.locator('#queueCount')).toContainText('5 张待处理');
  await expect(page.locator('#generateButton')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('switches language and theme, and clears uploaded files on reload while keeping preferences', async ({ page }) => {
  const errors = await openInChinese(page);
  await page.locator('#langToggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#heroTitle')).toHaveText('Give your skins the passenger seat.');
  await expect(page.locator('#langLabel')).toHaveText('中文');
  await expect(page.locator('#generateButton')).toContainText('Build custom patch');
  await expect(page.locator('h1')).toHaveCount(1);
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.waitForTimeout(350);
  await screenshotFromTop(page, 'test-results/home-dark-english.png');
  await page.locator('#fileInput').setInputFiles([validPaths[0]]);
  await waitForChecks(page);
  await expect(page.locator('.file-item')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('#heroTitle')).toHaveText('Give your skins the passenger seat.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.file-item')).toHaveCount(0);
  await expect(page.locator('.queue-empty')).toBeVisible();
  await expect(page.locator('#previewStage')).toHaveAttribute('data-empty', 'true');
  await page.locator('#langToggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  expect(errors).toEqual([]);
});

test('rejects a batch larger than 32 before reading any file', async ({ page }) => {
  const errors = await openInChinese(page);
  const bytes = readFileSync(fixture(validNames[0]));
  const files = Array.from({ length: 33 }, (_, index) => ({
    name: `skin-${index}.png`,
    mimeType: 'image/png',
    buffer: bytes,
  }));
  await page.locator('#fileInput').setInputFiles(files);
  await expect(page.locator('#uploadMessage')).toBeVisible();
  await expect(page.locator('#uploadMessage')).toContainText('33');
  await expect(page.locator('#uploadMessage')).toContainText('32');
  await expect(page.locator('.file-item')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('falls back to the expanded atlas when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    (HTMLCanvasElement.prototype as unknown as { getContext: typeof original }).getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type.startsWith('webgl')) return null;
      return original.call(this, type, ...(args as never[]));
    } as typeof original;
  });
  await openInChinese(page);
  await page.locator('#fileInput').setInputFiles([validPaths[0]]);
  await waitForChecks(page);
  await expect(page.locator('#previewStage')).toHaveAttribute('data-empty', 'false');
  await expect(page.locator('#previewFallback')).toBeVisible();
  await expect(page.locator('#previewCanvas')).toBeHidden();
  await expect(page.locator('#previewNoWebgl')).toBeVisible();
  await expect(page.locator('#generateButton')).toBeEnabled();
  await page.locator('#previewStage').screenshot({ path: 'test-results/preview-fallback.png' });
});

test('accepts one of the real downloaded Slim layouts and labels its arm approximation', async ({ page }) => {
  await openInChinese(page);
  await page.locator('#fileInput').setInputFiles([fixture('skin-d-slim.png')]);
  await waitForChecks(page);
  await expect(page.locator('.file-item.is-invalid')).toHaveCount(0);
  await expect(page.locator('.file-list')).toContainText('Slim 64×64');
  await expect(page.locator('.file-list')).toContainText('纹理横向拉伸');
  await expect(page.locator('.file-list')).toContainText('角色手臂会比原版 Slim 略宽');
  await expect(page.locator('#previewStage')).toHaveAttribute('data-empty', 'false');
  await expect(page.locator('.pool-prob')).toHaveText('100%');
  await expect(page.locator('#generateButton')).toBeEnabled();
});

test('keeps a usable mobile layout and accessible control names', async ({ page }) => {
  await openInChinese(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#fileInput').setInputFiles([validPaths[0]]);
  await waitForChecks(page);
  await expect(page.locator('#generateButton')).toBeEnabled();
  await expect(page.locator('#browseButton')).toBeVisible();
  await expect(page.locator('#themeToggle')).toHaveAttribute('aria-label', /主题/);
  await expect(page.locator('#previewCanvas')).toHaveAttribute('aria-label', /可旋转/);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await screenshotFromTop(page, 'test-results/mobile.png');
});

test('exports the single-skin and three-skin packs for the manual ETS2 acceptance', async ({ page }) => {
  await openInChinese(page);
  rmSync('test-artifacts', { recursive: true, force: true });
  mkdirSync('test-artifacts', { recursive: true });

  async function buildAndSave(paths: string[]): Promise<void> {
    await page.locator('#fileInput').setInputFiles(paths);
    await waitForChecks(page);
    await expect(page.locator('#generateButton')).toBeEnabled();
    await page.locator('#generateButton').click();
    await expect(page.locator('#resultPanel')).toBeVisible({ timeout: 20_000 });
    const pending = page.waitForEvent('download');
    await page.locator('#downloadLink').click();
    const download = await pending;
    await download.saveAs(join('test-artifacts', download.suggestedFilename()));
    await page.locator('#clearButton').click();
    await expect(page.locator('.file-item')).toHaveCount(0);
  }

  await buildAndSave([validPaths[0]]);
  await buildAndSave(validPaths);

  const files = readdirSync('test-artifacts');
  expect(files.filter((name) => name.endsWith('.scs'))).toHaveLength(2);
});
