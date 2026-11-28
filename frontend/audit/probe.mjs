// Разведка API: список задач, детали, трассы для эталонных решений.
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:5123';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
page.on('console', (m) => console.log('CONSOLE', m.type(), m.text()));
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));

await page.goto(BASE + '/#/login');
await page.waitForTimeout(800);
await page.locator('#login-joinCode').fill('DEMO123');
await page.locator('#login-fullName').fill('Иванов Иван');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2500);

const api = async (path, body) => {
  return await page.evaluate(async ({ path, body }) => {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  }, { path, body });
};

const problems = await api('/api/problems');
console.log('PROBLEMS:', JSON.stringify(problems.data.map((p) => ({ slug: p.slug, title: p.title, status: p.status, cat: p.category })), null, 2));

const detail = await api('/api/problems/linear-search');
console.log('DETAIL linear-search:', JSON.stringify(detail.data, null, 2).slice(0, 3000));

// Трасса линейного поиска (правильное решение).
const codeLinear = `public static int LinearSearch(int[] array, int target)
{
    for (int i = 0; i < array.Length; i++)
    {
        if (array[i] == target)
        {
            return i;
        }
    }
    return -1;
}`;
const runLinear = await api('/api/problems/linear-search/run', { code: codeLinear, inputJson: '[[5,3,1,4],3]', trace: true });
console.log('RUN linear trace count:', runLinear.data.trace?.length, 'status:', runLinear.data.status);
console.log('TRACE linear first 30:', JSON.stringify(runLinear.data.trace?.slice(0, 30), null, 1));

// Бинарный поиск.
const codeBin = `public static int BinarySearch(int[] array, int target)
{
    int low = 0;
    int high = array.Length - 1;
    int result = -1;
    while (low <= high)
    {
        int mid = low + (high - low) / 2;
        if (array[mid] == target)
        {
            result = mid;
            high = mid - 1;
        }
        else if (array[mid] < target)
        {
            low = mid + 1;
        }
        else
        {
            high = mid - 1;
        }
    }
    return result;
}`;
const runBin = await api('/api/problems/binary-search/run', { code: codeBin, inputJson: '[[1,2,2,2,3,4],2]', trace: true });
console.log('RUN binary trace count:', runBin.data.trace?.length, 'status:', runBin.data.status);
console.log('TRACE binary:', JSON.stringify(runBin.data.trace?.slice(0, 60), null, 1));

// Пузырьковая сортировка.
const codeBubble = `public static void BubbleSort(int[] array)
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
}`;
const runBubble = await api('/api/problems/bubble-sort/run', { code: codeBubble, inputJson: '[[5,3,8,1]]', trace: true });
console.log('RUN bubble trace count:', runBubble.data.trace?.length, 'status:', runBubble.data.status);
console.log('TRACE bubble:', JSON.stringify(runBubble.data.trace?.slice(0, 40), null, 1));

// Проверка отчёта.
const check = await api('/api/problems/linear-search/check', { code: codeLinear });
console.log('CHECK linear:', JSON.stringify({ status: check.data.status, passed: check.data.passedCount, total: check.data.totalCount, score: check.data.score, diags: check.data.compile?.diagnostics?.length, tests: check.data.tests?.slice(0, 3) }, null, 2));

await browser.close();
