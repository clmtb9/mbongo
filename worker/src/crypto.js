/**
 * Utilitaires cryptographiques 100 % Web Crypto (sans dépendance externe) :
 * - Import de clé privée PEM PKCS#8 ou PKCS#1 (conversion DER intégrée)
 * - Signature JWT RS256 pour l'authentification Enable Banking
 * - Comparaison en temps constant pour le jeton Bearer API_TOKEN
 */

function encodeDerLength(len) {
  if (len < 0x80) return new Uint8Array([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag, valueBytes) {
  const lenBytes = encodeDerLength(valueBytes.length);
  const out = new Uint8Array(1 + lenBytes.length + valueBytes.length);
  out[0] = tag;
  out.set(lenBytes, 1);
  out.set(valueBytes, 1 + lenBytes.length);
  return out;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function base64ToBytes(b64) {
  const clean = b64.replace(/[\s\r\n]+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function jsonToBase64Url(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return bytesToBase64Url(bytes);
}

/**
 * Encapsule une clé RSA PKCS#1 (-----BEGIN RSA PRIVATE KEY-----)
 * dans une enveloppe ASN.1 DER PKCS#8 PrivateKeyInfo pour SubtleCrypto.
 */
function wrapPkcs1ToPkcs8(pkcs1Bytes) {
  // version = INTEGER 0
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  // rsaEncryption OID 1.2.840.113549.1.1.1 + NULL
  const rsaAlgId = new Uint8Array([
    0x30, 0x0d,
    0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01,
    0x05, 0x00,
  ]);
  const privateKeyOctet = derTlv(0x04, pkcs1Bytes);
  return derTlv(0x30, concatBytes(version, rsaAlgId, privateKeyOctet));
}

export function pemToPkcs8Bytes(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n").trim();
  if (!normalized) {
    throw new Error("Clé privée PEM invalide : valeur vide.");
  }

  const pkcs8Match = normalized.match(
    /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/
  );
  if (pkcs8Match) {
    return base64ToBytes(pkcs8Match[1]);
  }

  const pkcs1Match = normalized.match(
    /-----BEGIN RSA PRIVATE KEY-----([\s\S]+?)-----END RSA PRIVATE KEY-----/
  );
  if (pkcs1Match) {
    const pkcs1Bytes = base64ToBytes(pkcs1Match[1]);
    return wrapPkcs1ToPkcs8(pkcs1Bytes);
  }

  throw new Error(
    "Clé privée PEM invalide : format attendu BEGIN PRIVATE KEY (PKCS#8) ou BEGIN RSA PRIVATE KEY (PKCS#1)."
  );
}

export async function importPrivateKey(pem) {
  const pkcs8Bytes = pemToPkcs8Bytes(pem);
  return crypto.subtle.importKey(
    "pkcs8",
    pkcs8Bytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

export async function signEnableBankingJWT(appId, privateKeyPem, ttlSeconds = 300) {
  const cleanAppId = String(appId || "").trim();
  if (!cleanAppId) throw new Error("EB_APP_ID manquant.");
  const key = await importPrivateKey(privateKeyPem);
  const now = Math.floor(Date.now() / 1000);

  const headerB64 = jsonToBase64Url({
    typ: "JWT",
    alg: "RS256",
    kid: cleanAppId,
  });
  const payloadB64 = jsonToBase64Url({
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat: now,
    exp: now + ttlSeconds,
  });

  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${signingInput}.${sigB64}`;
}

export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}
