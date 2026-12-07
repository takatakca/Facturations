'use strict';
// No optional integration may load unless this gate returns true.
// This module does not load trackers or authorize marketing communications.
const COOKIE = '__Host-facturations-privacy';
const VERSION = 'v1';
function optionalConsent(cookieHeader = '') {
  const matches = String(cookieHeader).split(';').map(x => x.trim()).filter(x => x.startsWith(COOKIE + '='));
  return matches.length === 1 && matches[0] === COOKIE + '=' + VERSION + '.allow';
}
function consentCookie(choice) {
  if (!['allow', 'deny', 'withdraw'].includes(choice)) throw new TypeError('Invalid consent choice');
  const value = choice === 'allow' ? VERSION + '.allow' : VERSION + '.deny';
  return COOKIE + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=15552000';
}
module.exports = { optionalConsent, consentCookie };
