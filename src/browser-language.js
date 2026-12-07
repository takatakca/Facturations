'use strict';
const LANGUAGES = Object.freeze(['fr','en','es']);
function resolveLanguage(explicit, cookie = '', accept = '') {
  if (explicit !== null && explicit !== undefined) return LANGUAGES.includes(explicit) ? explicit : null;
  const matches = String(cookie).split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-facturations-lang='));
  if (matches.length === 1) {
    const value = matches[0].split('=')[1];
    if (LANGUAGES.includes(value)) return value;
  }
  const choices = String(accept).slice(0,4096).split(',').map((part,index)=>{
    const [tag,...params] = part.trim().split(';');
    const q = params.length ? /^q=(0(?:\.\d{1,3})?|1(?:\.0{1,3})?)$/i.exec(params.join(';').trim()) : null;
    return {lang:tag.toLowerCase().split('-')[0],q:params.length?(q?Number(q[1]):0):1,index};
  }).filter(x=>x.q>0 && LANGUAGES.includes(x.lang)).sort((a,b)=>b.q-a.q||a.index-b.index);
  return choices[0]?.lang || 'fr';
}
function languageCookie(language) {
  if (!LANGUAGES.includes(language)) throw new TypeError('Unsupported language');
  return '__Host-facturations-lang='+language+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000';
}
const LABELS = Object.freeze({ fr: 'Français', en: 'English', es: 'Español' });
// Three-way selector for staff sub-pages; the current language is marked, never a dead link.
function languageNav(path, current, id = null) {
  if (!/^\/internal\/[a-z-]+(?:\/[a-f0-9-]{36}(?:\/[a-z]+)?)?$/.test(path) || (id !== null && !/^[a-f0-9-]{36}$/i.test(id))) throw new TypeError('Invalid path');
  const tail = id ? `&amp;id=${id}` : '';
  return '<span class="langs" role="group" aria-label="Language / Langue / Idioma">' + LANGUAGES.map(code =>
    code === current ? `<span lang="${code}" aria-current="true">${LABELS[code]}</span>`
      : `<a href="${path}?lang=${code}${tail}" lang="${code}">${LABELS[code]}</a>`).join(' · ') + '</span>';
}
// Destinations not translated yet receive FR instead of an unsupported-language 422.
function untranslatedLang(language) { return language === 'es' ? 'fr' : language; }
module.exports = { LANGUAGES, resolveLanguage, languageCookie, languageNav, untranslatedLang };
