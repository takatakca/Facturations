'use strict';
// Discreet, script-free help bubble (<details>) for staff pages. FR/EN/ES.
// No contact address is invented: it points to the account's own administrator
// and to the privacy page. Fixed in a corner, never over the main actions
// (the host page reserves bottom padding via .help-spacer).
const TEXT = Object.freeze({
  fr: { label: 'Aide', title: "Besoin d'aide ?",
    body: "Adressez-vous à la personne qui administre votre compte Facturations chez GROUPE TAKATAK. Ne communiquez jamais votre mot de passe ni votre code à six chiffres.",
    privacy: 'Confidentialité' },
  en: { label: 'Help', title: 'Need help?',
    body: 'Ask the person who administers your Facturations account at GROUPE TAKATAK. Never share your password or your six-digit code.',
    privacy: 'Privacy' },
  es: { label: 'Ayuda', title: '¿Necesita ayuda?',
    body: 'Consulte a la persona que administra su cuenta de Facturations en GROUPE TAKATAK. No comparta nunca su contraseña ni su código de seis dígitos.',
    privacy: 'Privacidad' },
});
const CSS = '.help-spacer{height:76px}.help{position:fixed;right:14px;bottom:14px;z-index:5;max-width:min(320px,calc(100vw - 28px))}.help summary{list-style:none;cursor:pointer;min-width:44px;min-height:44px;padding:10px 16px;border-radius:22px;background:#1546a2;color:#fff;font:inherit;font-weight:800;font-size:.9rem;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px #14203a33;margin-left:auto;width:max-content}.help summary::-webkit-details-marker{display:none}.help summary:focus-visible{outline:3px solid #9dbaf9;outline-offset:2px}.help-panel{background:#fff;color:#14203a;border:1px solid #bfc9d8;border-radius:14px;padding:14px 16px;margin-bottom:8px;font-size:.88rem;line-height:1.45;box-shadow:0 8px 28px #14203a2e}.help-panel strong{display:block;margin-bottom:4px}.help-panel a{color:#164db4;font-weight:700}';
function helpBubbleCss() { return CSS; }
function helpBubbleHtml(language, { spacer = true } = {}) {
  const t = TEXT[language] || TEXT.fr;
  const lang = TEXT[language] ? language : 'fr';
  // details opens upward: panel is rendered before the summary inside a column-reverse box.
  return `${spacer ? '<div class="help-spacer" aria-hidden="true"></div>' : ''}<details class="help" lang="${lang}" style="display:flex;flex-direction:column-reverse"><summary aria-label="${t.label}">${t.label}</summary><div class="help-panel" role="note"><strong>${t.title}</strong>${t.body}<br><a href="/privacy/preferences?lang=${lang}">${t.privacy}</a></div></details>`;
}
module.exports = { helpBubbleHtml, helpBubbleCss };
