/**
 * Validaciones de entradas de usuario y enmascarado de datos sensibles.
 *
 * Reglas de seguridad del proyecto:
 *  - No se guardan frases semilla ni llaves privadas.
 *  - No se registran documentos, llaves Bre-B completas ni tokens de sesión:
 *    la llave Bre-B solo se persiste/enmascara; la completa vive únicamente
 *    en memoria durante la llamada al proveedor (SEP-12) y nunca se loguea.
 */

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
/** Aproximación client-side de Strkey (G + 55 chars base32 sin 0,1,I,U no; Stellar usa [A-Z2-7]). */
const STELLAR_ADDRESS_RE = /^G[A-Z2-7]{55}$/;
const BREB_KEY_RE = /^@[a-zA-Z0-9._-]{2,60}$/;

export function isEvmAddress(value: string): boolean {
  return EVM_ADDRESS_RE.test(value);
}

export function isStellarAddress(value: string): boolean {
  return STELLAR_ADDRESS_RE.test(value);
}

/**
 * Normaliza una llave Bre-B: tolera que falte la "@" inicial y quita
 * espacios. La validación final la hace validateBreBKey.
 */
export function normalizeBreBKeyInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "";
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

export type BreBValidation =
  | { ok: true; key: string }
  | { ok: false; error: string };

export function validateBreBKey(raw: string): BreBValidation {
  const key = normalizeBreBKeyInput(raw);
  if (key.length <= 1) {
    return { ok: false, error: "Ingresa tu llave Bre-B (ej: @tuNombre)" };
  }
  if (!BREB_KEY_RE.test(key)) {
    return {
      ok: false,
      error:
        "Llave Bre-B inválida: usa 2-60 caracteres tras la @ (letras, números, . _ -)",
    };
  }
  return { ok: true, key };
}

/**
 * Enmascara una llave Bre-B para persistencia y UI: @alp***01.
 * Nunca devolver la llave completa fuera de la llamada al proveedor.
 */
export function maskBreBKey(key: string): string {
  const normalized = normalizeBreBKeyInput(key);
  const body = normalized.slice(1);
  if (body.length <= 4) return `${normalized[0]}***`;
  return `${normalized[0]}${body.slice(0, 3)}***${body.slice(-2)}`;
}

/** Enmascara direcciones (EVM o Stellar) para logs/UI: 0x8a56…41ea. */
export function maskAddress(address: string, head = 6, tail = 4): string {
  if (address.length <= head + tail) return "***";
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

/** Quita campos sensibles de cualquier objeto antes de loguearlo. */
export function redactForLog<T extends Record<string, unknown>>(obj: T): T {
  const sensitive = [
    "brebKey",
    "breb_key",
    "bank_account_number",
    "id_number",
    "idNumber",
    "token",
    "jwt",
    "authorization",
    "secret",
    "privateKey",
    "seed",
  ];
  const clone: Record<string, unknown> = { ...obj };
  for (const key of Object.keys(clone)) {
    if (sensitive.includes(key)) {
      clone[key] = "[REDACTED]";
    }
  }
  return clone as T;
}
