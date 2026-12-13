// GET  /api/push                       → chave pública para o aparelho se inscrever
// POST /api/push { acao:'inscrever', membro, subscription }
// POST /api/push { acao:'remover', endpoint }
// POST /api/push { acao:'testar', membro }
import { obter, salvar, excluir } from './_lib.js';
import { chavesVapid, idInscricao, enviarPush } from './_push.js';

const uuid = v => /^[0-9a-f-]{36}$/i.test(v || '');

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ publicKey: (await chavesVapid()).publicKey });
    if (req.method !== 'POST') return res.status(405).json({ erro: 'método não permitido' });
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

    if (b.acao === 'inscrever') {
      const sub = b.subscription;
      if (!uuid(b.membro) || !sub || !/^https:\/\//.test(sub.endpoint || '') || !sub.keys) return res.status(400).json({ erro: 'dados incompletos' });
      if (!await obter('membros', b.membro)) return res.status(404).json({ erro: 'pessoa não encontrada' });
      const id = idInscricao(sub.endpoint);
      await salvar('inscricoes', { id, membro: b.membro, subscription: { endpoint: sub.endpoint, keys: sub.keys },
        aparelho: String(b.aparelho || '').slice(0, 80), created_at: new Date().toISOString() });
      return res.status(200).json({ ok: true, id });
    }
    if (b.acao === 'remover') {
      if (!b.endpoint) return res.status(400).json({ erro: 'dados incompletos' });
      await excluir('inscricoes', [idInscricao(b.endpoint)]);
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'testar') {
      if (!uuid(b.membro)) return res.status(400).json({ erro: 'pessoa inválida' });
      const m = await obter('membros', b.membro);
      const r = await enviarPush(b.membro, { title: `✅ Tudo certo, ${m ? m.nome : ''}!`,
        body: 'Você vai receber aqui, toda manhã entre 6h e 7h, os eventos e as tarefas do dia.', tag: 'teste' });
      return res.status(r.entregues ? 200 : 502).json(r);
    }
    return res.status(400).json({ erro: 'ação inválida' });
  } catch (e) {
    return res.status(500).json({ erro: String(e.message || e) });
  }
}
