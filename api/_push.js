// Notificações do próprio app (Web Push). As chaves são geradas sozinhas no
// primeiro uso e guardadas no banco — nada para configurar na Vercel.
import webpush from 'web-push';
import { obter, salvar, lerTabela, excluir } from './_lib.js';
import { createHash } from 'node:crypto';

let _chaves = null;
export async function chavesVapid() {
  if (_chaves) return _chaves;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    _chaves = { id: 'vapid', publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else {
    _chaves = await obter('config', 'vapid');
    if (!_chaves) {
      const k = webpush.generateVAPIDKeys();
      _chaves = { id: 'vapid', publicKey: k.publicKey, privateKey: k.privateKey };
      await salvar('config', _chaves);
    }
  }
  const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  webpush.setVapidDetails(dominio ? `https://${dominio}` : 'mailto:agenda@familia.app', _chaves.publicKey, _chaves.privateKey);
  return _chaves;
}

export const idInscricao = endpoint => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);

export async function inscricoesDe(membroId) {
  return (await lerTabela('inscricoes')).filter(s => s.membro === membroId);
}

// Envia para todos os aparelhos da pessoa; apaga inscrições que expiraram
export async function enviarPush(membroId, dados) {
  await chavesVapid();
  const subs = await inscricoesDe(membroId);
  let ok = 0; const mortas = [];
  for (const s of subs) {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(dados), { TTL: 6 * 3600, urgency: 'high' });
      ok++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) mortas.push(s.id);
    }
  }
  if (mortas.length) await excluir('inscricoes', mortas);
  return { aparelhos: subs.length, entregues: ok };
}
