// Генерация скриншотов визуализации на финальной сборке.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5123';
const OUT = '../docs/screenshots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
await ctx.addInitScript(() => {
  try { localStorage.setItem('algolab.onboarding', JSON.stringify({ student: true, teacher: true })); } catch { /* ignore */ }
});
const page = await ctx.newPage();
const logs = [];
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));

const api = (path, body) => page.evaluate(async ({ path, body }) => {
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
}, { path, body });

const codes = {
  bubble: `public static void BubbleSort(int[] array)
{
    int n = array.Length;
    for (int i = 0; i < n - 1; i++)
    {
        for (int j = 0; j < n - 1 - i; j++)
        {
            if (array[j] > array[j + 1])
            {
                int t = array[j];
                array[j] = array[j + 1];
                array[j + 1] = t;
            }
        }
    }
}`,
  merge: `public static void MergeSort(int[] array)
{
    if (array.Length <= 1) return;
    Sort(array, 0, array.Length - 1);
}
private static void Sort(int[] a, int left, int right)
{
    if (left >= right) return;
    int mid = (left + right) / 2;
    Sort(a, left, mid);
    Sort(a, mid + 1, right);
    Merge(a, left, mid, right);
}
private static void Merge(int[] a, int left, int mid, int right)
{
    int[] tmp = new int[right - left + 1];
    int i = left;
    int j = mid + 1;
    int k = 0;
    while (i <= mid && j <= right)
    {
        if (a[i] <= a[j])
        {
            tmp[k] = a[i];
            i++;
        }
        else
        {
            tmp[k] = a[j];
            j++;
        }
        k++;
    }
    while (i <= mid) { tmp[k] = a[i]; i++; k++; }
    while (j <= right) { tmp[k] = a[j]; j++; k++; }
    for (int t = 0; t < tmp.Length; t++)
    {
        a[left + t] = tmp[t];
    }
}`,
  quick: `public static void QuickSort(int[] array)
{
    if (array.Length <= 1) return;
    Sort(array, 0, array.Length - 1);
}
private static void Sort(int[] a, int low, int high)
{
    if (low < high)
    {
        int p = Partition(a, low, high);
        Sort(a, low, p - 1);
        Sort(a, p + 1, high);
    }
}
private static int Partition(int[] a, int low, int high)
{
    int pivot = a[high];
    int i = low - 1;
    for (int j = low; j < high; j++)
    {
        if (a[j] <= pivot)
        {
            i++;
            int t = a[i];
            a[i] = a[j];
            a[j] = t;
        }
    }
    int t2 = a[i + 1];
    a[i + 1] = a[high];
    a[high] = t2;
    return i + 1;
}`,
  wrong: `public static int LinearSearch(int[] array, int target)
{
    return -1;
}`,
};

await page.goto(BASE + '/#/login');
await page.waitForTimeout(900);
await page.locator('#login-joinCode').fill('DEMO123');
await page.locator('#login-fullName').fill('Иванов Иван');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2400);
await page.locator('.onboard-tip__close').click().catch(() => {});

async function open(slug, code) {
  await api(`/api/problems/${slug}/save`, { code });
  await page.evaluate((s) => { window.location.hash = `#/student/${s}`; }, slug);
  await page.waitForTimeout(2400);
}
async function visualize() {
  await page.locator('.action-btn', { hasText: 'Визуализация' }).click();
  await page.waitForTimeout(4500);
}
async function seek(fraction) {
  await page.locator('.player__slider').evaluate((el, f) => {
    el.value = String(Math.round(Number(el.max) * f));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, fraction);
  await page.waitForTimeout(800);
}

// Сортировка пузырьком — анимированные столбцы.
await open('bubble-sort', codes.bubble);
await visualize();
await seek(0.55);
await page.screenshot({ path: `${OUT}/viz-bubble-sort.png` });

// Слияние — дерево вызовов.
await open('merge-sort', codes.merge);
await visualize();
await seek(0.25);
await page.locator('.viz-tab', { hasText: 'Вызовы' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/viz-merge-tree.png` });
await page.locator('.viz-tab', { hasText: 'Массив' }).click();
await page.waitForTimeout(500);
await seek(0.5);
await page.screenshot({ path: `${OUT}/viz-merge-bars.png` });

// Быстрая сортировка — дерево вызовов.
await open('quick-sort', codes.quick);
await visualize();
await seek(0.4);
await page.locator('.viz-tab', { hasText: 'Вызовы' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/viz-quick-tree.png` });

// Заведомо неверное решение — визуализация отражает фактическую трассу.
await open('linear-search', codes.wrong);
await visualize();
await seek(1);
await page.screenshot({ path: `${OUT}/viz-wrong-solution.png` });

// Пустой массив.
await page.locator('.editor-subbar button', { hasText: 'Данные' }).click();
await page.waitForTimeout(400);
await page.locator('.modal textarea').fill('[[],5]');
await page.locator('.modal__footer button', { hasText: 'Применить' }).click();
await page.waitForTimeout(600);
await visualize();
await page.screenshot({ path: `${OUT}/viz-empty-array.png` });

console.log('CONSOLE ERRORS:', JSON.stringify(logs));
console.log('PAGE ERRORS:', JSON.stringify(errors));
await browser.close();
