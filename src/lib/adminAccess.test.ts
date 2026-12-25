import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRevokeAdmin,
  mapAdminRpcError,
  normalizeAdminEntries,
  shouldShowAdminAccessSection,
  validateGrantAdminEmail,
} from './adminAccess';

test('shouldShowAdminAccessSection strictly hides Admin Access from non-admins and signed-out users', () => {
  assert.equal(
    shouldShowAdminAccessSection({
      supabaseConfigured: true,
      isAuthenticated: true,
      isAdmin: true,
    }),
    true,
  );
  assert.equal(
    shouldShowAdminAccessSection({
      supabaseConfigured: true,
      isAuthenticated: true,
      isAdmin: false,
    }),
    false,
  );
  assert.equal(
    shouldShowAdminAccessSection({
      supabaseConfigured: true,
      isAuthenticated: false,
      isAdmin: true,
    }),
    false,
  );
  assert.equal(
    shouldShowAdminAccessSection({
      supabaseConfigured: false,
      isAuthenticated: true,
      isAdmin: true,
    }),
    false,
  );
});

test('validateGrantAdminEmail normalizes email and rejects blank or invalid addresses', () => {
  assert.deepEqual(validateGrantAdminEmail('   '), {
    valid: false,
    error: 'Enter your email address.',
  });
  assert.deepEqual(validateGrantAdminEmail('not-an-email'), {
    valid: false,
    error: 'Enter a valid email address.',
  });
  assert.deepEqual(validateGrantAdminEmail('  Admin.User@Example.COM  '), {
    valid: true,
    email: 'admin.user@example.com',
  });
});

test('canRevokeAdmin blocks self-revocation and invalid UUIDs', () => {
  const selfId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';

  assert.equal(canRevokeAdmin(selfId, selfId), false);
  assert.equal(canRevokeAdmin(selfId, selfId.toUpperCase()), false);
  assert.equal(canRevokeAdmin(selfId, 'not-a-uuid'), false);
  assert.equal(canRevokeAdmin(null, otherId), false);
  assert.equal(canRevokeAdmin(selfId, otherId), true);
});

test('normalizeAdminEntries deduplicates rows, marks current user, and sorts self first', () => {
  const selfId = '11111111-1111-4111-8111-111111111111';
  const otherIdA = '22222222-2222-4222-8222-222222222222';
  const otherIdB = '33333333-3333-4333-8333-333333333333';

  const entries = normalizeAdminEntries(
    [
      {
        user_id: otherIdB,
        email: 'zara@al27.lk',
        display_name: '  Zara  ',
        created_at: '2026-12-24T00:00:00Z',
      },
      {
        user_id: selfId,
        email: 'owner@al27.lk',
        display_name: '   ',
        created_at: '2026-12-20T00:00:00Z',
      },
      {
        user_id: otherIdA,
        email: 'amila@al27.lk',
        created_at: '2026-12-22T00:00:00Z',
      },
      // Duplicate row and malformed row ignored
      {
        user_id: otherIdA,
        email: 'amila@al27.lk',
        created_at: '2026-12-22T00:00:00Z',
      },
      { user_id: '', email: 'missing-id@al27.lk' },
    ],
    selfId,
  );

  assert.equal(entries.length, 3);
  assert.deepEqual(
    entries.map((e) => ({ email: e.email, displayName: e.displayName, isSelf: e.isSelf })),
    [
      { email: 'owner@al27.lk', displayName: null, isSelf: true },
      { email: 'amila@al27.lk', displayName: null, isSelf: false },
      { email: 'zara@al27.lk', displayName: 'Zara', isSelf: false },
    ],
  );
});

test('mapAdminRpcError translates known Postgres RPC error codes into clear messages', () => {
  assert.equal(
    mapAdminRpcError('USER_NOT_FOUND'),
    'No registered account found for that email.',
  );
  assert.equal(
    mapAdminRpcError('CANNOT_REVOKE_SELF'),
    'You cannot remove your own admin access.',
  );
  assert.equal(
    mapAdminRpcError('NOT_AUTHORIZED'),
    'Admin permission required for this action.',
  );
  assert.match(
    mapAdminRpcError('Could not find the function public.list_app_admins in the schema cache'),
    /SQL migration/i,
  );
});
