# Política de privacidad — Facturations (Ley 25 de Quebec) — BORRADOR EN ESPAÑOL

**Estado: borrador técnico, NO publicado, NO revisado jurídicamente ni por un hablante nativo.** Traducción de trabajo del borrador francés `POLITIQUE_CONFIDENTIALITE_LOI25_BROUILLON_2026-12-07.md` (PR #201, fusionada en cff5ac30), que sigue siendo la referencia. Los puntos **[POR CONFIRMAR]** requieren una decisión del propietario o de un asesor jurídico. No autoriza ninguna publicación, portal de clientes ni correo. No contiene datos personales reales.

## 1. Responsable de la protección de los datos personales
- Persona designada: **Pierre Lévesque** (indicado por el propietario el 2026-12-07). **[POR CONFIRMAR]** cargo, designación escrita y dirección de contacto pública (buzón dedicado por crear; no se inventa aquí).

## 2. Datos recopilados (según el código actual)
| Categoría | Datos | Finalidad |
|---|---|---|
| Cuentas del personal | correo, contraseña (con hash), secreto TOTP (cifrado), registros de acceso | autenticación y seguridad |
| Directorio de clientes | nombre, correo y datos de contacto introducidos por el personal | preparar y emitir facturas |
| Facturas y borradores | líneas, importes, impuestos (TPS 5 % / TVQ 9,975 %), destinatario, instantáneas inmutables, PDF archivados | facturación y registros contables |
| Pagos | comprobantes firmados del proveedor de pagos (la aplicación no guarda números de tarjeta) | conciliación |
| Registros de auditoría y seguridad | acciones, marcas de tiempo, identificador de sesión | trazabilidad y detección de abusos |
| Cookies necesarias | sesión del personal (12 h) ; idioma (`__Host-facturations-lang`, 1 año, solo tras una elección explícita) ; elección de privacidad (`__Host-facturations-privacy`, hasta 180 días, rechazo por defecto ; no equivale a consentimiento para correos ni para el portal) | funcionamiento y seguridad ; sin publicidad ni seguimiento |

No hay herramientas de seguimiento publicitario en el código. **[POR CONFIRMAR]** antes de publicar.

## 3. Consentimiento
- Personal: acceso por invitación. **[POR CONFIRMAR]** con un asesor.
- Clientes: datos necesarios para facturar una transacción existente. Ningún uso de marketing ni comunicación externa sin consentimiento aparte y la aprobación explícita del propietario.
- Todo nuevo uso (portal de clientes, correos) exige consentimiento claro, libre, informado y específico, solicitado por separado para cada finalidad, antes de activarse.

### Texto de consentimiento propuesto (portal / envío por correo) — no vigente
> Opción independiente 1: Acepto recibir mis facturas y el estado de pago por correo electrónico en la dirección que proporcioné. Opción independiente 2: Acepto acceder a mis propias facturas en un portal seguro. Cada opción requiere una elección separada. Puedo retirar este consentimiento en cualquier momento escribiendo a la persona responsable de la protección de datos personales (contacto: **[POR CONFIRMAR]**). Retirarlo no afecta a las facturas ya emitidas, que la empresa debe conservar por razones contables y fiscales.

## 4. Comunicación y alojamiento
Alojamiento en servidor y base PostgreSQL dedicados a Facturations. **[POR CONFIRMAR]** ubicación física (fuera de Quebec exige una evaluación de impacto en la privacidad), proveedores y contratos escritos. Proveedores previstos: alojamiento, pagos (si se activa) y relé de correo (si se activa; elección pendiente del propietario). No se venden ni ceden datos personales.

## 5. Conservación y destrucción
Facturas, PDF archivados y registros se conservan como documentos contables y fiscales. **[POR CONFIRMAR]** plazos exactos con un contador; los registros inmutables del producto no se borran desde la aplicación. Copias de seguridad cifradas con restauración demostrada: requisito del proyecto, **aún no probado en producción**.

## 6. Derechos de las personas
Acceso, rectificación, supresión cuando proceda legalmente, retiro del consentimiento, cese de difusión o desindexación, portabilidad e información sobre decisiones basadas exclusivamente en tratamiento automatizado. Solicitud escrita a la persona responsable (§1); respuesta en **30 días**, motivada si se rechaza. **[POR CONFIRMAR]** canal de solicitud y verificación de identidad. Ninguna decisión de facturación se toma sin revisión humana.

## 7. Incidentes de confidencialidad
Registro de incidentes llevado por la persona responsable ; si existe riesgo de perjuicio grave, aviso a la Commission d'accès à l'information y a las personas afectadas con diligencia. **[POR CONFIRMAR]** procedimiento escrito y plantilla de aviso.

## 8. Seguridad
MFA para el personal (TOTP), sesiones revocables, rol de base de datos de mínimos privilegios, registros financieros inmutables, aislamiento por empresa, HTTPS verificado, secretos fuera del repositorio. Esto **no** prueba que la producción esté operativa: ver `docs/AUDIT-FINALISATION-2026-12-06.md` §6.

## 9. Antes de publicar
Revisión jurídica de los textos FR/EN/ES, resolver los puntos [POR CONFIRMAR], revisión del texto en español por un hablante nativo, decisión del propietario sobre la página pública.
