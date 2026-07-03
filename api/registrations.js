// 신청자 데이터 API — Vercel Serverless Function
// 저장소: Upstash Redis (Vercel Marketplace 연동 시 자동으로 환경변수가 설정됩니다)

const KEY = 'starlight-2026-regs';

function env(name1, name2) {
  return process.env[name1] || process.env[name2] || '';
}

const REDIS_URL = env('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL');
const REDIS_TOKEN = env('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN');
const ADMIN_CODE = process.env.ADMIN_CODE || '0711';

async function redis(command) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error('redis error ' + res.status);
  const data = await res.json();
  return data.result;
}

async function loadRegs() {
  const raw = await redis(['GET', KEY]);
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

async function saveRegs(list) {
  await redis(['SET', KEY, JSON.stringify(list)]);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(500).json({ error: 'storage_not_configured' });
  }

  try {
    // 신청자 수 (누구나) / 전체 명단 (관리자 코드 필요)
    if (req.method === 'GET') {
      const list = await loadRegs();
      const code = req.headers['x-admin-code'];
      if (code) {
        if (code !== ADMIN_CODE) return res.status(401).json({ error: 'bad_code' });
        return res.status(200).json({ count: list.length, list });
      }
      return res.status(200).json({ count: list.length });
    }

    // 신청 등록
    if (req.method === 'POST') {
      const { name, phone, work, note } = req.body || {};
      const n = String(name || '').trim().slice(0, 20);
      const p = String(phone || '').trim().slice(0, 20);
      if (!n || !p) return res.status(400).json({ error: 'missing_fields' });

      const list = await loadRegs();
      if (list.some((r) => r.name === n && r.phone === p)) {
        return res.status(409).json({ error: 'duplicate' });
      }
      list.push({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        name: n,
        phone: p,
        work: String(work || '').trim().slice(0, 40),
        note: String(note || '').trim().slice(0, 120),
        at: new Date().toISOString(),
      });
      await saveRegs(list);
      return res.status(200).json({ ok: true, count: list.length });
    }

    // 신청 삭제 (관리자)
    if (req.method === 'DELETE') {
      const code = req.headers['x-admin-code'];
      if (code !== ADMIN_CODE) return res.status(401).json({ error: 'bad_code' });
      const { id } = req.body || {};
      const list = await loadRegs();
      const next = list.filter((r) => r.id !== id);
      await saveRegs(next);
      return res.status(200).json({ ok: true, count: next.length });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'server_error' });
  }
}
