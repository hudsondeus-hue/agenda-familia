// Roda todo dia de manhã (ver vercel.json) e avisa os eventos do dia por notificação do app (e WhatsApp, se configurado).
// Cada membro recebe os eventos marcados para ele + os eventos da família toda.
import { lerTudo, hojeBR, enviarWhatsApp, espera } from './_lib.js';
import { enviarPush } from './_push.js';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export default async function handler(req, res) {
  // A Vercel envia "Authorization: Bearer <CRON_SECRET>" nas execuções agendadas.
  const segredo = process.env.CRON_SECRET;
  if (segredo && req.headers.authorization !== `Bearer ${segredo}`) {
    return res.status(401).json({ erro: 'não autorizado' });
  }

  try {
    const hoje = (req.query && req.query.data) || hojeBR();
    const tudo = await lerTudo();
    const eventos = tudo.eventos.filter(e => e.data === hoje)
      .sort((x, y) => (x.hora || '').localeCompare(y.hora || ''));
    const membros = tudo.membros.filter(m => m.avisar !== false);
    const amanha = new Date(Date.UTC(...hoje.split('-').map((v, i) => i === 1 ? v - 1 : +v)) + 864e5).toISOString().slice(0, 10);
    const tarefas = (tudo.tarefas || []).filter(t => !t.feito && (t.data === hoje || t.data === amanha))
      .sort((x, y) => x.data.localeCompare(y.data) || (x.hora || '').localeCompare(y.hora || ''));
    const nomePorId = Object.fromEntries(tudo.membros.map(x => [x.id, x.nome]));

    if (!eventos.length && !tarefas.length) return res.status(200).json({ hoje, eventos: 0, enviados: [] });

    const [a, m, d] = hoje.split('-').map(Number);
    const diaSemana = DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];

    const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers['x-forwarded-host'] || req.headers.host;
    const base = dominio ? `https://${dominio}` : '';
    const enviados = [];
    for (const membro of membros) {
      const meus = eventos.filter(e => !e.membros || !e.membros.length || e.membros.includes(membro.id));
      const minhasTarefas = tarefas.filter(t => !t.membros || !t.membros.length || t.membros.includes(membro.id));
      if (!meus.length && !minhasTarefas.length) continue;

      const linkAnexos = item => (item.anexos || []).map(anx => `\n📎 ${anx.nome}` +
        (base ? `: ${base}/api/arquivo?id=${anx.id}&nome=${encodeURIComponent(anx.nome)}&tipo=${encodeURIComponent(anx.tipo)}` : '')).join('');

      const linhas = meus.map(e => {
        const hora = e.hora ? e.hora.slice(0, 5) : 'Dia todo';
        const quem = e.membros && e.membros.length
          ? e.membros.map(id => nomePorId[id]).filter(Boolean).join(', ')
          : 'Família toda';
        let t = `⏰ *${hora}* — *${e.nome}*\n👤 ${quem}`;
        if (e.descricao) t += `\n📝 ${e.descricao}`;
        if (e.local) t += `\n📍 ${/^https?:\/\//.test(e.local) ? e.local : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.local)}`;
        return t + linkAnexos(e);
      });

      const linhasTarefas = minhasTarefas.map(t => {
        const quando = t.data === hoje ? 'HOJE' : 'amanhã';
        const quem = t.membros && t.membros.length ? t.membros.map(id => nomePorId[id]).filter(Boolean).join(', ') : '';
        let x = `📚 *${t.nome}*${t.materia ? ` (${t.materia})` : ''} — entrega ${quando}${t.hora ? ' às ' + t.hora.slice(0, 5) : ''}`;
        if (quem) x += `\n👤 ${quem}`;
        if (t.descricao) x += `\n📝 ${t.descricao}`;
        return x + linkAnexos(t);
      });

      let texto = `Bom dia, ${membro.nome}! ☀️\n` +
        `📅 *Agenda Família de Deus — ${diaSemana}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}*`;
      if (linhas.length) texto += '\n\n' + linhas.join('\n\n');
      if (linhasTarefas.length) texto += '\n\n🎒 *Tarefas escolares*\n\n' + linhasTarefas.join('\n\n');

      // 1) Notificação do próprio app (resumo curto)
      const resumo = [
        ...meus.map(e => `${e.hora ? e.hora.slice(0, 5) : 'Dia todo'} · ${e.nome}`),
        ...minhasTarefas.map(t => `📚 ${t.nome}${t.materia ? ` (${t.materia})` : ''} · entrega ${t.data === hoje ? 'hoje' : 'amanhã'}`)
      ];
      let push = { aparelhos: 0, entregues: 0 };
      try {
        push = await enviarPush(membro.id, {
          title: `Bom dia, ${membro.nome}! ☀️ ${meus.length ? meus.length + ' evento' + (meus.length > 1 ? 's' : '') + ' hoje' : 'Tarefas da escola'}`,
          body: resumo.slice(0, 6).join('\n') + (resumo.length > 6 ? `\n+${resumo.length - 6}…` : ''),
          tag: 'agenda-' + hoje, url: '/'
        });
      } catch (e) { push.erro = String(e.message || e); }

      // 2) WhatsApp pelo CallMeBot, só para quem tem a chave cadastrada
      const zap = membro.telefone && membro.apikey ? await enviarWhatsApp(membro, texto) : null;
      enviados.push({ membro: membro.nome, push, whatsapp: zap });
      if (zap) await espera(1500); // evita bloqueio por excesso de mensagens seguidas
    }

    return res.status(200).json({ hoje, eventos: eventos.length, enviados });
  } catch (e) {
    return res.status(500).json({ erro: String(e.message || e) });
  }
}
