import { createHash, timingSafeEqual } from 'node:crypto';

export interface MemberCredential { memberId: string; token: string; expiresAt?: number }
export interface MemberAuthenticatorOptions { now?: () => number }
const digest = (value: string) => createHash('sha256').update(value).digest();

// Pre-provisioned local-demo credentials, not a login/token-issuance service.
export function createMemberAuthenticator(credentials: readonly MemberCredential[], { now = Date.now }: MemberAuthenticatorOptions = {}) {
  if (typeof now !== 'function') throw new TypeError('Credential clock must be a function');
  if (!Array.isArray(credentials) || credentials.length === 0) throw new Error('Provide member credentials');
  const members = new Set<string>(), tokens = new Set<string>();
  const entries = credentials.map(item => {
    if (!item || typeof item.memberId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.memberId)
        || typeof item.token !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(item.token)
        || item.expiresAt !== undefined && (!Number.isSafeInteger(item.expiresAt) || item.expiresAt < 0)
        || members.has(item.memberId) || tokens.has(item.token)) throw new Error('Invalid or duplicate member credentials');
    members.add(item.memberId); tokens.add(item.token);
    return { memberId: item.memberId, tokenHash: digest(item.token), expiresAt: item.expiresAt, revoked: false };
  });
  // Retain digests of all accepted tokens to prevent old credentials being reinstated.
  const usedTokenHashes = new Set(entries.map(entry => entry.tokenHash.toString('hex')));
  const authenticate = (authorization: string | undefined): string => {
    const denied = () => Object.assign(new Error('Authentication required'), { status: 401, challenge: 'Bearer' });
    let instant: number;
    try { instant = now(); } catch { throw denied(); }
    if (!Number.isSafeInteger(instant) || instant < 0) throw denied();
    const match = /^Bearer ([A-Za-z0-9_-]{32,256})$/i.exec(authorization || '');
    const supplied = digest(match?.[1] || '');
    let memberId: string | undefined;
    for (const entry of entries) {
      if (timingSafeEqual(supplied, entry.tokenHash) && match && !entry.revoked && (entry.expiresAt === undefined || instant < entry.expiresAt)) memberId = entry.memberId;
    }
    if (!memberId) throw denied();
    return memberId;
  };
  // Trusted embedding API only. In-memory and sticky for this authenticator instance.
  const revoke = (token: string): boolean => {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) return false;
    const supplied = digest(token);
    let changed = false;
    for (const entry of entries) {
      if (timingSafeEqual(supplied, entry.tokenHash) && !entry.revoked) {
        entry.revoked = true; changed = true;
      }
    }
    return changed;
  };
  // Trusted, synchronous replacement; validate completely before changing the entry.
  const rotate = (oldToken: string, newToken: string, expiresAt?: number): boolean => {
    if (typeof oldToken !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(oldToken)
        || typeof newToken !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(newToken)
        || expiresAt !== undefined && (!Number.isSafeInteger(expiresAt) || expiresAt < 0)) return false;
    const previous = digest(oldToken), replacement = digest(newToken);
    const replacementKey = replacement.toString('hex');
    if (usedTokenHashes.has(replacementKey)) return false;
    const entry = entries.find(item => timingSafeEqual(previous, item.tokenHash));
    if (!entry) return false;
    entry.tokenHash = replacement;
    if (expiresAt !== undefined) entry.expiresAt = expiresAt;
    entry.revoked = false;
    usedTokenHashes.add(replacementKey);
    return true;
  };
  return Object.assign(authenticate, { revoke, rotate });
}

export function parseMemberCredentials(value: string): MemberCredential[] {
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new Error('Invalid GYMFLEX_MEMBERS JSON'); }
  if (!Array.isArray(parsed)) throw new Error('GYMFLEX_MEMBERS must be an array');
  // Runtime validation is performed by createMemberAuthenticator, before the server listens.
  return parsed as MemberCredential[];
}
