import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractUserDisplayName,
  formatDashboardGreeting,
  resolveAuthGateState,
  shouldPromptFirstLoginMedium,
  shouldShowAuthGate,
  validateDisplayName,
  validateForgotPasswordForm,
  validateSignInForm,
  validateSignUpForm,
} from './authValidation';

test('resolveAuthGateState and shouldShowAuthGate strictly block unauthenticated access with zero bypasses', () => {
  // Initial session check loading -> render monochrome loading screen, never Dashboard
  assert.equal(resolveAuthGateState({ loading: true, hasUser: false }), 'loading');
  assert.equal(shouldShowAuthGate({ loading: true, hasUser: false }), false);

  // Loading even if stale user flag were true -> wait until loading resolves
  assert.equal(resolveAuthGateState({ loading: true, hasUser: true }), 'loading');
  assert.equal(shouldShowAuthGate({ loading: true, hasUser: true }), false);

  // Finished loading with no session -> mandatory AuthScreen (zero offline/guest bypass)
  assert.equal(resolveAuthGateState({ loading: false, hasUser: false }), 'auth');
  assert.equal(shouldShowAuthGate({ loading: false, hasUser: false }), true);

  // Authenticated session active -> allow app views
  assert.equal(resolveAuthGateState({ loading: false, hasUser: true }), 'authenticated');
  assert.equal(shouldShowAuthGate({ loading: false, hasUser: true }), false);
});

test('shouldPromptFirstLoginMedium waits until authenticated, splash done, and cloud settings loaded', () => {
  assert.equal(
    shouldPromptFirstLoginMedium({
      splashDone: true,
      isAuthenticated: false,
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
      isAuthenticated: false,
      authGateOpen: false,
      authLoading: false,
      hasSelectedMedium: false,
      isAutostart: false,
    }),
    false,
  );

  assert.equal(
    shouldPromptFirstLoginMedium({
      splashDone: true,
      isAuthenticated: true,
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
      isAuthenticated: true,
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
      isAuthenticated: true,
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
