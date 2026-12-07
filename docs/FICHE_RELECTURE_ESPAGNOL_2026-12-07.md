# Fiche de relecture de l'espagnol — Facturations (2026-12-07)

**But :** permettre à une personne hispanophone de relire les 280 textes espagnols simples ajoutés ou utilisés par les sous-pages (PR #206 à #209). La colonne français est la référence de sens. Les textes de la bulle d'aide sont dans `src/help-bubble.js` (PR #205), à relire à part.

**Statut :** traduction **non relue**, aucune validation faite. Le portail client (visible par des clients) et la page d'autorisation d'émission/envoi (engagent le propriétaire) exigent la validation de Matt avant de s'y fier.

**Limites :** extraction automatique des chaînes simples ; les listes (quatre cases de la revue) et les textes bâtis à l'exécution ne sont pas tous repris ; `—` = clé sans équivalent français simple. Corriger dans le dictionnaire `es` du fichier, puis cocher.

**Relecture côté modèle (2026-12-07) — PAS une validation par un hispanophone natif :** une passe linguistique a corrigé une incohérence de registre (page de connexion en « tú » alors que le reste et le français sont en « usted »/vouvoiement). Points laissés à l'appréciation humaine : accord de genre des libellés financiers du portail (« Pagado », « Reembolsado » = montants vs « Pagada » = états), mentions de « Wave » dans quelques avertissements (reflet du français/anglais).

**Terminologie à trancher :** « Panel de control » (tableau de bord), « Borrador » (brouillon), « libro mayor » (ledger), « relé SMTP », « Huella SHA-256 » (empreinte) ; TPS / TVQ et noms propres conservés.

## `src/browser-client-portal.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `portal` | Portail client | Portal del cliente | ☐ |
| `welcome` | Vos factures | Sus facturas | ☐ |
| `subtitle` | Accès sécurisé · GROUPE TAKATAK | Acceso seguro · GROUPE TAKATAK | ☐ |
| `accessTitle` | Ouvrir votre portail | Abrir su portal | ☐ |
| `accessText` | Confirmez pour utiliser ce lien sécurisé à usage unique. | Confirme para usar este enlace seguro de un solo uso. | ☐ |
| `continue` | Continuer vers mes factures | Continuar a mis facturas | ☐ |
| `signedOut` | Accès sécurisé requis | Se requiere acceso seguro | ☐ |
| `signedOutText` | Utilisez le lien privé reçu pour accéder à vos factures. Aucun numéro de facture ne permet de contourner la connexion. | Utilice el enlace privado que recibió para acceder a sus facturas. Un número de factura por sí solo nunca permite eludir el inicio de sesión. | ☐ |
| `invoices` | Factures publiées | Facturas publicadas | ☐ |
| `empty` | Aucune facture publiée pour le moment. | Aún no hay facturas publicadas. | ☐ |
| `number` | Facture | Factura | ☐ |
| `date` | Date | Fecha | ☐ |
| `due` | Échéance | Vencimiento | ☐ |
| `total` | Total | Total | ☐ |
| `balance` | Solde | Saldo | ☐ |
| `state` | État financier | Estado financiero | ☐ |
| `proof` | Portée de preuve | Alcance de la prueba | ☐ |
| `details` | Voir les détails | Ver los detalles | ☐ |
| `paid` | Payé | Pagado | ☐ |
| `refunded` | Remboursé | Reembolsado | ☐ |
| `net` | Net payé | Neto pagado | ☐ |
| `published` | Publiée | Publicada | ☐ |
| `pdf` | Voir le PDF officiel | Ver el PDF oficial | ☐ |
| `back` | Retour aux factures | Volver a las facturas | ☐ |
| `logout` | Se déconnecter | Cerrar sesión | ☐ |
| `proofSynthetic` | Les données financières affichées proviennent uniquement de preuves de test synthétiques. | Los datos financieros mostrados provienen únicamente de pruebas sintéticas de ensayo. | ☐ |
| `proofNone` | Aucune preuve financière externe n’est enregistrée. | No hay ninguna prueba financiera externa registrada. | ☐ |
| `proofVerified` | Une preuve fournisseur vérifiée est présente dans le ledger. | Hay una prueba verificada del proveedor en el libro mayor. | ☐ |
| `sessionError` | Votre session est expirée ou invalide. Utilisez un nouveau lien sécurisé. | Su sesión ha caducado o no es válida. Utilice un nuevo enlace seguro. | ☐ |
| `accessError` | Ce lien est invalide, expiré ou déjà utilisé. | Este enlace no es válido, ha caducado o ya se ha utilizado. | ☐ |
| `NO_EVIDENCE` | Aucune preuve | Sin prueba | ☐ |
| `UNPAID` | Non payée | No pagada | ☐ |
| `PARTIALLY_PAID` | Partiellement payée | Pagada parcialmente | ☐ |
| `PAID` | Payée | Pagada | ☐ |
| `OVERPAID` | Surpayée | Pagada en exceso | ☐ |
| `FULLY_REFUNDED` | Entièrement remboursée | Reembolsada por completo | ☐ |
| `REFUND_EXCEEDS_PAYMENTS` | Remboursement supérieur aux paiements | Reembolso superior a los pagos | ☐ |

## `src/browser-owner-issuance-authorization.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Autorisation d’émission | Autorización de emisión | ☐ |
| `back` | Retour à la révision | Volver a la revisión | ☐ |
| `recipient` | Destinataire | Destinatario | ☐ |
| `total` | Total vérifié | Total verificado | ☐ |
| `provider` | Fournisseur prévu | Proveedor previsto | ☐ |
| `status` | Autorisation enregistrée | Autorización registrada | ☐ |
| `statusText` | Le propriétaire a autorisé le passage vers l’émission. La facture demeure non émise tant que le connecteur fournisseur n’a pas exécuté et réconcilié l’opération. | El propietario autorizó el paso hacia la emisión. La factura sigue sin emitirse mientras el conector del proveedor no haya ejecutado y conciliado la operación. | ☐ |
| `warning` | Cette action n’émet pas la facture. Elle ne crée aucun numéro officiel, n’appelle pas Wave, ne génère aucun PDF officiel et n’envoie aucun courriel. Elle enregistre uniquement une autorisation immuable à poursuivre vers le fournisseur après validation de l’intégration. | Esta acción no emite la factura. No crea ningún número oficial, no llama a Wave, no genera ningún PDF oficial y no envía ningún correo. Solo registra una autorización inmutable para continuar hacia el proveedor tras la validación de la integración. | ☐ |
| `reviewed` | Je confirme une seconde fois le destinataire et le total, et j’autorise uniquement la prochaine étape vers Wave lorsque le connecteur autorisé sera disponible. | Confirmo por segunda vez el destinatario y el total, y autorizo únicamente el siguiente paso hacia Wave cuando el conector autorizado esté disponible. | ☐ |
| `submit` | Autoriser la prochaine étape d’émission | Autorizar el siguiente paso de emisión | ☐ |
| `pending` | EN ATTENTE DU FOURNISSEUR — NON ÉMIS | A LA ESPERA DEL PROVEEDOR — NO EMITIDA | ☐ |
| `nativeTitle` | Émettre dans Facturations | Emitir en Facturations | ☐ |
| `nativeWarning` | Cette action émet la facture dans Facturations : elle attribue le numéro officiel suivant (non réutilisable) et archive le PDF officiel. Elle n’envoie aucun courriel et ne prend aucun paiement. | Esta acción emite la factura en Facturations: asigna el siguiente número oficial (nunca reutilizable) y archiva el PDF oficial. No envía ningún correo ni cobra ningún pago. | ☐ |
| `nativeReviewed` | Je confirme une seconde fois le destinataire, le total et le profil émetteur vérifié, et j’autorise l’émission de cette facture. | Confirmo por segunda vez el destinatario, el total y el perfil emisor verificado, y autorizo la emisión de esta factura. | ☐ |
| `nativeSubmit` | Émettre la facture | Emitir la factura | ☐ |
| `issuer` | Profil émetteur vérifié | Perfil emisor verificado | ☐ |
| `nativeIssued` | FACTURE ÉMISE | FACTURA EMITIDA | ☐ |
| `nativeStatus` | Facture émise dans Facturations | Factura emitida en Facturations | ☐ |
| `number` | Numéro officiel | Número oficial | ☐ |
| `digest` | Empreinte SHA-256 du PDF archivé | Huella SHA-256 del PDF archivado | ☐ |
| `download` | Télécharger le PDF officiel | Descargar el PDF oficial | ☐ |
| `nativeNote` | L’émission et le téléchargement n’envoient aucun courriel. | La emisión y la descarga no envían ningún correo. | ☐ |

## `src/browser-smtp-form.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Envoi de la facture | Envío de la factura | ☐ |
| `recipient` | Destinataire | Destinatario | ☐ |
| `digest` | Empreinte SHA-256 du PDF | Huella SHA-256 del PDF | ☐ |
| `reference` | Référence de tentative | Referencia del intento | ☐ |
| `confirm` | J’autorise l’envoi de ce PDF à cette adresse. | Autorizo el envío de este PDF a esta dirección. | ☐ |
| `send` | Envoyer la facture par courriel | Enviar la factura por correo | ☐ |
| `CONFIRMED` | Message accepté par le relais SMTP. | Mensaje aceptado por el relé SMTP. | ☐ |
| `FAILED` | Envoi refusé ou interrompu avant acceptation. Consultez la tentative. | Envío rechazado o interrumpido antes de la aceptación. Consulte el intento. | ☐ |
| `AMBIGUOUS` | Acceptation inconnue. Vérifiez le suivi du relais avant toute autre tentative. | Aceptación desconocida. Verifique el seguimiento del relé antes de cualquier otro intento. | ☐ |
| `IN_PROGRESS` | Tentative en cours ou à vérifier auprès du relais. | Intento en curso o pendiente de verificar con el relé. | ☐ |

## `src/browser-owner-print.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Brouillon approuvé en interne | Borrador aprobado internamente | ☐ |
| `banner` | BROUILLON NON ÉMIS | BORRADOR NO EMITIDO | ☐ |
| `secondary` | Document de travail · ne constitue pas une facture | Documento de trabajo · no constituye una factura | ☐ |
| `reference` | Référence interne du brouillon | Referencia interna del borrador | ☐ |
| `recipient` | Destinataire | Destinatario | ☐ |
| `dates` | Dates envisagées | Fechas previstas | ☐ |
| `date` | Date | Fecha | ☐ |
| `due` | Échéance | Vencimiento | ☐ |
| `description` | Description | Descripción | ☐ |
| `qty` | Qté | Cant. | ☐ |
| `unit` | Prix unitaire | Precio unitario | ☐ |
| `discount` | Rabais | Descuento | ☐ |
| `lineTotal` | Total | Total | ☐ |
| `subtotal` | Sous-total | Subtotal | ☐ |
| `taxes` | Taxes saisies | Impuestos introducidos | ☐ |
| `taxTotal` | Total des taxes | Total de impuestos | ☐ |
| `total` | Total calculé | Total calculado | ☐ |
| `notes` | Notes | Notas | ☐ |
| `emptyTax` | Aucune taxe saisie | Ningún impuesto introducido | ☐ |
| `disclaimer` | Approbation interne seulement. Aucun numéro de facture officielle, aucune émission, aucun envoi, aucun paiement. Vérifiez les taxes avant toute émission future. | Solo aprobación interna. Sin número de factura oficial, sin emisión, sin envío, sin pago. Verifique los impuestos antes de cualquier emisión futura. | ☐ |
| `instruction` | Pour conserver ce brouillon : utilisez Imprimer puis Enregistrer en PDF dans votre navigateur. Cette copie n’est pas un PDF de facture officielle archivé. | Para conservar este borrador: use Imprimir y luego Guardar como PDF en su navegador. Esta copia no es un PDF de factura oficial archivado. | ☐ |
| `back` | Retour à la révision | Volver a la revisión | ☐ |

## `src/browser-owner-review.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Révision par le propriétaire | Revisión del propietario | ☐ |
| `list` | Brouillons à examiner | Borradores por examinar | ☐ |
| `details` | Vérifier le brouillon immuable | Verificar el borrador inmutable | ☐ |
| `customer` | Destinataire | Destinatario | ☐ |
| `dates` | Dates | Fechas | ☐ |
| `lines` | Articles | Artículos | ☐ |
| `taxes` | Taxes indiquées | Impuestos indicados | ☐ |
| `total` | Total calculé | Total calculado | ☐ |
| `discount` | Rabais | Descuento | ☐ |
| `lineTotal` | Total de l’article | Total del artículo | ☐ |
| `subtotal` | Sous-total | Subtotal | ☐ |
| `taxTotal` | Total des taxes | Total de impuestos | ☐ |
| `notes` | Notes du brouillon | Notas del borrador | ☐ |
| `noTaxes` | Aucune taxe indiquée. | Ningún impuesto indicado. | ☐ |
| `approve` | Approuver ce brouillon en interne seulement | Aprobar este borrador solo internamente | ☐ |
| `approved` | Approbation interne enregistrée. Aucune facture émise ou envoyée. | Aprobación interna registrada. Ninguna factura emitida ni enviada. | ☐ |
| `print` | Ouvrir la version imprimable du brouillon non émis | Abrir la versión imprimible del borrador no emitido | ☐ |
| `authorize` | Préparer l’autorisation d’émission | Preparar la autorización de emisión | ☐ |
| `empty` | Aucun brouillon immuable à examiner. | No hay borradores inmutables por examinar. | ☐ |
| `notice` | Révision interne uniquement. Ceci ne crée pas une facture Wave, un numéro de facture, un PDF officiel, un courriel ou un paiement. Les taux et l’applicabilité fiscale exigent une vérification distincte. | Solo revisión interna. Esto no crea una factura Wave, un número de factura, un PDF oficial, un correo ni un pago. Las tasas y la aplicabilidad fiscal exigen una verificación distinta. | ☐ |
| `back` | Tableau de bord | Panel de control | ☐ |

## `src/browser-workspace-submission.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Figer ce brouillon pour révision | Congelar este borrador para revisión | ☐ |
| `notice` | Vous créez une copie immuable à soumettre à la révision interne. Aucune facture n’est émise ou envoyée. Après cette action, cet espace de travail ne pourra plus être modifié. | Está creando una copia inmutable para la revisión interna. No se emite ni se envía ninguna factura. Después de esta acción, este espacio de trabajo ya no podrá modificarse. | ☐ |
| `customer` | Destinataire | Destinatario | ☐ |
| `dates` | Dates | Fechas | ☐ |
| `lines` | Articles | Artículos | ☐ |
| `taxes` | Taxes indiquées | Impuestos indicados | ☐ |
| `subtotal` | Sous-total | Subtotal | ☐ |
| `taxTotal` | Total des taxes | Total de impuestos | ☐ |
| `total` | Total calculé | Total calculado | ☐ |
| `discount` | Rabais | Descuento | ☐ |
| `notes` | Notes | Notas | ☐ |
| `noTaxes` | Aucune taxe indiquée. | Ningún impuesto indicado. | ☐ |
| `reviewed` | J’ai vérifié le client, les montants, les dates et les taxes applicables de cette version enregistrée. | He verificado el cliente, los importes, las fechas y los impuestos aplicables de esta versión guardada. | ☐ |
| `submit` | Figer et envoyer à la révision interne | Congelar y enviar a la revisión interna | ☐ |
| `incomplete` | Complétez les renseignements dans l’éditeur et enregistrez-les avant de soumettre ce brouillon. | Complete los datos en el editor y guárdelos antes de enviar este borrador. | ☐ |
| `edit` | Retour à l’éditeur | Volver al editor | ☐ |
| `back` | Tableau de bord | Panel de control | ☐ |

## `src/browser-workspace-editor.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Espace de préparation | Espacio de preparación | ☐ |
| `subtitle` | Brouillon privé · aucune facture émise | Borrador privado · ninguna factura emitida | ☐ |
| `intro` | Saisissez les renseignements, puis enregistrez. Les montants seront calculés par le serveur dans l’aperçu du brouillon enregistré. | Introduzca los datos y guarde. Los importes los calculará el servidor en la vista previa del borrador guardado. | ☐ |
| `customer` | Nom du client | Nombre del cliente | ☐ |
| `email` | Courriel du client | Correo del cliente | ☐ |
| `address` | Adresse du client | Dirección del cliente | ☐ |
| `invoiceDate` | Date de facture | Fecha de factura | ☐ |
| `dueDate` | Échéance | Vencimiento | ☐ |
| `notes` | Notes de travail | Notas de trabajo | ☐ |
| `line` | Article | Artículo | ☐ |
| `description` | Description | Descripción | ☐ |
| `quantity` | Quantité | Cantidad | ☐ |
| `unit` | Prix unitaire (CAD) | Precio unitario (CAD) | ☐ |
| `discount` | Rabais total de cet article (CAD) | Descuento total de este artículo (CAD) | ☐ |
| `taxable` | Article taxable selon les taxes saisies | Artículo gravable según los impuestos introducidos | ☐ |
| `tax` | Taxe | Impuesto | ☐ |
| `code` | Code | Código | ☐ |
| `label` | Libellé | Etiqueta | ☐ |
| `rate` | Taux (%) | Tasa (%) | ☐ |
| `linesTitle` | Articles (5 maximum sur cet écran) | Artículos (máximo 5 en esta pantalla) | ☐ |
| `taxesTitle` | Taxes (3 maximum) | Impuestos (máximo 3) | ☐ |
| `taxesNotice` | Aucun taux de taxe n’est prérempli. Vérifiez vous-même les taux et leur applicabilité avant toute utilisation réelle. | Ninguna tasa de impuesto está rellenada de antemano. Verifique usted mismo las tasas y su aplicabilidad antes de cualquier uso real. | ☐ |
| `save` | Enregistrer le brouillon | Guardar el borrador | ☐ |
| `reload` | Recharger la version enregistrée | Recargar la versión guardada | ☐ |
| `preview` | Aperçu calculé de la version enregistrée (si complète) | Vista previa calculada de la versión guardada (si está completa) | ☐ |
| `dashboard` | Tableau de bord | Panel de control | ☐ |
| `recent` | Mes brouillons enregistrés | Mis borradores guardados | ☐ |
| `notice` | Brouillon de travail uniquement. Aucun envoi, aucune émission, aucun paiement. L’aperçu n’est disponible qu’après enregistrement et seulement si les renseignements sont complets. | Solo borrador de trabajo. Ningún envío, ninguna emisión, ningún pago. La vista previa solo está disponible tras guardar y únicamente si los datos están completos. | ☐ |

## `src/workspace-editor-client.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `loading` | Chargement de votre espace privé… | Cargando su espacio privado… | ☐ |
| `ready` | Prêt. Aucune modification enregistrée pour le moment. | Listo. Aún no se ha guardado ningún cambio. | ☐ |
| `unsaved` | Modifications non enregistrées. | Cambios sin guardar. | ☐ |
| `saved` | Enregistré sur le serveur. Révision  | Guardado en el servidor. Revisión  | ☐ |
| `pending` | Enregistrement en cours… | Guardando… | ☐ |
| `unavailable` | Service indisponible. Vos modifications restent dans ce formulaire. | Servicio no disponible. Sus cambios permanecen en este formulario. | ☐ |
| `unauthorized` | Session expirée. Gardez cette page ouverte et reconnectez-vous dans un autre onglet. | Sesión caducada. Mantenga esta página abierta e inicie sesión de nuevo en otra pestaña. | ☐ |
| `conflict` | Conflit de révision : rien n’a été remplacé. Copiez vos modifications avant de recharger la version enregistrée. | Conflicto de revisión: no se ha reemplazado nada. Copie sus cambios antes de recargar la versión guardada. | ☐ |
| `invalid` | Vérifiez les champs : dates, articles complets, prix à deux décimales, rabais, taxes et taux à trois décimales. Rien n’a été enregistré. | Verifique los campos: fechas, artículos completos, precios con dos decimales, descuentos, impuestos y tasas con tres decimales. No se ha guardado nada. | ☐ |
| `incompatible` | Ce contenu ne peut pas être édité sans risque sur cet écran limité à cinq articles. Aucune modification autorisée. | Este contenido no puede editarse sin riesgo en esta pantalla limitada a cinco artículos. Edición desactivada. | ☐ |
| `confirm` | Recharger la version du serveur et perdre toutes les modifications non enregistrées ? | ¿Recargar la versión del servidor y perder todos los cambios sin guardar? | ☐ |
| `error` | Erreur inattendue. Rien n’a été confirmé comme enregistré. | Error inesperado. No se ha confirmado ningún guardado. | ☐ |

## `src/browser-product-catalog.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Produits et services | Productos y servicios | ☐ |
| `dashboard` | Tableau de bord | Panel de control | ☐ |
| `name` | Nom du produit/service | Nombre del producto/servicio | ☐ |
| `sku` | Code interne (facultatif) | Código interno (opcional) | ☐ |
| `price` | Prix unitaire en CAD | Precio unitario en CAD | ☐ |
| `tps` | TPS 5 % (si applicable) | TPS 5 % (si aplica) | ☐ |
| `tvq` | TVQ 9,975 % (si applicable) | TVQ 9,975 % (si aplica) | ☐ |
| `active` | État | Estado | ☐ |
| `yes` | Actif | Activo | ☐ |
| `no` | Inactif | Inactivo | ☐ |
| `new` | Ajouter un produit | Añadir un producto | ☐ |
| `edit` | Modifier | Modificar | ☐ |
| `save` | Enregistrer dans le catalogue | Guardar en el catálogo | ☐ |
| `list` | Catalogue privé | Catálogo privado | ☐ |
| `none` | Aucun produit enregistré. | No hay ningún producto guardado. | ☐ |
| `currency` | CAD | CAD | ☐ |
| `notice` | Les taux sont fixés légalement, mais leur applicabilité doit être vérifiée pour chaque transaction. Enregistrer un produit ne crée ni facture ni paiement. | Las tasas están fijadas por ley, pero su aplicabilidad debe verificarse en cada transacción. Guardar un producto no crea facturas ni pagos. | ☐ |

## `src/browser-customer-contact.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Fiche client | Ficha de cliente | ☐ |
| `newTitle` | Ajouter un client | Añadir un cliente | ☐ |
| `editTitle` | Corriger une fiche client | Corregir una ficha de cliente | ☐ |
| `name` | Nom du client | Nombre del cliente | ☐ |
| `email` | Courriel | Correo | ☐ |
| `address` | Adresse | Dirección | ☐ |
| `revision` | Révision | Revisión | ☐ |
| `save` | Enregistrer la fiche seulement | Guardar solo la ficha | ☐ |
| `back` | Répertoire clients | Directorio de clientes | ☐ |
| `note` | Cette action modifie uniquement le répertoire privé. Les brouillons immuables déjà préparés ne sont pas modifiés. Aucune facture, aucun courriel et aucun paiement. | Esta acción modifica únicamente el directorio privado. Los borradores inmutables ya preparados no se modifican. Sin factura, sin correo y sin pago. | ☐ |
| `required` | Le nom et le courriel sont requis. Vérifiez les coordonnées avant toute émission. | El nombre y el correo son obligatorios. Verifique los datos de contacto antes de cualquier emisión. | ☐ |

## `src/browser-customer-directory.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Répertoire clients | Directorio de clientes | ☐ |
| `dashboard` | Tableau de bord | Panel de control | ☐ |
| `searchLabel` | Nom ou courriel du client | Nombre o correo del cliente | ☐ |
| `search` | Rechercher | Buscar | ☐ |
| `clear` | Effacer | Borrar | ☐ |
| `name` | Client | Cliente | ☐ |
| `email` | Courriel | Correo | ☐ |
| `address` | Adresse enregistrée | Dirección guardada | ☐ |
| `none` | Aucun client trouvé. | No se encontró ningún cliente. | ☐ |
| `previous` | Page précédente | Página anterior | ☐ |
| `next` | Page suivante | Página siguiente | ☐ |
| `page` | Page | Página | ☐ |
| `add` | Ajouter un client | Añadir un cliente | ☐ |
| `edit` | Corriger les coordonnées | Corregir los datos de contacto | ☐ |
| `note` | Répertoire privé. Seul le propriétaire peut ajouter ou corriger une fiche. Les brouillons déjà figés ne changent pas. Vérifiez le destinataire avant toute émission. Aucun courriel ni facture n’est envoyé. | Directorio privado. Solo el propietario puede añadir o corregir una ficha. Los borradores ya congelados no cambian. Verifique el destinatario antes de cualquier emisión. No se envía ningún correo ni factura. | ☐ |
| `results` | Seuls les 20 premiers résultats de cette recherche sont affichés. | Solo se muestran los 20 primeros resultados de esta búsqueda. | ☐ |

## `src/browser-recent-workspaces.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Mes brouillons de travail | Mis borradores de trabajo | ☐ |
| `new` | Nouveau brouillon | Nuevo borrador | ☐ |
| `back` | Tableau de bord | Panel de control | ☐ |
| `empty` | Aucun brouillon enregistré. Commencez un nouveau brouillon. | Aún no hay borradores guardados. Comience un nuevo borrador. | ☐ |
| `noMatches` | Aucun brouillon correspondant à cette recherche. | Ningún borrador guardado coincide con esta búsqueda. | ☐ |
| `searchLabel` | Rechercher par nom de client | Buscar por nombre de cliente | ☐ |
| `search` | Rechercher | Buscar | ☐ |
| `reset` | Effacer la recherche | Borrar la búsqueda | ☐ |
| `unnamed` | Sans nom de client | Cliente sin nombre | ☐ |
| `revision` | Révision | Revisión | ☐ |
| `updated` | Mis à jour | Actualizado | ☐ |
| `preview` | Aperçu calculé (si complet) | Vista previa calculada (si está completo) | ☐ |
| `note` | Vos 20 espaces de travail les plus récents, ou les 20 premiers résultats de recherche. Ce ne sont pas des factures émises. | Sus 20 espacios de trabajo más recientes, o los 20 primeros resultados de la búsqueda. No son facturas emitidas. | ☐ |

## `src/browser-workspace-preview.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Aperçu calculé du brouillon | Vista previa calculada del borrador | ☐ |
| `badge` | APERÇU SEULEMENT · AUCUNE FACTURE ÉMISE | SOLO VISTA PREVIA · NINGUNA FACTURA EMITIDA | ☐ |
| `back` | Mes brouillons | Mis borradores | ☐ |
| `edit` | Modifier le brouillon | Modificar el borrador | ☐ |
| `submit` | Préparer ce brouillon pour révision interne | Preparar este borrador para revisión interna | ☐ |
| `customer` | Client | Cliente | ☐ |
| `invoiceDate` | Date de facture | Fecha de factura | ☐ |
| `dueDate` | Échéance | Vencimiento | ☐ |
| `description` | Description | Descripción | ☐ |
| `quantity` | Qté | Cant. | ☐ |
| `unit` | Prix unitaire | Precio unitario | ☐ |
| `discount` | Rabais | Descuento | ☐ |
| `total` | Total | Total | ☐ |
| `subtotal` | Sous-total | Subtotal | ☐ |
| `taxes` | Taxes indiquées | Impuestos indicados | ☐ |
| `taxTotal` | Total des taxes | Total de impuestos | ☐ |
| `grand` | Total calculé | Total calculado | ☐ |
| `noTaxes` | Aucune taxe indiquée dans le brouillon. | No se indica ningún impuesto en el borrador. | ☐ |
| `notes` | Notes | Notas | ☐ |
| `revision` | Révision enregistrée | Revisión guardada | ☐ |
| `disclaimer` | Calcul de prévisualisation, sans émission, envoi, paiement ni écriture Wave. Les taxes indiquées sont celles du brouillon : leur applicabilité et leur taux doivent être vérifiés avant toute facture réelle. | Cálculo de vista previa, sin emisión, envío, pago ni escritura en Wave. Los impuestos indicados son los del borrador: su aplicabilidad y su tasa deben verificarse antes de cualquier factura real. | ☐ |
| `incomplete` | Cet espace de travail ne contient pas encore toutes les données nécessaires au calcul (client, courriel, dates et articles). Complétez ou corrigez les champs dans l’éditeur, enregistrez, puis ouvrez à nouveau cet aperçu. Aucune taxe n’est ajoutée automatiquement. | Este espacio de trabajo aún no contiene todos los datos necesarios para el cálculo (cliente, correo, fechas y artículos). Complete o corrija los campos en el editor, guarde y abra de nuevo esta vista previa. No se añade ningún impuesto automáticamente. | ☐ |

## `src/dashboard-view.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `title` | Tableau de bord | Panel de control | ☐ |
| `subtitle` | Facturations · GROUPE TAKATAK | Facturación · GROUPE TAKATAK | ☐ |
| `draftOnly` | Brouillons seulement · aucune facture émise | Solo borradores · ninguna factura emitida | ☐ |
| `drafts` | Brouillons | Borradores | ☐ |
| `customers` | Clients | Clientes | ☐ |
| `amount` | Montant des brouillons | Importe de borradores | ☐ |
| `notice` | Ces montants ne sont ni des revenus, ni des paiements reçus. | Estos importes no son ingresos ni pagos recibidos. | ☐ |
| `recent` | Brouillons récents | Borradores recientes | ☐ |
| `customer` | Client | Cliente | ☐ |
| `invoiceDate` | Date de facture | Fecha de factura | ☐ |
| `dueDate` | Échéance | Vencimiento | ☐ |
| `total` | Total | Total | ☐ |
| `status` | État | Estado | ☐ |
| `empty` | Aucun brouillon pour le moment. | No hay borradores todavía. | ☐ |
| `draft` | Brouillon | Borrador | ☐ |
| `logout` | Se déconnecter | Cerrar sesión | ☐ |
| `editor` | Nouveau brouillon de travail | Nuevo borrador | ☐ |
| `savedWorkspaces` | Mes brouillons enregistrés | Mis borradores guardados | ☐ |
| `review` | Réviser les brouillons | Revisar borradores | ☐ |
| `directory` | Répertoire clients | Directorio de clientes | ☐ |
| `products` | Produits et services | Productos y servicios | ☐ |
| `footer` | Lecture seule. Aucune émission, aucun courriel, aucun paiement. | Solo lectura. Sin emisión, correo ni pago. | ☐ |

## `src/browser-staff-login.js`

| Clé | Français (référence) | Español (à relire) | ¿Correcto? |
|---|---|---|---|
| `pageTitle` | Connexion sécurisée | Inicio de sesión seguro | ☐ |
| `title` | Bienvenue chez GROUPE TAKATAK | Bienvenido a GROUPE TAKATAK | ☐ |
| `subtitle` | Accédez à votre espace Facturations. | Acceda a su espacio Facturations. | ☐ |
| `email` | Adresse courriel | Correo electrónico | ☐ |
| `password` | Mot de passe | Contraseña | ☐ |
| `code` | Code de votre application d’authentification | Código de su aplicación de autenticación | ☐ |
| `submit` | Se connecter | Iniciar sesión | ☐ |
| `error` | Connexion impossible. Vérifiez vos renseignements et réessayez. | No se pudo iniciar sesión. Verifique sus datos e inténtelo de nuevo. | ☐ |
| `limited` | Trop de tentatives. Réessayez plus tard. | Demasiados intentos. Inténtelo más tarde. | ☐ |
| `note` | Accès réservé aux membres invités et vérifiés. Aucune facture ne sera envoyée depuis cette page. | Acceso reservado al personal invitado y verificado. No se envía ninguna factura desde esta página. | ☐ |
