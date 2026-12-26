import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../src/components/' + path, import.meta.url), 'utf8');
const personal = read('StandaloneAuthPage.jsx');
const layout = read('AuthLayout.jsx');
const native = read('SessionGate.jsx');

test('login starts with the account choice and keeps credentials in the selected route', () => {
  assert.match(personal, /<AuthLayout/);
  assert.match(native, /<AuthLayout/);
  assert.match(layout, /<AccountSwitch account=\{account\}.*[\s\S]*?\{children\}/);
  assert.match(layout, /href="\/login" aria-current=\{account === 'personal'/);
  assert.match(layout, /href="\/login\/broker" aria-current=\{account === 'broker'/);
  assert.doesNotMatch(layout, /ACG Funded|login\/funded/);
  assert.match(native, /<AuthLayout account="broker"/);
  assert.doesNotMatch(native, /role="switch"/);
  assert.match(native, /href="\/login\/funded">\s*Log in with ACG Funded/);
  assert.match(native, /href="\/login\/broker">Change provider/);
  assert.match(layout, /ACG Trader Login/);
  assert.match(layout, /Broker \/ Prop Firm/);
  assert.doesNotMatch(layout, /useTraderAuth|signInPassword|auth\.login/);
  assert.match(layout, /aria-label=\{visible \? 'Hide password' : 'Show password'\}/);
  assert.match(layout, /href="\/terminal"/);
  assert.match(layout, /Continue as guest/);
  assert.match(layout, /<summary>.*Security/);
  assert.match(native, /aria-controls="tenant-help"/);
  assert.match(native, /id="tenant-help" hidden=\{!showHelp\}/);
});

test('personal authentication keeps its own session, recovery and registration', () => {
  assert.doesNotMatch(personal, /One account\. Your entire workspace|Sign in to your trading workspace/);
  assert.match(personal, /loginPersonalDemo\(token\)/);
  assert.match(personal, /browser\.signInPassword\(email, password\)/);
  assert.match(personal, /browser\.signUp\(email, password\)/);
  assert.match(personal, /browser\.signInGoogle\(\)/);
  assert.match(personal, /browser\.recover\(email\)/);
  assert.match(personal, /browser\.changePassword\(password\)/);
  assert.ok(personal.includes('/account-security.html'));
  assert.doesNotMatch(personal, /url\.searchParams\.set\('acg_onboarding_audit'/);
});

test('desktop keeps the editorial artwork and phones prioritize the form', () => {
  const css = read('StandaloneAuthPage.editorial.css');
  const controls = read('StandaloneAuthPage.css');
  const svg = readFileSync(new URL('../public/media/acg-auth-glass-ribbon.svg', import.meta.url), 'utf8');
  assert.match(layout, /Trading\.<br\/>And beyond\./);
  assert.match(layout, /Your markets\. Your tools\. Your workspace\./);
  assert.ok(layout.includes("import './StandaloneAuthPage.editorial.css'"));
  assert.ok(css.includes('/media/acg-auth-glass-ribbon.svg'));
  assert.ok(svg.startsWith('<svg'));
  assert.ok(!svg.includes('<script'));
  assert.match(css, /@media \(max-width: 960px\)[\s\S]*?\.acg-auth-story[^{]*\{ display: none/);
  assert.match(controls, /\.acg-auth-input \{[^}]*font-size: 16px/);
  assert.match(controls, /prefers-reduced-motion: reduce/);
  assert.ok(css.includes('env(safe-area-inset-bottom)'));
});
