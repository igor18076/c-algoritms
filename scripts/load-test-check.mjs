// Нагрузочный тест: одновременная ОТПРАВКА РЕШЕНИЙ (check) N студентами.
const BASE = process.argv[2] || 'http://127.0.0.1:8080';
const N = Number(process.argv[3] || 30);
const CODE = "public static int LinearSearch(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}\n";

async function login() {
  const res = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ joinCode: 'DEMO123', fullName: 'CheckUser' }),
  });
  return res.headers.get('set-cookie');
}

async function checkOne(cookie) {
  const t0 = Date.now();
  let status = 0, result = 'error', passed = -1;
  try {
    const res = await fetch(BASE + '/api/problems/linear-search/check', {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ code: CODE }),
    });
    status = res.status;
    const json = await res.json();
    result = json.status; passed = json.passedCount;
  } catch (e) { result = 'exception:' + e.message; }
  return { latency: Date.now() - t0, status, result, passed };
}

const cookie = await login();
console.log('Авторизация выполнена.');
const start = Date.now();
const results = await Promise.all(Array.from({ length: N }, () => checkOne(cookie)));
const total = Date.now() - start;

const ok = results.filter(r => r.status === 200 && r.result === 'Accepted').length;
const lat = results.map(r => r.latency).sort((a, b) => a - b);
console.log(JSON.stringify({
  concurrent: N,
  totalMs: total,
  ok,
  failed: N - ok,
  minMs: lat[0],
  medianMs: lat[Math.floor(N / 2)],
  maxMs: lat[N - 1],
  avgMs: Math.round(lat.reduce((a, b) => a + b, 0) / N),
  avgPassedTests: Math.round(results.filter(r => r.passed > 0).reduce((a, r) => a + r.passed, 0) / N),
}, null, 2));
