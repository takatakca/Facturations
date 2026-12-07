'use strict';

const { escapeHtml } = require('./dashboard-view');
const { SMTP_CONFIRMATION } = require('./smtp-delivery');

const COPY = {
  fr: { title: 'Envoi de la facture', recipient: 'Destinataire', digest: 'Empreinte SHA-256 du PDF', reference: 'Référence de tentative',
    confirm: 'J’autorise l’envoi de ce PDF à cette adresse.', send: 'Envoyer la facture par courriel',
    CONFIRMED: 'Message accepté par le relais SMTP.', FAILED: 'Envoi refusé ou interrompu avant acceptation. Consultez la tentative.',
    AMBIGUOUS: 'Acceptation inconnue. Vérifiez le suivi du relais avant toute autre tentative.',
    IN_PROGRESS: 'Tentative en cours ou à vérifier auprès du relais.' },
  en: { title: 'Invoice delivery', recipient: 'Recipient', digest: 'Archived PDF SHA-256', reference: 'Attempt reference',
    confirm: 'I authorize sending this PDF to this address.', send: 'Email invoice',
    CONFIRMED: 'Message accepted by the SMTP relay.', FAILED: 'Sending failed. Review the attempt.',
    AMBIGUOUS: 'Acceptance unknown. Check the relay records before another attempt.',
    IN_PROGRESS: 'Sending in progress or awaiting relay verification.' },
  es: { title: 'Envío de la factura', recipient: 'Destinatario', digest: 'Huella SHA-256 del PDF', reference: 'Referencia del intento',
    confirm: 'Autorizo el envío de este PDF a esta dirección.', send: 'Enviar la factura por correo',
    CONFIRMED: 'Mensaje aceptado por el relé SMTP.', FAILED: 'Envío rechazado o interrumpido antes de la aceptación. Consulte el intento.',
    AMBIGUOUS: 'Aceptación desconocida. Verifique el seguimiento del relé antes de cualquier otro intento.',
    IN_PROGRESS: 'Intento en curso o pendiente de verificar con el relé.' },
};

function smtpForm(row, lang, action, csrf) {
  if (!row) return '';
  const t = COPY[lang];
  const recipient = escapeHtml(row.recipient);
  const digest = escapeHtml(row.content_sha256);
  const details = `<p>${t.recipient} · ${recipient}</p><p>${t.digest}<br><code style="overflow-wrap:anywhere">${digest}</code></p>`;
  const control = row.state && row.state !== 'PREPARED'
    ? `<p role="status">${t[row.state]}</p>${row.provider_message_id ? '<p>Message-ID · ' + escapeHtml(row.provider_message_id) + '</p>' : '<p>' + t.reference + ' · ' + escapeHtml(row.operation_key) + '</p>'}`
    : `<form action="${action}" method="post">
<input type="hidden" name="csrf" value="${csrf}">
<input type="hidden" name="confirmation" value="${SMTP_CONFIRMATION}">
<input type="hidden" name="documentId" value="${escapeHtml(row.id)}">
<input type="hidden" name="digest" value="${digest}">
<input type="hidden" name="recipient" value="${recipient}">
<label><input type="checkbox" name="reviewed" value="yes" required> ${t.confirm}</label>
<button type="submit">${t.send}</button></form>`;
  return `<section class="panel"><h2>${t.title}</h2>${details}${control}</section>`;
}
module.exports = { smtpForm };
