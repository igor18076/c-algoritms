// Разведка: отчёт проверки, ошибка компиляции, ошибки выполнения, трасса рекурсии.
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:5123';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await page.goto(BASE + '/#/login');
await page.waitForTimeout(700);
await page.locator('#login-joinCode').fill('DEMO123');
await page.locator('#login-fullName').fill('Иванов Иван');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2000);

const api = (path, body) =>
  page.evaluate(async ({ path, body }) => {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, text }; }
  }, { path, body });

// 1) Компиляционная ошибка через check.
const badCode = `public static int LinearSearch(int[] array, int target)
{
    for (int i = 0; i < array.Length; i++)
    {
        if (array[i] = target)
        {
            return i;
        }
    }
    return -1;
}`;
const checkBad = await api('/api/problems/linear-search/check', { code: badCode });
console.log('CHECK BAD:', JSON.stringify(checkBad.data, null, 2).slice(0, 4000));

// 2) Компиляционная ошибка через run.
const runBad = await api('/api/problems/linear-search/run', { code: badCode, inputJson: '[[5,3,1,4],3]', trace: false });
console.log('RUN BAD:', JSON.stringify(runBad.data, null, 2).slice(0, 3000));

// 3) Ошибка выполнения (индекс).
const runtimeErr = `public static int LinearSearch(int[] array, int target)
{
    for (int i = 0; i <= array.Length; i++)
    {
        if (array[i] == target)
        {
            return i;
        }
    }
    return -1;
}`;
const runRt = await api('/api/problems/linear-search/run', { code: runtimeErr, inputJson: '[[5,3,1,4],3]', trace: true });
console.log('RUN RUNTIME:', JSON.stringify({ status: runRt.data.status, msg: runRt.data.statusMessage, exT: runRt.data.exceptionType, exM: runRt.data.exceptionMessage, line: runRt.data.exceptionLine, traceLen: runRt.data.trace?.length }, null, 2));

// 4) Вечный -1 trace.
const wrongCode = `public static int LinearSearch(int[] array, int target)
{
    return -1;
}`;
const runWrong = await api('/api/problems/linear-search/run', { code: wrongCode, inputJson: '[[5,3,1,4],3]', trace: true });
console.log('RUN WRONG TRACE:', JSON.stringify(runWrong.data.trace, null, 1));

// 5) Трасса сортировки слиянием (рекурсия).
const mergeCode = `public static void MergeSort(int[] array)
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
}`;
const runMerge = await api('/api/problems/merge-sort/run', { code: mergeCode, inputJson: '[[5,3,8,1]]', trace: true });
console.log('RUN MERGE:', JSON.stringify({ status: runMerge.data.status, traceLen: runMerge.data.trace?.length, events: runMerge.data.trace?.slice(0, 20).map((e) => `${e.seq}:${e.type}:${e.method}:${e.depth}:${e.name ?? ''}`) }, null, 2));

// 6) QuickSort.
const quickCode = `public static void QuickSort(int[] array)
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
}`;
const runQuick = await api('/api/problems/quick-sort/run', { code: quickCode, inputJson: '[[5,3,8,1,4]]', trace: true });
console.log('RUN QUICK:', JSON.stringify({ status: runQuick.data.status, msg: runQuick.data.statusMessage, traceLen: runQuick.data.trace?.length, vars: [...new Set(runQuick.data.trace?.filter((e) => e.type === 'VariableSet').map((e) => `${e.name}@${e.depth}`))] }, null, 2));

await browser.close();
