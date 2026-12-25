import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractUserDisplayName,
  formatDashboardGreeting,
  shouldPromptFirstLoginMedium,
  shouldShowAuthGate,
  validateDisplayName,
  validateForgotPasswordForm,
  validateSignInForm,
  validateSignUpForm,
} from './authValidation';

test('shouldShowAuthGate opens automatically only when Supabase is configured and signed out', () => {
  // Missing env vars (AI Studio preview) -> stays local-only
  assert.equal(
    shouldShowAuthGate({
      configured: false,
      loading: false,
      hasUser: false,
      continuedOffline: false,
      manualOpen: false,
    }),
    false,
  );

  // Configured + loading session -> do not flash auth gate yet
  assert.equal(
    shouldShowAuthGate({
      configured: true,
      loading: true,
      hasUser: false,
      continuedOffline: false,
      manualOpen: false,
    }),
    false,
  );

  // Configured + ready + signed out -> show AuthScreen
  assert.equal(
    shouldShowAuthGate({
      configured: true,
      loading: false,
      hasUser: false,
      continuedOffline: false,
      manualOpen: false,
    }),
    true,
  );

  // Configured + user chose Continue Offline -> hide AuthScreen
  assert.equal(
    shouldShowAuthGate({
      configured: true,
      loading: false,
      hasUser: false,
      continuedOffline: true,
      manualOpen: false,
    }),
    false,
  );

  // Configured + signed in -> hide AuthScreen
  assert.equal(
    shouldShowAuthGate({
      configured: true,
      loading: false,
      hasUser: true,
      continuedOffline: false,
      manualOpen: false,
    }),
    false,
  );

  // Manually opened from Settings -> always show AuthScreen
  assert.equal(
    shouldShowAuthGate({
      configured: false,
      loading: false,
      hasUser: false,
      continuedOffline: true,
      manualOpen: true,
    }),
    true,
  );
});

test('shouldPromptFirstLoginMedium waits until splash and AuthScreen are dismissed', () => {
  assert.equal(
    shouldPromptFirstLoginMedium({
      splashDone: true,
      authGateOpen: true,
      authLoading: false,
      hasSelectedMedium: false,
      isAutostart: false,
    }),
    false,
  );

  assert.equal(
    shouldPromptFirstLoginMedium({
      splashDone: true,
      authGateOpen: false,
      authLoading: false,
      hasSelectedMedium: false,
      isAutostart: false,
    }),
    true,
  );

  assert.equal(
    shouldPromptFirstLoginMedium({
      splashDone: true,
      authGateOpen: false,
      authLoading: false,
      cloudSettingsLoading: true,
      hasSelectedMedium: false,
      isAutostart: false,
    }),
    false,
  );

  assert.equal(
    shouldPromptFirstLoginMedium({
      splashDone: true,
      authGateOpen: false,
      authLoading: false,
      cloudSettingsLoading: false,
      hasSelectedMedium: true,
      isAutostart: false,
    }),
    false,
  );
});

test('validateSignInForm checks email format and password length', () => {
  assert.deepEqual(validateSignInForm('', 'secret123'), {
    valid: false,
    error: 'Enter your email address.',
  });
  assert.deepEqual(validateSignInForm('not-an-email', 'secret123'), {
    valid: false,
    error: 'Enter a valid email address.',
  });
  assert.deepEqual(validateSignInForm('user@lockin27.lk', '12345'), {
    valid: false,
    error: 'Password must be at least 6 characters.',
  });
  assert.deepEqual(validateSignInForm('  user@lockin27.lk ', '123456'), {
    valid: true,
    email: 'user@lockin27.lk',
  });
});

test('validateSignUpForm requires name, valid email, min 6 chars, and matching confirm password', () => {
  assert.deepEqual(validateSignUpForm('   ', 'student@al27.lk', 'secret123', 'secret123'), {
    valid: false,
    error: 'Enter your name.',
  });
  assert.deepEqual(validateSignUpForm('Kavindu', 'student@al27.lk', 'abc', 'abc'), {
    valid: false,
    error: 'Password must be at least 6 characters.',
  });
  assert.deepEqual(validateSignUpForm('Kavindu', 'student@al27.lk', 'secret123', 'secret456'), {
    valid: false,
    error: 'Passwords do not match.',
  });
  assert.deepEqual(validateSignUpForm('  Kavindu   Perera ', 'student@al27.lk', 'secret123', 'secret123'), {
    valid: true,
    name: 'Kavindu Perera',
    email: 'student@al27.lk',
  });
});

test('validateDisplayName, extractUserDisplayName, and formatDashboardGreeting handle names cleanly without email leakage', () => {
  assert.deepEqual(validateDisplayName('   '), {
    valid: false,
    error: 'Enter your name.',
  });
  assert.deepEqual(validateDisplayName('  Senuwara  '), {
    valid: true,
    name: 'Senuwara',
  });

  assert.equal(extractUserDisplayName({ display_name: '  Pulsika  ' }), 'Pulsika');
  assert.equal(extractUserDisplayName({ full_name: 'Nethmi Silva' }), 'Nethmi Silva');
  assert.equal(extractUserDisplayName({ email: 'secret@example.com' }), null);
  assert.equal(extractUserDisplayName({ display_name: '   ' }), null);
  assert.equal(extractUserDisplayName(null), null);

  assert.equal(formatDashboardGreeting('Pulsika'), 'Hi Pulsika!');
  assert.equal(formatDashboardGreeting('  Pulsika  '), 'Hi Pulsika!');
  assert.equal(formatDashboardGreeting(null), 'Hi');
  assert.equal(formatDashboardGreeting('   '), 'Hi');
});

test('validateForgotPasswordForm validates email address', () => {
  assert.deepEqual(validateForgotPasswordForm('bad'), {
    valid: false,
    error: 'Enter a valid email address.',
  });
  assert.deepEqual(validateForgotPasswordForm('student@al27.lk'), {
    valid: true,
    email: 'student@al27.lk',
  });
});
