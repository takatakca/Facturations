'use strict';
const { resolveLanguage } = require('./browser-language');
const { optionalConsent, consentCookie } = require('./privacy-consent');
const COPY = {
 fr: ['Confidentialité et témoins','Les témoins nécessaires servent à la sécurité et à la langue. Aucun outil de suivi facultatif n’est chargé.','Autoriser les témoins facultatifs','Refuser','Retirer le consentement','Préférence facultative autorisée','Préférence facultative refusée','Responsable : Pierre Lévesque. La politique complète et les coordonnées publiques restent à valider.'],
 en: ['Privacy and cookies','Necessary cookies support security and language. No optional tracking tools are loaded.','Allow optional cookies','Decline','Withdraw consent','Optional preference allowed','Optional preference denied','Privacy officer: Pierre Lévesque. The full policy and public contact details are pending validation.'],
 es: ['Privacidad y cookies','Las cookies necesarias sirven para la seguridad y el idioma. No se cargan herramientas de seguimiento opcionales.','Permitir cookies opcionales','Rechazar','Retirar consentimiento','Preferencia opcional permitida','Preferencia opcional rechazada','Responsable: Pierre Lévesque. La política completa y los datos de contacto públicos están pendientes de validación.']
};
function handlePrivacy(request,response,url,origin) {
  if (url.pathname !== '/privacy/preferences') return false;
  const headers = {'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
  function reply(status,extra={},body='') { response.writeHead(status,{...headers,...extra}); response.end(body); return true; }
  if (!origin || !origin.startsWith('https://')) return reply(404);
  const language = resolveLanguage(url.searchParams.get('lang'),request.headers.cookie,request.headers['accept-language']);
  if (!language || url.searchParams.getAll('lang').length > 1 || [...url.searchParams.keys()].some(k=>!['lang','choice'].includes(k))) return reply(422);
  if (request.method === 'POST') {
    if (request.headers.origin !== origin || (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) return reply(403);
    const choice = url.searchParams.get('choice');
    if (url.searchParams.getAll('choice').length !== 1 || !['allow','deny','withdraw'].includes(choice)) return reply(422);
    return reply(303,{'Set-Cookie':consentCookie(choice),Location:'/privacy/preferences?lang='+language});
  }
  if (request.method !== 'GET') return reply(405,{Allow:'GET, POST'});
  if (url.searchParams.has('choice')) return reply(422);
  const t=COPY[language];
  const forms=['allow','deny','withdraw'].map((choice,i)=>'<form method="post" action="/privacy/preferences?lang='+language+'&amp;choice='+choice+'"><button type="submit">'+t[i+2]+'</button></form>').join('');
  return reply(200,{'Content-Type':'text/html; charset=utf-8'},'<!doctype html><html lang="'+language+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+t[0]+'</title></head><body><main><nav aria-label="Language"><a href="?lang=fr">FR</a> · <a href="?lang=en">EN</a> · <a href="?lang=es">ES</a></nav><h1>'+t[0]+'</h1><p>'+t[1]+'</p><p>'+t[optionalConsent(request.headers.cookie)?5:6]+'</p>'+forms+'<p>'+t[7]+'</p><a href="/internal/login?lang='+language+'">GROUPE TAKATAK</a></main></body></html>');
}

module.exports={handlePrivacy};
