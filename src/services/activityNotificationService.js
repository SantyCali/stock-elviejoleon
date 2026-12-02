import { sendActivityBroadcast } from './pushTokenService';

function getActorName(profile, fallback = 'Alguien') {
  return String(profile?.name || profile?.username || fallback).trim() || fallback;
}

async function notifyActivity(title, body, kind) {
  try {
    await sendActivityBroadcast(title, body, kind);
  } catch (error) {
    console.log('No se pudo enviar la notificacion:', error);
  }
}

export function notifyStockLoaded({ profile, providerName }) {
  const actor = getActorName(profile);
  const cleanProviderName = String(providerName || 'un proveedor').trim();

  return notifyActivity(
    'Stock cargado',
    `${actor} ya cargo el stock de ${cleanProviderName} :D`,
    'stock_loaded'
  );
}

export function notifyOrderFinished({ profile, providerName }) {
  const actor = getActorName(profile);
  const cleanProviderName = String(providerName || 'un proveedor').trim();

  return notifyActivity(
    'Pedido terminado',
    `${actor} ya termino el pedido de ${cleanProviderName} :D`,
    'order_done'
  );
}

export function notifyStockEdited({ profile, providerName }) {
  const actor = getActorName(profile);
  const cleanProviderName = String(providerName || 'un proveedor').trim();

  return notifyActivity(
    'Stock editado',
    `${actor} edito el stock de ${cleanProviderName}`,
    'stock_edited'
  );
}
