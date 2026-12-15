import { jwtSecret } from './jwt-secret';
import {
  allowedDomains,
  companyFromEmail,
  domainAllowed,
  initialsOf,
  nameFromEmail,
  normalizeEmail,
  passwordProblem,
} from './email';
import { hashPassword, verifyPassword } from './password';

describe('auth helpers', () => {
  it('normalizes emails and rejects junk', () => {
    expect(normalizeEmail('  Bat.B@TechPack.MN ')).toBe('bat.b@techpack.mn');
    expect(normalizeEmail('no-at-sign')).toBeNull();
    expect(normalizeEmail('a b@x.mn')).toBeNull();
    expect(normalizeEmail(42)).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
  });

  it('allows only listed domains', () => {
    const domains = allowedDomains({
      ALLOWED_EMAIL_DOMAINS: ' @Techpack.mn, mcst.mn ',
    });
    expect(domains).toEqual(['techpack.mn', 'mcst.mn']);
    expect(domainAllowed('a@techpack.mn', domains)).toBe(true);
    expect(domainAllowed('a@evil.techpack.mn', domains)).toBe(false);
    expect(domainAllowed('a@gmail.com', domains)).toBe(false);
    expect(allowedDomains({})).toEqual([]);
  });

  it('allows a whole TLD with a leading dot or *.', () => {
    const domains = allowedDomains({ ALLOWED_EMAIL_DOMAINS: '.mn' });
    expect(domainAllowed('bat-orgil.b@techpack.mn', domains)).toBe(true);
    expect(domainAllowed('a@mcst.mn', domains)).toBe(true);
    expect(domainAllowed('a@gmail.com', domains)).toBe(false);
    expect(domainAllowed('a@evil.mn.com', domains)).toBe(false);
    expect(domainAllowed('a@mn', domains)).toBe(false);
    expect(allowedDomains({ ALLOWED_EMAIL_DOMAINS: '*.mn' })).toEqual(['.mn']);
    expect(allowedDomains({ ALLOWED_EMAIL_DOMAINS: '., *.' })).toEqual([]);
  });

  it('checks password rules', () => {
    expect(passwordProblem('abc')).toBeTruthy();
    expect(passwordProblem('123456789')).toBeTruthy();
    expect(passwordProblem(1234)).toBeTruthy();
    expect(passwordProblem('1234')).toBeNull();
    expect(passwordProblem('    ')).toBeNull();
    expect(passwordProblem('abcd1234')).toBeNull();
  });

  it('hashes passwords with a salt and verifies them', () => {
    const a = hashPassword('correct horse');
    expect(a).not.toBe(hashPassword('correct horse'));
    expect(verifyPassword('correct horse', a)).toBe(true);
    expect(verifyPassword('wrong horse', a)).toBe(false);
    expect(verifyPassword('x', 'garbage')).toBe(false);
  });

  it('derives a display name and initials from the email', () => {
    expect(nameFromEmail('bat-orgil.b@techpack.mn')).toBe('Bat-Orgil B');
    expect(nameFromEmail('sarnai@techpack.mn')).toBe('Sarnai');
    expect(initialsOf('Bat-Orgil B')).toBe('BO');
    expect(initialsOf('')).toBe('?');
  });

  it('requires JWT_SECRET in production', () => {
    expect(() => jwtSecret({ NODE_ENV: 'production' })).toThrow();
    expect(jwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'x' })).toBe('x');
    expect(jwtSecret({ NODE_ENV: 'development' })).toBeTruthy();
  });

  it('companyFromEmail: домэйнээс компанийн код, бусад домэйн AA', () => {
    expect(companyFromEmail('erdenebaatar.a@artiors.mn')).toBe('AA');
    expect(companyFromEmail('a@eschool.mn')).toBe('ESCHOOL');
    expect(companyFromEmail('a@MCST.mn')).toBe('MCST');
    expect(companyFromEmail('a@techpack.mn')).toBe('TPG');
    expect(companyFromEmail('a@pickpack.mn')).toBe('AA');
    expect(companyFromEmail('a@freshpack.mn')).toBe('AA');
  });
});
