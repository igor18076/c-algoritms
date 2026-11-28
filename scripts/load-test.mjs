// Нагрузочный тест AlgoLab: N одновременных виртуальных пользователей.
// Запуск: node scripts/load-test.mjs [baseUrl] [N]
const BASE = process.argv[2] || 'http://127.0.0.1:5123';
const N = Number(process.argv[3] || 30);

const CODE = "public static int LinearSearch(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}\n";

async function login() {
  const res = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ joinCode: 'DEMO123', fullName: 'LoadUser' }),
  });
  return res.headers.get('set-cookie');
}

async function runOne(cookie, i) {
  const t0 = Date.now();
  let status = 0, result = 'error';
  try {
    const res = await fetch(BASE + '/api/problems/linear-search/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ code: CODE, inputJson: '[[5,3,1,4],3]', trace: false }),
    });
    status = res.status;
    const json = await res.json();
    result = json.status;
  } catch (e) {
    result = 'exception:' + e.message;
  }
  return { latency: Date.now() - t0, status, result };
}

const cookie = await login();
console.log('Авторизация выполнена, cookie получен.');

const start = Date.now();
const results = await Promise.all(Array.from({ length: N }, (_, i) => runOne(cookie, i)));
const total = Date.now() - start;

const ok = results.filter(r => r.status === 200 && r.result === 'Accepted').length;
const lat = results.map(r => r.latency).sort((a, b) => a - b);
const avg = Math.round(lat.reduce((a, b) => a + b, 0) / N);

console.log(JSON.stringify({
  concurrent: N,
  totalMs: total,
  ok,
  failed: N - ok,
  minMs: lat[0],
  medianMs: lat[Math.floor(N / 2)],
  maxMs: lat[N - 1],
  avgMs: avg,
}, null, 2));
