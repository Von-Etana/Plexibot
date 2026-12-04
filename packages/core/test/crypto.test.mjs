import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encrypt, decrypt, rotate, EnvKeyProvider } from '../src/index.ts';
const keys = {
  old: randomBytes(32).toString('base64'),
  current: randomBytes(32).toString('base64'),
};
const old = new EnvKeyProvider('old', keys),
  current = new EnvKeyProvider('current', keys);
const box = encrypt(Buffer.from('synthetic'), 'account', old);
test('round trip', () =>
  assert.equal(decrypt(box, 'account', old).toString(), 'synthetic'));
for (const field of ['wrapped', 'payload'])
  test('detect tampering in ' + field, () =>
    assert.throws(() =>
      decrypt(
        { ...box, [field]: { ...box[field], data: 'AA==' } },
        'account',
        old,
      ),
    ),
  );
test('reject wrong key and account', () => {
  assert.throws(() =>
    decrypt(box, 'account', new EnvKeyProvider('old', { old: keys.current })),
  );
  assert.throws(() => decrypt(box, 'other', old));
});
test('rotate without rewriting payload', () => {
  const updated = rotate(box, 'account', current);
  assert.deepEqual(updated.payload, box.payload);
  assert.equal(
    decrypt(
      updated,
      'account',
      new EnvKeyProvider('current', { current: keys.current }),
    ).toString(),
    'synthetic',
  );
});

test('constructs a provider from worker environment and rejects malformed keyrings', async () => {
  const { credentialKeyProvider } = await import('../src/index.ts');
  assert.equal(
    decrypt(
      box,
      'account',
      credentialKeyProvider({
        CREDENTIAL_KEY_ID: 'old',
        CREDENTIAL_KEYS_JSON: JSON.stringify(keys),
      }),
    ).toString(),
    'synthetic',
  );
  for (const value of ['[]', 'null', 'invalid', '{"old":"bad"}'])
    assert.throws(() =>
      credentialKeyProvider({
        CREDENTIAL_KEY_ID: 'old',
        CREDENTIAL_KEYS_JSON: value,
      }),
    );
});
