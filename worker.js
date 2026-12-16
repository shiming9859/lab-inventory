/**
 * 实验室物品库 · 云同步代理 Worker
 * 部署：Cloudflare 控制台 → Workers & Pages → Create Worker → 粘贴本文件 → Deploy
 * 然后在本 Worker 的 Settings → Variables 里配置：
 *   1. 环境变量 SYNC_CODE  = 自己发明的一串暗号（私密，只存在 Cloudflare 与你设备里）
 *   2. R2 绑定：变量名 BLOB，指向你的 R2 桶（桶访问由绑定完成，无需任何 API 钥匙）
 * 客户端只与本 Worker 通信；公开代码中不含任何秘密。
 */
const OBJECT_KEY = "sync.json.enc";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Sync-Code, X-Base-Rev",
  "Access-Control-Max-Age": "86400",
};

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function readRev(env) {
  const cur = await env.BLOB.get(OBJECT_KEY);
  if (!cur) return null;
  try { return JSON.parse(await cur.text()).rev || 0; } catch (e) { return 0; }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    if (req.headers.get("X-Sync-Code") !== env.SYNC_CODE) return json({ error: "bad code" }, 403);

    if (req.method === "GET") {
      const obj = await env.BLOB.get(OBJECT_KEY);
      if (!obj) return json({ error: "empty" }, 404);
      return new Response(await obj.arrayBuffer(), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (req.method === "PUT") {
      const body = await req.text();
      let incomingRev = 0;
      try { incomingRev = JSON.parse(body).rev || 0; } catch (e) { incomingRev = 0; }
      const base = req.headers.get("X-Base-Rev");
      const curRev = await readRev(env);
      // 乐观并发控制：客户端必须基于它看到过的版本推送，否则 409 让它重拉合并
      if (base !== null) {
        if (curRev === null && base !== "0") return json({ error: "conflict" }, 409);
        if (curRev !== null && String(curRev) !== String(base)) return json({ error: "conflict" }, 409);
      }
      await env.BLOB.put(OBJECT_KEY, body, { httpMetadata: { contentType: "application/json" } });
      return json({ ok: true, rev: incomingRev });
    }

    return json({ error: "method not allowed" }, 405);
  },
};