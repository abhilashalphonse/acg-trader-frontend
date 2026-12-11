import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import process from 'node:process';
import { chromium, devices, webkit } from 'playwright';
import { createServer } from 'vite';

const mobile = process.env.ACG_TEST_WEBKIT === '1';
process.env.VITE_ACG_SUPABASE_AUTH_ENABLED = 'true';
process.env.VITE_ACG_TRADER_API_BASE = 'http://127.0.0.1:65534';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false } });
const provider = 'https://mwkwvchaqjqtyfgmialk.supabase.co';
const email = 'trader-qa@example.test';
const password = 'browser-only-test-password';
const token = { access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_in: 3600 };
const privateError = 'Internal auth trace must never appear in the form';
const pkceChallenge = verifier => createHash('sha256').update(verifier).digest('base64url');

let browser;
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  const callback = origin + '/auth/callback';
  browser = mobile ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext(mobile ? devices['iPhone 13'] : {});
  let page = await context.newPage();
  page.setDefaultTimeout(15000);
  const failures = [];
  let signupChallenge;
  let recoveryChallenge;
  let googleChallenge;
  let loggedIn = false;
  let passwordUpdated = false;
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const json = (body, status = 200) => route.fulfill({
      status,
      headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' },
      json: body,
    });
    if (url.origin === 'http://127.0.0.1:65534') {
      if (url.pathname === '/v1/auth/personal/demo') {
        assert.equal(request.headers().authorization, 'Bearer fixture-access');
        assert.deepEqual(request.postDataJSON(), {});
        loggedIn = true;
        return json({
          accessToken: 'fixture-trader-session', expiresAt: new Date(Date.now() + 3600000).toISOString(),
          session: { id: 'fixture-session', tenantId: 'fixture-tenant', accountIds: ['fixture-account'], authMethod: 'SUPABASE' },
        });
      }
      return json({ error: { code: 'UNAUTHENTICATED' } }, 401);
    }
    if (url.origin !== provider) return route.abort();
    try {
      if (url.pathname === '/auth/v1/authorize') {
        assert.equal(url.searchParams.get('provider'), 'google');
        assert.equal(url.searchParams.get('redirect_to'), callback);
        assert.equal(url.searchParams.get('code_challenge_method'), 's256');
        googleChallenge = url.searchParams.get('code_challenge');
        return route.fulfill({
          contentType: 'text/html',
          body: `<script>location.replace(${JSON.stringify(callback + '?code=fixture-google-code')})</script>`,
        });
      }
      const body = request.postDataJSON();
      assert.equal(request.headers().apikey.startsWith('sb_publishable_'), true);
      if (url.pathname === '/auth/v1/signup' || url.pathname === '/auth/v1/recover') {
        assert.equal(url.searchParams.get('redirect_to'), callback);
        assert.equal(body.email, email);
        assert.equal(body.code_challenge_method, 's256');
        assert.match(body.code_challenge, /^[\w-]{43}$/);
        if (url.pathname.endsWith('/signup')) {
          assert.equal(body.password, password);
          signupChallenge = body.code_challenge;
        } else recoveryChallenge = body.code_challenge;
        return json({});
      }
      if (url.searchParams.get('grant_type') === 'password') {
        assert.equal(body.email, email);
        if (body.password !== password) {
          return json({ code: 400, error_code: 'invalid_credentials', msg: privateError }, 400);
        }
        return json(token);
      }
      if (url.searchParams.get('grant_type') === 'pkce') {
        const challenges = {
          'fixture-signup-code': signupChallenge,
          'fixture-recovery-code': recoveryChallenge,
          'fixture-google-code': googleChallenge,
        };
        assert.equal(pkceChallenge(body.code_verifier), challenges[body.auth_code]);
        return json(token);
      }
      if (url.pathname === '/auth/v1/user') {
        assert.equal(request.method(), 'PUT');
        assert.equal(request.headers().authorization, 'Bearer fixture-access');
        assert.equal(body.password, password);
        passwordUpdated = true;
        return json({});
      }
      assert.fail('Unexpected auth request ' + url.pathname);
    } catch (error) {
      failures.push(error.message);
      return json({ message: 'Fixture assertion failed' }, 500);
    }
  });

  const open = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  const submit = name => page.locator('button[type=submit]').filter({ hasText: name }).click();
  const fillCredentials = async value => {
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(value);
  };
  const assertTerminal = async () => {
    await page.waitForURL(origin + '/terminal');
    assert.ok(loggedIn, 'Browser must exchange the provider session for a Trader demo session');
    loggedIn = false;
  };

  await open('/signup');
  await fillCredentials(password);
  await submit('Create account');
  const signupResult = page.getByRole('heading', { name: 'Check your email.' })
    .or(page.getByRole('alert'));
  await signupResult.waitFor();
  assert.equal(await signupResult.textContent(), 'Check your email.');
  const signupPage = page;
  assert.deepEqual(await signupPage.evaluate(() => {
    const flow = JSON.parse(localStorage.getItem('acg-trader-supabase-signup-pkce-v1'));
    return Object.keys(flow).sort();
  }), ['createdAt', 'kind', 'verifier']);

  const separateBrowser = await browser.newContext();
  try {
    const otherPage = await separateBrowser.newPage();
    const providerRequests = [];
    await otherPage.route(provider + '/**', route => {
      providerRequests.push(route.request().method());
      return route.abort();
    });
    await otherPage.goto(origin + '/auth/callback?code=confirmation-from-another-browser', { waitUntil: 'domcontentloaded' });
    await otherPage.getByText('This link can’t sign you in here. If your email is confirmed, log in with your password.').waitFor();
    assert.deepEqual(providerRequests, []);
    assert.equal(new URL(otherPage.url()).search, '');
  } finally { await separateBrowser.close(); }

  page = await context.newPage();
  page.setDefaultTimeout(15000);
  await open('/auth/callback?code=fixture-signup-code');
  await assertTerminal();
  assert.equal(await signupPage.evaluate(() => localStorage.getItem('acg-trader-supabase-signup-pkce-v1')), null);
  await signupPage.close();

  await open('/auth/callback#error_code=otp_expired&error_description=private-provider-message');
  await page.getByText('This link expired or was already used. If your email is confirmed, log in with your password.').waitFor();
  assert.equal(new URL(page.url()).hash, '');

  await open('/login');
  await fillCredentials('wrong-password');
  await submit('Log in');
  const alert = page.getByRole('alert');
  await alert.waitFor();
  assert.equal(await alert.textContent(), 'The email or password is incorrect.');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await submit('Log in');
  await assertTerminal();

  await open('/forgot-password');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await submit('Send recovery link');
  await heading('Check your inbox.');
  await open('/auth/callback?code=fixture-recovery-code');
  await heading('Set a new password');
  assert.equal(new URL(page.url()).search, '');
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Confirm new password', { exact: true }).fill(password);
  await submit('Update password');
  await heading('Password updated.');
  assert.ok(passwordUpdated);

  await open('/login');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await assertTerminal();
  assert.ok(googleChallenge);
  await open('/auth/callback?error=unexpected&error_description=private-provider-message');
  await alert.waitFor();
  assert.equal(await alert.textContent(), 'We couldn’t complete sign-in. Please start again.');
  assert.equal(new URL(page.url()).search, '');
  assert.deepEqual(failures, []);
  console.log(`${mobile ? 'iPhone WebKit' : 'Desktop Chrome'} standalone signup, login, recovery, and Google callback passed`);
} finally {
  await browser?.close();
  await server.close();
}
