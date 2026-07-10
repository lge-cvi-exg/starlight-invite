// 별빛 밸런스 게임 API — Vercel Serverless Function
// 저장소: Upstash Redis (별빛 쉼표 신청 페이지와 동일한 환경변수 사용)

const KEY = 'starlight-2026-game';

function env(name1, name2) {
  return process.env[name1] || process.env[name2] || '';
}

const REDIS_URL = env('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL');
const REDIS_TOKEN = env('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN');
const ADMIN_CODE = process.env.ADMIN_CODE || '0711';

const NUM_QUESTIONS = 10;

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

function emptyState() {
  return { votes: {}, thanks: [] };
}

async function loadState() {
  const raw = await redis(['GET', KEY]);
  if (!raw) return emptyState();
  try {
    const s = JSON.parse(raw);
    if (!s.votes) s.votes = {};
    if (!s.thanks) s.thanks = [];
    return s;
  } catch {
    return emptyState();
  }
}

async function saveState(state) {
  await redis(['SET', KEY, JSON.stringify(state)]);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(500).json({ error: 'storage_not_configured' });
  }

  try {
    // 현재 상태 조회 (모든 참가자) — 이름 공개는 게임의 의도된 기능
    if (req.method === 'GET') {
      const state = await loadState();
      return res.status(200).json(state);
    }

    if (req.method === 'POST') {
      const { action } = req.body || {};

      // 투표 (같은 이름이 다시 고르면 덮어쓰기)
      if (action === 'vote') {
        const { name, q, choice } = req.body || {};
        const n = String(name || '').trim().slice(0, 12);
        const qi = Number(q);
        if (!n || !Number.isInteger(qi) || qi < 0 || qi >= NUM_QUESTIONS) {
          return res.status(400).json({ error: 'bad_request' });
        }
        if (choice !== 'A' && choice !== 'B') {
          return res.status(400).json({ error: 'bad_request' });
        }
        const state = await loadState();
        if (!state.votes[qi]) state.votes[qi] = {};
        state.votes[qi][n] = choice;
        await saveState(state);
        return res.status(200).json({ ok: true, votes: state.votes[qi] });
      }

      // 감사 한 줄 등록
      if (action === 'thanks') {
        const { name, text } = req.body || {};
        const n = String(name || '').trim().slice(0, 12);
        const t = String(text || '').trim().slice(0, 100);
        if (!n || !t) return res.status(400).json({ error: 'missing_fields' });
        const state = await loadState();
        // 같은 사람이 다시 쓰면 기존 것을 교체
        state.thanks = state.thanks.filter((x) => x.name !== n);
        state.thanks.push({
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
          name: n,
          text: t,
          at: new Date().toISOString(),
        });
        await saveState(state);
        return res.status(200).json({ ok: true, thanks: state.thanks });
      }

      return res.status(400).json({ error: 'bad_request' });
    }

    // 게임 데이터 전체 초기화 (관리자)
    if (req.method === 'DELETE') {
      const code = req.headers['x-admin-code'];
      if (code !== ADMIN_CODE) return res.status(401).json({ error: 'bad_code' });
      await saveState(emptyState());
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'server_error' });
  }
}
