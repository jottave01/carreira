import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeEmail,
  signInWithEmailPassword,
  validateLoginCredentials,
} from './authService';

test('normalizeEmail trims whitespace and lowercases email', () => {
  assert.equal(normalizeEmail('  Tecnico@Brasileirao.COM  '), 'tecnico@brasileirao.com');
});

test('validateLoginCredentials rejects empty or malformed email and short password', () => {
  const empty = validateLoginCredentials('', '');
  assert.equal(empty.valid, false);
  assert.ok(empty.emailError);
  assert.ok(empty.passwordError);

  const badEmail = validateLoginCredentials('nao-e-email', '123456');
  assert.equal(badEmail.valid, false);
  assert.ok(badEmail.emailError);
  assert.equal(badEmail.passwordError, undefined);

  const shortPass = validateLoginCredentials('tecnico@clube.com', '123');
  assert.equal(shortPass.valid, false);
  assert.equal(shortPass.emailError, undefined);
  assert.ok(shortPass.passwordError);
});

test('validateLoginCredentials accepts valid email and password with >= 6 chars', () => {
  const ok = validateLoginCredentials('tecnico@flamengo.com', 'segredo123');
  assert.equal(ok.valid, true);
  assert.equal(ok.emailError, undefined);
  assert.equal(ok.passwordError, undefined);
});

test('signInWithEmailPassword returns error on invalid credentials and deterministic session on valid local login', async () => {
  const fail = await signInWithEmailPassword('invalido', '123');
  assert.equal(fail.ok, false);
  assert.ok(fail.error);

  const ok1 = await signInWithEmailPassword('  Treinador@SerieA.com ', 'senha123');
  const ok2 = await signInWithEmailPassword('treinador@seriea.com', 'senha123');
  assert.equal(ok1.ok, true);
  assert.ok(ok1.session);
  assert.equal(ok1.session.email, 'treinador@seriea.com');
  assert.equal(ok1.session.nickname, null);
  assert.equal(ok1.session.userId, ok2.session?.userId);
});
