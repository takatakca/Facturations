'use strict';

// Law 25 rights-request FORM: strict input validation + a script-free FR/EN/ES page.
// NOT wired to any route and storing nothing: the intake channel, the storage
// (append-only migration) and the legal validation of the texts are owner decisions.
// Until then this module must not be exposed, otherwise it would collect personal data
// it cannot keep. It never sends e-mail and never echoes submitted values back as HTML.

const {TYPES}=require('./privacy-rights-request');
const {LANGUAGES}=require('./browser-language');

const MAX_NAME=120;
const MAX_EMAIL=254;
const MAX_MESSAGE=2000;
const EMAIL=/^[^\s@<>"',;:\\]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
const FIELDS=Object.freeze(['type','name','email','message','lang']);
const CTRL=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const COPY={
  fr:{title:'Demande relative à vos renseignements personnels',draft:'Brouillon : texte et canal à valider juridiquement avant toute publication.',
    type:'Type de demande',name:'Nom',email:'Courriel de réponse',message:'Précisions (sans pièce d’identité ni numéro de carte)',submit:'Envoyer la demande',
    types:{ACCESS:'Accès',RECTIFICATION:'Rectification',DELETION:'Suppression',WITHDRAW_CONSENT:'Retrait du consentement',PORTABILITY:'Portabilité',CEASE_DISSEMINATION:'Cessation de diffusion'},
    errors:{type:'Choisissez un type de demande.',name:'Indiquez votre nom.',email:'Indiquez un courriel valide.',message:'Le message est trop long ou invalide.',form:'Demande invalide.'}},
  en:{title:'Request about your personal information',draft:'Draft: text and channel require legal validation before any publication.',
    type:'Request type',name:'Name',email:'Reply e-mail',message:'Details (no ID document or card number)',submit:'Send request',
    types:{ACCESS:'Access',RECTIFICATION:'Rectification',DELETION:'Deletion',WITHDRAW_CONSENT:'Withdraw consent',PORTABILITY:'Portability',CEASE_DISSEMINATION:'Cease dissemination'},
    errors:{type:'Choose a request type.',name:'Enter your name.',email:'Enter a valid e-mail.',message:'The message is too long or invalid.',form:'Invalid request.'}},
  es:{title:'Solicitud sobre sus datos personales',draft:'Borrador: texto y canal requieren validación jurídica antes de cualquier publicación.',
    type:'Tipo de solicitud',name:'Nombre',email:'Correo de respuesta',message:'Detalles (sin documento de identidad ni número de tarjeta)',submit:'Enviar la solicitud',
    types:{ACCESS:'Acceso',RECTIFICATION:'Rectificación',DELETION:'Supresión',WITHDRAW_CONSENT:'Retiro del consentimiento',PORTABILITY:'Portabilidad',CEASE_DISSEMINATION:'Cese de difusión'},
    errors:{type:'Elija un tipo de solicitud.',name:'Indique su nombre.',email:'Indique un correo válido.',message:'El mensaje es demasiado largo o no válido.',form:'Solicitud no válida.'}},
};

function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

function clean(value,max,{multiline=false}={}){
  if(typeof value!=='string') return null;
  const v=value.normalize('NFC').trim();
  if(v.length>max || CTRL.test(v) || (!multiline && /[\r\n]/.test(v))) return null;
  return v;
}

// fields: an object of single string values (e.g. from URLSearchParams with duplicates
// already rejected by the caller). Unknown fields are refused.
function validateRequestForm(fields){
  const errors=[];
  if(!fields || typeof fields!=='object' || Array.isArray(fields)) return {ok:false,errors:['form']};
  if(Object.keys(fields).some(k=>!FIELDS.includes(k))) return {ok:false,errors:['form']};
  const lang=fields.lang;
  if(!LANGUAGES.includes(lang)) errors.push('form');
  if(!TYPES.includes(fields.type)) errors.push('type');
  const name=clean(fields.name,MAX_NAME);
  if(!name) errors.push('name');
  const email=clean(fields.email,MAX_EMAIL);
  if(!email || !EMAIL.test(email) || email.includes('..')) errors.push('email');
  const message=fields.message===undefined||fields.message===''?'':clean(fields.message,MAX_MESSAGE,{multiline:true});
  if(message===null) errors.push('message');
  if(errors.length) return {ok:false,errors};
  return {ok:true,value:Object.freeze({type:fields.type,name,email:email.toLowerCase(),message,lang})};
}

function renderRequestForm(language,{errors=[],action='/privacy/request'}={}){
  if(!LANGUAGES.includes(language)) throw new RangeError('Unsupported language');
  const t=COPY[language];
  const errs=errors.filter(e=>t.errors[e]).map(e=>`<li>${esc(t.errors[e])}</li>`).join('');
  const options=TYPES.map(k=>`<option value="${k}">${esc(t.types[k])}</option>`).join('');
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.title)}</title></head><body><main><h1>${esc(t.title)}</h1><p>${esc(t.draft)}</p>`+
    (errs?`<ul role="alert">${errs}</ul>`:'')+
    `<form method="post" action="${esc(action)}"><input type="hidden" name="lang" value="${language}">`+
    `<label for="type">${esc(t.type)}</label><select id="type" name="type" required>${options}</select>`+
    `<label for="name">${esc(t.name)}</label><input id="name" name="name" maxlength="${MAX_NAME}" autocomplete="name" required>`+
    `<label for="email">${esc(t.email)}</label><input id="email" name="email" type="email" maxlength="${MAX_EMAIL}" autocomplete="email" required>`+
    `<label for="message">${esc(t.message)}</label><textarea id="message" name="message" maxlength="${MAX_MESSAGE}" rows="6"></textarea>`+
    `<button type="submit">${esc(t.submit)}</button></form></main></body></html>`;
}

module.exports={MAX_NAME,MAX_EMAIL,MAX_MESSAGE,validateRequestForm,renderRequestForm};
