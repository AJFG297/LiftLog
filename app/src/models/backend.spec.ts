import { backendUrlIsValid, basicAuthHeaderValue, parseBasicAuthHeaderValue } from './backend';
import { describe, expect, it } from 'vitest';

describe('basicAuthHeaderValue', () => {
  it('encodes credentials as base64', () => {
    expect(basicAuthHeaderValue('liam', 'hunter2')).toBe('Basic bGlhbTpodW50ZXIy');
  });
});

describe('parseBasicAuthHeaderValue', () => {
  it('round trips credentials', () => {
    const cases: [string, string][] = [
      ['liam', 'hunter2'],
      ['liam', ''],
      ['liam', 'pass:with:colons'],
      ['ünïcode', 'påsswörd'],
    ];
    for (const [username, password] of cases) {
      expect(parseBasicAuthHeaderValue(basicAuthHeaderValue(username, password))).toEqual({ username, password });
    }
  });

  it('is case insensitive about the scheme', () => {
    expect(parseBasicAuthHeaderValue('basic bGlhbTpodW50ZXIy')).toEqual({ username: 'liam', password: 'hunter2' });
  });

  it('rejects values that are not basic auth', () => {
    expect(parseBasicAuthHeaderValue('Bearer bGlhbTpodW50ZXIy')).toBeUndefined();
    expect(parseBasicAuthHeaderValue('Basic not valid base64!')).toBeUndefined();
    expect(parseBasicAuthHeaderValue(`Basic ${Buffer.from('nocolon').toString('base64')}`)).toBeUndefined();
    expect(parseBasicAuthHeaderValue('')).toBeUndefined();
  });
});

describe('backendUrlIsValid', () => {
  it.each([
    'https://api.liftlog.online',
    'https://liftlog.online',
    'https://API.LIFTLOG.ONLINE.',
    'https://forza.example@api.liftlog.online',
    'ftp://forza.example.com',
    'https://',
    'forza.example.com',
  ])('rejects %s', (url) => {
    expect(backendUrlIsValid(url)).toBe(false);
  });

  it.each([
    ' https://forza.example.com/path ',
    'https://notliftlog.online',
    'https://liftlog.online.forza.example.com',
    'http://localhost:5264',
    'http://127.0.0.1:5264',
    'http://10.0.2.2:5264',
  ])('accepts %s', (url) => {
    expect(backendUrlIsValid(url)).toBe(true);
  });
});
