import type { AuthSessionPayload } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Ephemeral fallback used only for JWT session signing in local preview when SESSION_SECRET is unset.
let ephemeralSessionSecret: string | null = null;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export class MissingEncryptionKeyError extends Error {
  readonly code = 'ENCRYPTION_KEY_MISSING';

  constructor(
    message = 'Server encryption key is not configured. Set SESSION_ENCRYPTION_KEY (or ENCRYPTION_KEY, MASTER_BRIDGE_SECRET, or JWT_SECRET) in Cloudflare Worker secrets.'
  ) {
    super(message);
    this.name = 'MissingEncryptionKeyError';
  }
}

export interface EncryptionEnvLike {
  SESSION_ENCRYPTION_KEY?: string;
  ENCRYPTION_KEY?: string;
  MASTER_BRIDGE_SECRET?: string;
  JWT_SECRET?: string;
}

const ENCRYPTION_ENV_ORDER: Array<keyof EncryptionEnvLike> = [
  'SESSION_ENCRYPTION_KEY',
  'ENCRYPTION_KEY',
  'MASTER_BRIDGE_SECRET',
  'JWT_SECRET',
];

function decodeEncodedBytes(input: string): Uint8Array {
  const clean = input.trim();
  if (/^[0-9a-f]+$/i.test(clean) && clean.length % 2 === 0 && clean.length >= 24) {
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return fromBase64Url(clean);
}

export function describeEncryptionSecretSource(envOrSecret?: string | EncryptionEnvLike): string {
  if (typeof envOrSecret === 'string') {
    return envOrSecret.trim() ? 'direct_secret' : 'missing';
  }
  if (envOrSecret && typeof envOrSecret === 'object') {
    for (const key of ENCRYPTION_ENV_ORDER) {
      const val = envOrSecret[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return key;
      }
    }
  }
  return 'missing';
}

export function resolveEncryptionSecret(envOrSecret?: string | EncryptionEnvLike): string {
  if (typeof envOrSecret === 'string') {
    if (envOrSecret.trim().length > 0) {
      return envOrSecret.trim();
    }
  } else if (envOrSecret && typeof envOrSecret === 'object') {
    for (const key of ENCRYPTION_ENV_ORDER) {
      const val = envOrSecret[key];
      if (typeof val === 'string' && val.trim().length > 0) {
        return val.trim();
      }
    }
  }

  throw new MissingEncryptionKeyError();
}

export function resolveSessionSecret(envSecret?: string): string {
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (!ephemeralSessionSecret) {
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    ephemeralSessionSecret = toBase64Url(raw);
  }
  return ephemeralSessionSecret;
}

async function computeKeyVersionTag(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`telesync-kv1:${secret}`));
  return toHex(new Uint8Array(digest)).slice(0, 8);
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', hashBuffer, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(
  plaintext: string,
  envOrSecret?: string | EncryptionEnvLike
): Promise<string> {
  const secret = resolveEncryptionSecret(envOrSecret);
  const [key, keyTag] = await Promise.all([deriveAesKey(secret), computeKeyVersionTag(secret)]);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(plaintext)
  );
  return `kv1:${keyTag}:${toBase64Url(iv)}:${toBase64Url(new Uint8Array(cipherBuffer))}`;
}

export async function decryptSecret(
  encryptedPayload: string,
  envOrSecret?: string | EncryptionEnvLike
): Promise<string> {
  const parts = encryptedPayload.trim().split(':');
  let storedKeyTag: string | null = null;
  let ivRaw: string;
  let cipherRaw: string;

  if (parts.length === 4 && parts[0] === 'kv1' && parts[1] && parts[2] && parts[3]) {
    storedKeyTag = parts[1];
    ivRaw = parts[2];
    cipherRaw = parts[3];
  } else if (parts.length === 3 && parts[0] === 'v1' && parts[1] && parts[2]) {
    ivRaw = parts[1];
    cipherRaw = parts[2];
  } else if (parts.length === 2 && parts[0] && parts[1]) {
    ivRaw = parts[0];
    cipherRaw = parts[1];
  } else {
    throw new Error(`Invalid encrypted secret format (segments=${parts.length})`);
  }

  const secret = resolveEncryptionSecret(envOrSecret);
  const activeKeyTag = await computeKeyVersionTag(secret);
  if (storedKeyTag && storedKeyTag !== activeKeyTag) {
    const keySource = describeEncryptionSecretSource(envOrSecret);
    throw new Error(
      `Encryption key mismatch (storedTag=${storedKeyTag}, activeSource=${keySource}, activeTag=${activeKeyTag})`
    );
  }

  const iv = decodeEncodedBytes(ivRaw);
  const cipherBytes = decodeEncodedBytes(cipherRaw);
  const key = await deriveAesKey(secret);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipherBytes as BufferSource
  );
  return decoder.decode(plainBuffer);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256:100000:${toBase64Url(salt)}:${toBase64Url(new Uint8Array(derivedBits))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 500_000) {
    return false;
  }
  const salt = fromBase64Url(parts[2]);
  const expected = fromBase64Url(parts[3]);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return timingSafeEqualBytes(new Uint8Array(derivedBits), expected);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signSessionToken(
  payload: Omit<AuthSessionPayload, 'iat' | 'exp'>,
  envSecret?: string,
  ttlSeconds = 60 * 60 * 24 * 7
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AuthSessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = toBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(fullPayload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey(resolveSessionSecret(envSecret));
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sigBuffer))}`;
}

export async function verifySessionToken(
  token: string,
  envSecret?: string
): Promise<AuthSessionPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const key = await importHmacKey(resolveSessionSecret(envSecret));
    const expectedBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
    const expectedBytes = new Uint8Array(expectedBuffer);
    const providedBytes = fromBase64Url(sigB64);
    if (!timingSafeEqualBytes(expectedBytes, providedBytes)) {
      return null;
    }
    const payload = JSON.parse(decoder.decode(fromBase64Url(payloadB64))) as AuthSessionPayload;
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function verifyHmacSha256Hex(
  rawBody: string,
  signatureHex: string,
  secret: string
): Promise<boolean> {
  if (!secret || !signatureHex) return false;
  const key = await importHmacKey(secret);
  const expectedBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  const expectedHex = toHex(new Uint8Array(expectedBuffer));
  const normalized = signatureHex.trim().toLowerCase().replace(/^sha256=/, '');
  if (expectedHex.length !== normalized.length) return false;
  return timingSafeEqualBytes(encoder.encode(expectedHex), encoder.encode(normalized));
}

export function maskCredential(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 8) {
    return `${clean.slice(0, 2)}••••`;
  }
  return `${clean.slice(0, 5)}••••${clean.slice(-4)}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return toHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(value: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return toHex(new Uint8Array(sig));
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  return timingSafeEqualBytes(bytesA, bytesB);
}

export function generateId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${toHex(bytes)}`;
}
