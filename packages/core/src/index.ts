import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

interface Sealed {
  iv: string;
  data: string;
  tag: string;
}
export interface Envelope {
  version: 1;
  keyId: string;
  wrapped: Sealed;
  payload: Sealed;
}
export interface KeyProvider {
  activeId: string;
  wrap(key: Buffer, context: string): Sealed;
  unwrap(id: string, wrapped: Sealed, context: string): Buffer;
}
function seal(key: Buffer, value: Buffer, context: string): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(value), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    data: data.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}
function open(key: Buffer, box: Sealed, context: string): Buffer {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(box.iv, 'base64'),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(box.data, 'base64')),
    decipher.final(),
  ]);
}
export class EnvKeyProvider implements KeyProvider {
  constructor(
    readonly activeId: string,
    private readonly keys: Readonly<Record<string, string>>,
  ) {
    this.key(activeId).fill(0);
  }
  private key(id: string) {
    const value = this.keys[id];
    if (typeof value !== 'string' || !/^([A-Za-z0-9+/]{43})=$/.test(value))
      throw new Error('Invalid credential key');
    return Buffer.from(value, 'base64');
  }
  wrap(data: Buffer, context: string) {
    const key = this.key(this.activeId);
    try {
      return seal(
        key,
        data,
        JSON.stringify([1, 'wrap', this.activeId, context]),
      );
    } finally {
      key.fill(0);
    }
  }
  unwrap(id: string, box: Sealed, context: string) {
    const key = this.key(id);
    try {
      return open(key, box, JSON.stringify([1, 'wrap', id, context]));
    } finally {
      key.fill(0);
    }
  }
}
export function encrypt(
  value: Buffer,
  accountId: string,
  provider: KeyProvider,
): Envelope {
  const dataKey = randomBytes(32);
  try {
    return {
      version: 1,
      keyId: provider.activeId,
      wrapped: provider.wrap(dataKey, accountId),
      payload: seal(dataKey, value, JSON.stringify([1, 'payload', accountId])),
    };
  } finally {
    dataKey.fill(0);
  }
}
function withKey<T>(
  box: Envelope,
  accountId: string,
  provider: KeyProvider,
  fn: (key: Buffer) => T,
) {
  if (box.version !== 1) throw new Error('Unsupported envelope version');
  const key = provider.unwrap(box.keyId, box.wrapped, accountId);
  try {
    return fn(key);
  } finally {
    key.fill(0);
  }
}
export function decrypt(
  box: Envelope,
  accountId: string,
  provider: KeyProvider,
) {
  return withKey(box, accountId, provider, (key) =>
    open(key, box.payload, JSON.stringify([1, 'payload', accountId])),
  );
}
export function rotate(
  box: Envelope,
  accountId: string,
  provider: KeyProvider,
): Envelope {
  return withKey(box, accountId, provider, (key) => ({
    ...box,
    keyId: provider.activeId,
    wrapped: provider.wrap(key, accountId),
  }));
}

export function credentialKeyProvider(env: NodeJS.ProcessEnv): EnvKeyProvider {
  const activeId = env.CREDENTIAL_KEY_ID;
  if (!activeId || !env.CREDENTIAL_KEYS_JSON)
    throw new Error('Missing credential key settings');
  let keys: unknown;
  try {
    keys = JSON.parse(env.CREDENTIAL_KEYS_JSON);
  } catch {
    throw new Error('Invalid credential keyring');
  }
  if (!keys || typeof keys !== 'object' || Array.isArray(keys))
    throw new Error('Invalid credential keyring');
  const checked: Record<string, string> = Object.create(null);
  for (const [id, value] of Object.entries(keys)) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value))
      throw new Error('Invalid credential keyring');
    checked[id] = value;
  }
  return new EnvKeyProvider(activeId, checked);
}
