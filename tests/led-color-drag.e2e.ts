import { expect, test } from '@playwright/test';

test('选色器支持键盘移焦确认、只发 input 的浏览器和直接填写', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '动画', exact: true }).click();
  const picker = page.getByLabel('箭头颜色', { exact: true });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('sh-pis-studio-v1')!).arrowColor);
  const preview = (color: string) => picker.evaluate((input: HTMLInputElement, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, color);
  await picker.focus();
  await preview('#5279ac');
  await picker.press('Tab');
  await expect.poll(saved).toBe('#5279ac');
  await preview('#156241');
  await expect.poll(saved).toBe('#156241');
  await picker.fill('#319ccc');
  await expect.poll(saved).toBe('#319ccc');
});

for (const [label, field, finalColor] of [
  ['LED 文字颜色', 'ledTextColor', '#13dbc7'],
  ['箭头颜色', 'arrowColor', '#52edfb'],
] as const) {
  test(`${label}拖动时只预览相关屏幕，确认后保存最后的颜色`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: '动画', exact: true }).click();
    await page.getByLabel('箭头显示方式', { exact: true }).selectOption('steady');
    const picker = page.getByLabel(label, { exact: true });
    await picker.scrollIntoViewIfNeeded();
    const result = await picker.evaluate(async (input: HTMLInputElement, color) => {
      const draws: Record<string, number> = {};
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      const save = Storage.prototype.setItem;
      let writes = 0;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.matches('.preview-card canvas')) {
          const scope = this.canvas.classList[1].replace('canvas-', '');
          draws[scope] = (draws[scope] ?? 0) + 1;
        }
        return clear.apply(this, args);
      };
      Storage.prototype.setItem = function (key, value) {
        if (key === 'sh-pis-studio-v1') writes++;
        return save.call(this, key, value);
      };
      try {
        // Bypass React's value tracker, just like the browser's own color picker.
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        for (let i = 0; i < 60; i++) {
          set.call(input, i === 59 ? color : '#' + (0x200000 + i * 7919).toString(16));
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(resolve => setTimeout(resolve, 4));
        }
        const preview = { ...draws };
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { preview, writes };
      } finally {
        CanvasRenderingContext2D.prototype.clearRect = clear;
        Storage.prototype.setItem = save;
      }
    }, finalColor);
    expect(result.preview.gangway).toBeGreaterThan(0);
    expect(result.preview.gangway).toBeLessThan(30);
    expect(result.preview.overdoor ?? 0).toBe(0);
    expect(result.preview.tv ?? 0).toBe(0);
    if (field === 'arrowColor') expect(result.preview.backToBack ?? 0).toBe(0);
    else expect(result.preview.backToBack).toBe(result.preview.gangway);
    expect(result.writes).toBe(1);
    await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem('sh-pis-studio-v1')!)[key], field)).toBe(finalColor);
    await page.reload();
    await page.getByRole('tab', { name: '动画', exact: true }).click();
    await expect(picker).toHaveValue(finalColor);
  });
}
