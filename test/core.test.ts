import { describe, expect, it } from 'vitest';
import {
  checksumStatus,
  classify,
  compareAddresses,
  detectFamily,
  findLookalikes,
  formatOdds,
  sameAddress,
  toChecksumAddress,
} from '../src/index.js';
import { FRIEND, POISON } from './fixtures.js';

describe('detectFamily', () => {
  it.each([
    ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', 'evm'],
    ['TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 'tron'],
    ['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'bitcoin'],
    ['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', 'bitcoin'],
    ['So11111111111111111111111111111111111111112', 'solana'],
  ])('%s is %s', (addr, family) => {
    expect(detectFamily(addr)).toBe(family);
  });

  it('rejects garbage', () => {
    expect(detectFamily('hello')).toBeNull();
    expect(detectFamily('0x123')).toBeNull();
    expect(detectFamily('0xZZeb6053F3E94C9b9A09f33669435E7Ef1BeAed')).toBeNull();
  });

  it('respects a family hint', () => {
    expect(detectFamily('So11111111111111111111111111111111111111112', 'tron')).toBeNull();
  });
});

describe('EIP-55 checksum', () => {
  // Test vectors from EIP-55.
  const vectors = [
    '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
    '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
  ];
  it.each(vectors)('%s', (v) => {
    expect(toChecksumAddress(v.toLowerCase())).toBe(v);
    expect(checksumStatus(v)).toBe('valid');
  });
  it('flags a broken checksum', () => {
    expect(checksumStatus('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD')).toBe('invalid');
  });
  it('treats single-case addresses as having no checksum', () => {
    expect(checksumStatus(vectors[0]!.toLowerCase())).toBe('none');
  });
});

describe('compareAddresses', () => {
  it('counts matching characters after 0x, ignoring case', () => {
    const sim = compareAddresses(FRIEND, POISON.toUpperCase().replace('0X', '0x'));
    expect(sim).toMatchObject({ family: 'evm', identical: false, prefix: 4, suffix: 4 });
  });
  it('detects identical addresses in different case', () => {
    expect(compareAddresses(FRIEND, FRIEND.toUpperCase().replace('0X', '0x')).identical).toBe(true);
    expect(sameAddress(FRIEND, FRIEND.toUpperCase().replace('0X', '0x'))).toBe(true);
  });
  it('is case-sensitive for base58', () => {
    const a = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
    const b = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6T';
    expect(sameAddress(a, b)).toBe(false);
  });
  it('never matches across formats', () => {
    expect(compareAddresses(FRIEND, 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t').family).toBeNull();
  });
  it('compares Tron addresses after the leading T', () => {
    const real = 'TQrY8tryqsYVCYS3MFbtffiPp2ccyn4STm';
    const fake = 'TQrY8' + 'b'.repeat(24) + 'n4STm';
    const sim = compareAddresses(real, fake);
    expect(sim).toMatchObject({ family: 'tron', prefix: 4, suffix: 5 });
  });
});

describe('classify and odds', () => {
  it('needs both ends for "dangerous"', () => {
    expect(classify({ family: 'evm', identical: false, prefix: 3, suffix: 3 })).toBe('dangerous');
    expect(classify({ family: 'evm', identical: false, prefix: 4, suffix: 0 })).toBe('suspicious');
    expect(classify({ family: 'evm', identical: false, prefix: 2, suffix: 2 })).toBeNull();
  });
  it('honours custom thresholds', () => {
    expect(classify({ family: 'evm', identical: false, prefix: 3, suffix: 3 }, { minBoth: 4 })).toBeNull();
  });
  it('formats odds', () => {
    expect(formatOdds(16, 8)).toBe('1 in 4.3 billion');
    expect(formatOdds(16, 2)).toBe('1 in 256');
  });
  it('sorts lookalikes strongest first', () => {
    const near = '0x7a3f9c00000000000000000000000000000d2a90';
    const res = findLookalikes(POISON, [near, FRIEND]);
    expect(res.map((r) => r.level)).toEqual(['dangerous', 'dangerous']);
    expect(res[0]!.prefix + res[0]!.suffix).toBeGreaterThanOrEqual(res[1]!.prefix + res[1]!.suffix);
  });
});
