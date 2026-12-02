import { createHash, timingSafeEqual } from 'node:crypto';

export interface MemberCredential { memberId: string; token: string }
const digest = (value: string) => createHash('sha256').update(value).digest();

// Pre-provisioned local-demo credentials, not a login/token-issuance service.
export function createMemberAuthenticator(credentials: readonly MemberCredential[]) {
  if (!Array.isArray(credentials) || credentials.length === 0) throw new Error('Provide member credentials');
  const members = new Set<string>(), tokens = new Set<string>();
  const entries = credentials.map(item => {
    if (!item || typeof item.memberId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.memberId)
        || typeof item.token !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(item.token)
        || members.has(item.memberId) || tokens.has(item.token)) throw new Error('Invalid or duplicate member credentials');
    members.add(item.memberId); tokens.add(item.token);
    return { memberId: item.memberId, tokenHash: digest(item.token) };
  });
  return (authorization: string | undefined): string => {
    const match = /^Bearer ([A-Za-z0-9_-]{32,256})$/i.exec(authorization || '');
    const supplied = digest(match?.[1] || '');
    let memberId: string | undefined;
    for (const entry of entries) {
      if (timingSafeEqual(supplied, entry.tokenHash) && match) memberId = entry.memberId;
    }
    if (!memberId) throw Object.assign(new Error('Authentication required'), { status: 401, challenge: 'Bearer' });
    return memberId;
  };
}

export function parseMemberCredentials(value: string): MemberCredential[] {
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new Error('Invalid GYMFLEX_MEMBERS JSON'); }
  if (!Array.isArray(parsed)) throw new Error('GYMFLEX_MEMBERS must be an array');
  // Runtime validation is performed by createMemberAuthenticator, before the server listens.
  return parsed as MemberCredential[];
}
