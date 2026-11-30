import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url),'utf8');
test('standalone auth uses the approved editorial message without changing session ownership', () => {
 const jsx=read('src/components/StandaloneAuthPage.jsx');
 assert.match(jsx, /Your next chapter/);
 assert.match(jsx, /Trading\.<br\/>And beyond\./);
 assert.match(jsx, /Your markets\. Your tools\. Your workspace\./);
 assert.match(jsx, /ACG ACCOUNT/);
 assert.match(jsx, /Sign in to your trading workspace/);
 assert.match(jsx, /One account\. Your entire workspace/);
 assert.match(jsx, /loginPersonalDemo\(token\)/);
 assert.match(jsx, /browser\.signInPassword\(email, password\)/);
 assert.match(jsx, /browser\.signUp\(email, password\)/);
 assert.match(jsx, /browser\.signInGoogle\(\)/);
 assert.match(jsx, /browser\.recover\(email\)/);
 assert.match(jsx, /browser\.changePassword\(password\)/);
 assert.match(jsx, /href="\/terminal\?acg_connect_prop=1"/);
 assert.match(jsx, /aria-label=\{visible \? 'Hide password' : 'Show password'\}/);
 for (const path of ['/privacy.html','/terms.html','/contact.html','/account-security.html']) {
  assert.ok(jsx.includes(path),path);
 }
});
test('monochrome auth art is standalone and mobile layout prioritizes the form', () => {
 const css=read('src/components/StandaloneAuthPage.editorial.css');
 const svg=read('public/media/acg-auth-glass-ribbon.svg');
 const jsx=read('src/components/StandaloneAuthPage.jsx');
 assert.ok(jsx.includes("import './StandaloneAuthPage.editorial.css'"));
 assert.match(css, /\.acg-auth-panel\{background:transparent;border:0/);
 assert.match(css, /@media\(max-width:760px\)/);
 assert.match(css, /flex-direction:column;align-items:stretch/);
 assert.match(css, /@media\(max-width:390px\)/);
 assert.match(css, /prefers-reduced-motion:reduce/);
 assert.ok(svg.startsWith('<svg'));
 assert.ok(!svg.includes('<script'));
 assert.ok(css.includes('/media/acg-auth-glass-ribbon.svg'));
});