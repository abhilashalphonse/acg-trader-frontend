import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldOpenLandingPreview, shouldOpenStandaloneAuth, shouldOpenPublicHome, canonicalLegacyEntry, authModeForPath, resolveEntrySurface, isBrokerLogin, isNativeAccountLogin, canNavigateWithinEntry } from '../src/landing/landing-routing.js';

test('approved landing preview is opt-in and never intercepts federation or terminal audits', () => {
  assert.equal(shouldOpenLandingPreview(''), false);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=0'), false);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=1'), true);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=1&ticket=federation'), false);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=1&acg_ticket=federation'), false);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=1&acg_login=1'), false);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=1&acg_v4_audit=1'), false);
  assert.equal(shouldOpenLandingPreview('?acg_landing_audit=1&acg_mobile_audit=1'), false);
});

test('public homepage uses V4 design language and current production capability only', () => {
  const html = readFileSync(new URL('../public/acg-landing-v6.html', import.meta.url), 'utf8');
  assert.match(html, /Trading &amp; Beyond/);
  assert.match(html, /<h1 id="acg-hero-heading">Advanced trading\.<\/h1>/);
  assert.match(html, /<p class="acg-cinema-subhead">Chart-first execution\. Risk-based order planning\.<\/p>/);
  assert.match(html, /Chart-first trading platform/);
  assert.match(html, /class="shell acg-cinema-content"/);
  assert.match(html, /id="acg-hero-reveal"/);
  assert.match(html, /href="\/acg-cinema-hero\.css"/);
  assert.match(html, /\.desktop-nav\{border:0;background:none/);
  assert.ok(html.includes('hero.mp4'));
  assert.doesNotMatch(html, /acg-hero-(desktop|mobile)/);
  assert.match(html, /class="acg-cinema-actions"/);
  assert.match(html, /href="\/contact\.html\?topic=enterprise"/);
  assert.match(html, /Start Trading/);
  assert.ok(html.includes('class="btn btn-white" href="/terminal">Explore Markets'));
  assert.ok(html.includes('class="mobile-signin" href="/terminal">Explore Markets'));
  assert.ok(html.includes('class="btn-text" href="/login">Log in'));
  assert.match(html, /For Enterprise/);
  const heroCss = readFileSync(new URL('../public/acg-cinema-hero.css', import.meta.url), 'utf8');
  assert.match(heroCss, /\.acg-cinema\{/);
  assert.match(heroCss, /prefers-reduced-motion:reduce/);
  assert.match(heroCss, /\.acg-cinema-actions\{display:grid;grid-template-columns:1fr/);
  assert.match(heroCss, /header\.site-header\{position:absolute/);
  assert.match(html, /class="acg-cinema-eyebrow"/);

  // Product structure, not editorial chapter badges or slash-numbered headings.
  const markup = html.slice(html.indexOf('<body>'));
  assert.doesNotMatch(markup, /WEB TRADING TERMINAL|\b0[1-4] \/ (?:THE PLATFORM|TRADING WORKFLOW|MARKETS|ACCOUNT ACCESS|CHARTING|EXECUTION|RISK|POSITIONS)/);
  assert.doesNotMatch(markup, /class="(?:micro|feature-num|access-kicker|hero-stage-head|hero-stage-foot)/);
  assert.doesNotMatch(markup, /A FOCUSED TRADING WORKSPACE|CHART-FIRST INTERFACE|DESKTOP PREVIEW/);

  assert.match(html, /class="desktop-nav"/);
  assert.match(html, /class="mobile-nav"/);
  assert.match(html, /min-height:660px/);
  assert.match(html, /color-scheme:dark/);
  assert.match(html, /Simulated trading for authorized accounts/);
  assert.match(html, /not a broker/);
  assert.match(html, /href="\/login\/funded"/);
  assert.match(html, /href="\/login\/broker"/);
  for (const anchor of ['platform', 'features', 'market-intro', 'market-movers', 'access']) {
    assert.ok(html.includes('id="' + anchor + '"'), anchor);
  }
  assert.doesNotMatch(html, /coming soon|in development|roadmap|white label|free tier|futures|options/i);
  assert.match(html, /href="\/signup"/);
  assert.match(html, /href="\/login"/);
  assert.match(html, /id="experience"/);
  assert.match(html, /class="mobile-story"/);
  assert.match(html, /class="market-film"/);
  assert.match(html, /id="market-intro-title">Stocks, Forex and Crypto\.<\/h2>/);
  assert.match(html, /From global currencies to gold and Bitcoin, explore the markets that move the world\./);
  assert.match(html, /Analyze price action, plan trades, and manage your positions—all from one powerful trading workspace\./);
  assert.match(html, /class="market-intro-risk">Simulated trading only\. Instrument availability varies by account\. Trading involves risk\.<\/p>/);
  assert.match(html, /class="market-intro-cta" href="\/terminal" title="Explore the ACG Trader chart workspace">See for yourself<\/a>/);
  assert.ok(html.indexOf('class="market-intro-description"') < html.indexOf('class="market-intro-risk"')
    && html.indexOf('class="market-intro-risk"') < html.indexOf('class="market-intro-cta"'), 'risk disclosure comes before CTA');
  assert.match(html, /href="\/acg-market-intro\.css\?v=20261121-mobile-scale2"/);
  assert.doesNotMatch(html, /class="market-intro-note"|Illustrative market artwork\. The Bitcoin motif/,
    'no artwork disclaimer below the BTC video');
  // Section 3: approved AI identity and prompt content, no fake live action.
  assert.ok(html.includes('href="/acg-ai-section.css"'));
  assert.ok(html.includes('id="ai-section-heading">Think it. Ask it. Trade smarter.</h2>'));
  assert.ok(html.includes('From market questions to structured trade plans. An AI-powered trading experience built around your decisions.'));
  assert.ok(html.includes('class="ai-section-cta" href="#ai-preview">Learn more'));
  assert.ok(html.includes('id="ai-preview"'));
  assert.ok(html.includes('<strong>AI</strong>'));
  assert.ok(html.includes('Analyze XAU/USD. What is the market structure and where is the invalidation?'));
  for (const area of ['Market context','Setup evaluation','Risk planning']) {
    assert.ok(html.includes(area), area);
  }
  assert.ok(html.includes('class="ai-preview-action"'), 'Analyze is a visual example, not a dead button');
  assert.ok(html.includes('Illustrative AI workflow, not live market analysis'));
  assert.ok(html.includes('ai-prism.mp4'));
  assert.ok(!html.includes('INTRODUCING ACG AI'));
  const aiSectionMarkup = html.slice(html.indexOf('<section class="ai-section"'), html.indexOf('</section>', html.indexOf('<section class="ai-section"')));
  assert.ok(!aiSectionMarkup.includes('Concept preview'), 'Section 3 retains its approved AI preview copy');
  assert.ok(!html.includes('Everything around<br/>the trade.'));
  const aiCss = readFileSync(new URL('../public/acg-ai-section.css', import.meta.url), 'utf8');
  assert.ok(aiCss.includes('width:min(520px,100%)'));
  assert.ok(aiCss.includes('max-width:600px'));
  assert.ok(aiCss.includes('max-height:600px'));
  assert.ok(aiCss.includes('prefers-reduced-motion:reduce'));
  assert.doesNotMatch(html, /class="fact-strip"/);
  const heroEnd = html.indexOf('</section>', html.indexOf('class="acg-cinema"'));
  const introStart = html.indexOf('class="market-intro"');
  const featuresStart = html.indexOf('id="features"');
  const aiStart = html.indexOf('class="ai-section"');
  const mobileStart = html.indexOf('class="mobile-story"');
  const terminalStart = html.indexOf('class="terminal-story"');
  const aiConnectionsStart = html.indexOf('class="ai-connect-story"');
  const moversStart = html.indexOf('class="market-movers-story"');
  const accessStart = html.indexOf('class="section access"');
  assert.ok(introStart < aiStart && aiStart < terminalStart && terminalStart < mobileStart && mobileStart < aiConnectionsStart && aiConnectionsStart < moversStart && moversStart < accessStart,
    'Section 7 Market Movers leads directly into account access after removing workflow and catalog');
  assert.ok(!html.includes('class="section workflow"') && !html.includes('class="section markets"'), 'obsolete workflow and markets catalog are removed');
  assert.ok(!html.includes('id="trading"') && !html.includes('id="markets"'), 'removed sections no longer expose dead anchors');
  assert.ok(!html.includes('href="#trading"') && !html.includes('href="#markets"'), 'navigation has no broken section anchors');
  assert.ok(html.includes('href="#market-intro">Markets</a>'), 'markets navigation reaches existing Section 2');
  assert.ok(!html.includes('Trading workflow</a>'), 'obsolete footer navigation link removed');
  assert.ok(html.indexOf('id="access"') < html.indexOf('id="acg-faq"') && html.indexOf('id="acg-faq"') < html.indexOf('<footer class="footer">'), 'FAQ follows account access, before the footer');
  assert.ok(html.includes('href="#acg-faq">FAQs</a>'));
  assert.ok(!html.includes('<section class="final-cta">'));
  assert.ok(html.includes('href="/acg-faq-section.css"'));
  assert.ok(heroEnd < introStart && introStart < featuresStart, 'second section follows hero');
  assert.equal((html.match(/id="acg-three-markets-film"/g) || []).length, 1);
  assert.ok(!html.includes('/media/acg-three-markets.mp4'), 'Replaced market-coins clip is not used');
  const marketCss = readFileSync(new URL('../public/acg-market-intro.css', import.meta.url), 'utf8');
  assert.ok(marketCss.includes('width:min(1140px,100%)'));
  assert.ok(marketCss.includes('object-fit:contain'));
  assert.ok(marketCss.includes('aspect-ratio:1254/674'));
  assert.ok(!marketCss.includes('1254/556'), 'do not crop the top of the BTC video');
  assert.ok(marketCss.includes('position:static;width:100%;height:100%'), 'video renders completely within its native-aspect frame');
  assert.ok(marketCss.includes('border-top:0;border-bottom:0'), 'hero to markets transition must have no divider');
  assert.ok(!marketCss.includes('border-top:1px solid #17171b'), 'no visible market-intro separator');
  assert.ok(marketCss.includes('padding:100px 0 0'), 'no bottom padding under the BTC video');
  assert.ok(marketCss.includes('padding:88px 0 0') && marketCss.includes('padding:40px 0 0'),
    'tablet and mobile remain flush to artwork with updated mobile top spacing');
  assert.ok(!marketCss.includes('.market-intro-note'), 'removed obsolete artwork-note styles');

  assert.equal((html.match(/<video\b/g) || []).length, 6);
  assert.ok(html.includes('src="/media/btc-swirl.mp4"'));
  // Approved centered terminal section, inserted before the existing mobile artwork.
  assert.ok(html.includes('class="terminal-story" id="terminal"'));
  assert.ok(html.includes('id="terminal-heading">Your entire trading workspace. One screen.</h2>'));
  assert.ok(html.includes('Analyze markets, plan orders and manage positions directly from the chart. Everything you need for a focused trading workflow.'));
  assert.ok(html.includes('class="terminal-story-cta" href="/terminal">Explore the terminal'));
  assert.ok(html.includes('id="acg-terminal-film"'));
  assert.ok(html.includes('terminal.mp4'));
  assert.ok(html.includes('href="/acg-terminal-section.css"'));
  const terminalDisclaimer = 'Past performance is not an indicator of future performance. Data displayed above is indicative only. The return may increase or decrease as a result of currency fluctuations. Actual execution price may vary. Pricing data is provided by Acg Trader.';
  assert.ok(html.includes(terminalDisclaimer), 'Terminal disclaimer must match the approved text');
  const terminalCss = readFileSync(new URL('../public/acg-terminal-section.css', import.meta.url), 'utf8');
  assert.ok(terminalCss.includes('width:min(600px,100%)'));
  assert.ok(terminalCss.includes('aspect-ratio:1200/1428'));
  assert.ok(terminalCss.includes('object-fit:contain'));
  assert.ok(terminalCss.includes('max-width:600px'));
  assert.ok(terminalCss.includes('max-height:600px'));
  assert.ok(terminalCss.includes('prefers-reduced-motion:reduce'));
  assert.ok(html.includes('href="#terminal">Terminal</a>'));
  assert.ok(html.includes('href="#experience">Mobile</a>'));
  assert.match(html, /src="\/media\/acg-trader-mobile-artwork\.webp"/);
  assert.ok(!html.includes('acg-three-markets-poster.jpg'), 'No stale market-coins poster');
  assert.match(html, /href="\/acg-mobile-section\.css"/);
  assert.ok(html.includes('id="mobile-story-heading">Your trading desk.<br/>In your pocket.</h2>'));
  assert.ok(html.includes('Follow the markets, analyze charts, plan orders and manage positions from a streamlined mobile trading workspace.'));
  assert.ok(html.includes('class="mobile-story-cta" href="/terminal">Explore mobile trading'));
  assert.ok(!html.includes('id="acg-shield-film"'));
  const mobileCss = readFileSync(new URL('../public/acg-mobile-section.css', import.meta.url), 'utf8');
  assert.ok(mobileCss.includes('grid-template-columns:minmax(0,1.04fr) minmax(0,.96fr)'));
  assert.ok(mobileCss.includes('max-width:720px'));
  assert.ok(mobileCss.includes('max-height:600px'));

  assert.ok(html.includes('<section class="ai-connect-story" id="ai-connections"'), 'Section 6 is present');
  assert.ok(html.includes('id="ai-connect-heading">Trade with your AI assistant.</h2>'));
  assert.ok(html.includes('Imagine asking the AI assistant you choose to review markets'));
  assert.ok(html.includes('class="ai-connect-disclosure">Acg Trader does not endorse or guarantee third-party AI Tools. AI may produce errors or inaccurate outputs. You remain responsible for reviewing and approving all orders before execution. Acg Trader is not liable for any resulting losses, missed opportunities, or erroneous trades</p>'), 'Section 6 uses the approved third-party AI disclaimer');
  assert.ok(html.includes('class="ai-connect-cta" href="#ai-connect-film">Explore the concept</a>'));
  assert.ok(html.includes('id="acg-ai-connection-film"'));
  assert.ok(html.includes('overnight-scan.mp4'));
  assert.ok(!html.includes('ACG%20Trader%20AI%20Connection.mp4'), 'old Section 6 film is no longer used');
  assert.ok(html.includes('href="/acg-ai-connection-section.css"'));
  assert.ok(html.includes('href="#ai-connections">AI connections</a>'));
  const aiConnectionCss = readFileSync(new URL('../public/acg-ai-connection-section.css', import.meta.url), 'utf8');
  assert.ok(aiConnectionCss.includes('object-fit:contain'));
  assert.ok(aiConnectionCss.includes('width:min(790px,100%)'), 'desktop Section 6 media must stay compact');
  assert.ok(aiConnectionCss.includes('font-size:clamp(40px,4.25vw,64px)'), 'Section 6 heading reduced');
  assert.ok(aiConnectionCss.includes('padding:clamp(56px,5.2vw,76px) 0 0'), 'Section 6 vertical whitespace reduced');
  assert.ok(aiConnectionCss.includes('padding-top:48px'), 'mobile Section 6 also reduced');
  assert.ok(aiConnectionCss.includes('prefers-reduced-motion:reduce'));
  assert.ok(aiConnectionCss.includes('margin:18px auto 0'), 'video sits closer to the CTA');
  assert.match(html, /Illustrative mobile interface\. Trading features and access depend on your account and device\./);
  assert.ok(html.includes('class="market-movers-story" id="market-movers"'));
  assert.ok(html.includes('id="market-movers-heading">See what’s moving.</h2>'));
  assert.ok(html.includes('Follow market movements and discover what’s gaining momentum across a unified trading workspace.'));
  assert.ok(html.includes('class="market-movers-cta" href="#market-intro">Explore markets'));
  assert.ok(html.includes('market-movers.mp4'));
  assert.ok(!html.includes('Illustrative market movements. Rankings and price moves are for demonstration only'));
  assert.ok(html.includes('href="/acg-market-movers-section.css?v=20261121-cinematic"'), 'new CSS URL busts cached color mismatch');
  assert.ok(html.includes('href="#market-movers">Market movers</a>'));
  const moversCss = readFileSync(new URL('../public/acg-market-movers-section.css', import.meta.url), 'utf8');
  assert.ok(!html.slice(html.indexOf('<section class="market-movers-story"'), html.indexOf('</section>', html.indexOf('<section class="market-movers-story"'))).includes('<figcaption>'), 'no Section 7 disclaimer under film');
  assert.match(moversCss, /#market-movers\.market-movers-story\{[\s\S]*?background:#000;/, 'Section 7 uses pure black');
  assert.match(moversCss, /border-radius:0;box-shadow:none;background:#000;/, 'the video frame has no rounded edge or border');
  assert.match(moversCss, /object-position:center;[\s\S]*?background:#000;/, 'video matte matches the section');
  assert.ok(!moversCss.includes('.market-movers-media figcaption'), 'no obsolete caption styles');
  assert.ok(moversCss.includes('grid-template-columns:minmax(0,40fr) minmax(0,60fr)'));
  assert.ok(moversCss.includes('min-height:720px'), 'full-size editorial section on desktop');
  assert.ok(moversCss.includes('aspect-ratio:3/2'), 'larger art-directed video stage');
  assert.ok(moversCss.includes('transform:scale(1.32)'), 'enlarge film contents rather than only their container');
  assert.ok(moversCss.includes('transform-origin:right center'), 'keep the right-hand artwork visible');
  assert.ok(moversCss.includes('max-width:900px'));
  assert.ok(moversCss.includes('object-fit:contain'));
  assert.ok(moversCss.includes('prefers-reduced-motion:reduce'));
  assert.doesNotMatch(html, /data-video-control=|class="film-media-control"/);
  for (const id of ['acg-three-markets-film','ai-prism-film','acg-terminal-film','acg-ai-connection-film','acg-market-movers-film']) {
    const match = html.match(new RegExp('<video id="' + id + '"[^>]*>'));
    assert.ok(match, id);
    assert.doesNotMatch(match[0], /\bcontrols\b/, id + ' should not show a media control');
  }
  assert.doesNotMatch(html, /id="acg-hero-replay"/, 'No manual replay controls in the clean prism hero');
  assert.match(heroCss, /object-fit:cover/);
  assert.match(heroCss, /max-height:600px/);
  assert.ok(heroCss.includes('min-aspect-ratio:2/1'));
  assert.ok(heroCss.includes('min-height:max(620px,100svh)'));
  assert.doesNotMatch(html, /acg-motion-panorama|acg-motion-emblem|film-experience|hero-ambient-video/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /<script src="\/acg-landing-motion\.js\?v=20261210-hero-playback" defer><\/script>/);
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map(match => match[0]);
  assert.deepEqual(scripts, ['<script src="/acg-landing-motion.js?v=20261210-hero-playback" defer>']);
  const motion = readFileSync(new URL('../public/acg-landing-motion.js', import.meta.url), 'utf8');
  assert.match(motion, /IntersectionObserver/);
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /data-film-reveal/);
  assert.match(motion, /saveData/);
  assert.doesNotMatch(motion, /\bfetch\s*\(|\bXMLHttpRequest\b|localStorage|sessionStorage|document\.cookie|\.sendBeacon/);
});

test('landing uses the complete ACG Trader italic wordmark from the supplied app reference', () => {
  const html = readFileSync(new URL('../public/acg-landing-v6.html', import.meta.url), 'utf8');
  const body = html.slice(html.indexOf('<body>'));
  const wordmark = readFileSync(new URL('../public/acg-trader-wordmark.png', import.meta.url));
  const terminalLoader = readFileSync(new URL('../src/components/ACGStartupLoader.jsx', import.meta.url), 'utf8');
  assert.equal(wordmark.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(wordmark.readUInt32BE(16), 388);
  assert.equal(wordmark.readUInt32BE(20), 67);
  assert.equal((body.match(/src="\/acg-trader-wordmark\.png"/g) || []).length, 2);
  assert.equal((body.match(/class="brand-original" src="\/acg-trader-wordmark\.png"/g) || []).length, 2);
  assert.match(body, /id="acg-hero-reveal"/);
  assert.doesNotMatch(body, /src="\/acg-logo\.png"|class="brand-trader"|class="brand-emblem"/);
  assert.match(terminalLoader, /src="\/acg-logo\.png"/, 'The existing app loading icon remains unchanged');
  assert.match(html, /\.brand-original\{display:block;width:162px;height:auto/);
  assert.match(html, /class="acg-cinema-film"/);
  assert.match(body, /aria-label="ACG Trader home"/);
});

test('Connect Prop remains an opt-in tenant-native login with no changed default login', () => {
  const gate = readFileSync(new URL('../src/components/SessionGate.jsx', import.meta.url), 'utf8');
  assert.match(gate, /isBrokerLogin/);
  assert.equal(isBrokerLogin('/terminal','?acg_connect_prop=1'),true);
  assert.equal(isBrokerLogin('/login/broker',''),true);
  assert.equal(isBrokerLogin('/login/funded',''),false);
  assert.match(gate, /VITE_ACG_TRADER_TENANT \|\| 'acg-funded'/);
  assert.match(gate, /auth\.login\(\{ tenant, login, password: form\.password \}\)/);
  assert.match(gate, /connectProp \? form\.tenant\.trim\(\) : configuredTenant/);
  assert.match(gate, /!connectProp && fundedUrl/);
});

test('Try Demo uses first-party personal session without Supabase tenant/partner discovery', () => {
  const api = readFileSync(new URL('../src/api/auth.js', import.meta.url), 'utf8');
  const auth = readFileSync(new URL('../src/auth/AuthProvider.jsx', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../src/components/StandaloneAuthPage.jsx', import.meta.url), 'utf8');
  assert.match(api, /\/v1\/auth\/personal\/demo/);
  assert.doesNotMatch(api, /\/v1\/auth\/supabase\/exchange/);
  assert.doesNotMatch(api, /supabase\/organizations/);
  assert.match(auth, /loginPersonalDemo/);
  assert.match(ui, /loginPersonalDemo\(token\)/);
  assert.doesNotMatch(ui, /selectOrganization|orgs\.map|tenantId/);
  assert.match(ui, /\$100,000 virtual/);
  assert.doesNotMatch(ui, /acg-auth-footer/);
  assert.match(ui, /<AuthLayout/);
  const layout = readFileSync(new URL('../src/components/AuthLayout.jsx', import.meta.url), 'utf8');
  assert.match(layout, /href="\/login\/broker"/); // Separate provider route; never link tenants inside the personal auth flow.
  assert.match(ui, /supabaseOnboardingEnabled/);
});

test('V6 is the default homepage but never intercepts partner launch or active trading', () => {
  assert.equal(shouldOpenPublicHome('/', ''), true);
  assert.equal(shouldOpenPublicHome('/', '?acg_landing_audit=0'), true);
  assert.equal(shouldOpenPublicHome('/', '', true), true, 'home is public even with an existing terminal session');
  for (const query of ['?ticket=launch', '?acg_ticket=launch', '?acg_login=1',
    '?acg_connect_prop=1', '?acg_terminal=1', '?acg_v4_audit=1',
    '?acg_v4_audit=0', '?acg_mobile_audit=1', '?acg_mobile_audit=0',
    '?acg_auth=signup', '?acg_auth=signin']) {
    assert.equal(shouldOpenPublicHome('/', query), false, query);
  }
  assert.equal(shouldOpenPublicHome('/terminal', ''), false);
  assert.equal(shouldOpenPublicHome('/auth/callback', ''), false);
  assert.equal(shouldOpenStandaloneAuth('/', '?acg_auth=signup'), true);
  assert.equal(shouldOpenStandaloneAuth('/', '?acg_auth=signin'), true);
  assert.equal(shouldOpenStandaloneAuth('/auth/callback', ''), true);
  assert.equal(shouldOpenStandaloneAuth('/', '?ticket=launch&acg_auth=signin'), false);
});

test('public marketing keeps tenant-native and federation entry with no Supabase tenant linking', () => {
  const html = readFileSync(new URL('../public/acg-landing-v6.html', import.meta.url), 'utf8');
  const router = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const auth = readFileSync(new URL('../src/auth/AuthProvider.jsx', import.meta.url), 'utf8');
  const signup = readFileSync(new URL('../src/components/StandaloneAuthPage.jsx', import.meta.url), 'utf8');
  assert.match(html, /href="\/login\/broker"/);
  assert.match(html, /href="\/login\/funded"/);
  assert.match(router, /resolveEntrySurface/);
  assert.equal(resolveEntrySurface('/',''),'landing');
  assert.equal(resolveEntrySurface('/login',''),'personal-auth');
  assert.equal(resolveEntrySurface('/terminal',''),'terminal');
  assert.match(auth, /exchangeFederationTicket/);
  assert.match(auth, /setReturningSessionHint/);
  assert.match(signup, /navigateEntry\('\/terminal'\)/);
  assert.doesNotMatch(signup, /selectOrganization|orgs\.map|tenantId/);
});

test('new domain uses canonical terminal deep links without breaking legacy funded federation', () => {
  const html = readFileSync(new URL('../public/acg-landing-v6.html', import.meta.url), 'utf8');
  const authPage = readFileSync(new URL('../src/components/StandaloneAuthPage.jsx', import.meta.url), 'utf8');
  const nativeGate = readFileSync(new URL('../src/components/SessionGate.jsx', import.meta.url), 'utf8');
  assert.ok(html.includes('href="/login/funded"'));
  assert.ok(html.includes('href="/login/broker"'));
  assert.ok(html.includes('href="/signup"'));
  assert.ok(html.includes('href="/login"'));
  assert.ok(!html.includes('href="/?acg_login=1"'));
  assert.ok(!html.includes('href="/?acg_connect_prop=1"'));
  assert.ok(authPage.includes('href="/login/broker"'));
  assert.ok(nativeGate.includes('<AuthLayout'));
  const layout = readFileSync(new URL('../src/components/AuthLayout.jsx', import.meta.url), 'utf8');
  assert.ok(layout.includes('href="/login/broker"'));
  assert.ok(nativeGate.includes('href="/login/funded"'));
  assert.ok(nativeGate.includes('href="/login/broker"'));
  assert.equal(shouldOpenPublicHome('/', ''), true, 'bare home remains the public landing');
  for (const query of ['', '?acg_login=1', '?acg_connect_prop=1', '?ticket=legacy-launch', '?acg_ticket=legacy-launch']) {
    assert.equal(shouldOpenPublicHome('/terminal', query), false, 'terminal path never redirects to landing');
  }
  for (const query of ['?acg_login=1', '?acg_connect_prop=1', '?ticket=legacy-launch', '?acg_ticket=legacy-launch']) {
    assert.equal(shouldOpenPublicHome('/', query), false, 'old root launch links remain backward compatible');
  }
});

test('canonical public URLs preserve older explicit account links and protected launches',()=>{
 for(const [path,mode] of [['/login','signin'],['/signup','signup'],['/forgot-password','recover']]){
  assert.equal(shouldOpenStandaloneAuth(path,''),true);assert.equal(authModeForPath(path),mode);
 }
 assert.equal(shouldOpenStandaloneAuth('/login/funded',''),false);
 assert.equal(shouldOpenStandaloneAuth('/login/broker',''),false);
 assert.equal(canonicalLegacyEntry('/','?acg_auth=signup&acg_onboarding_audit=1'),'/signup');
 assert.equal(canonicalLegacyEntry('/terminal','?acg_login=1'),'/login/funded');
 assert.equal(canonicalLegacyEntry('/terminal','?acg_connect_prop=1'),'/login/broker');
 assert.equal(canonicalLegacyEntry('/','?acg_auth=signin&ref=x','#top'),'/login?ref=x#top');
 assert.equal(canonicalLegacyEntry('/','?ticket=opaque&acg_login=1'),null);
 assert.equal(canonicalLegacyEntry('/terminal','?acg_login=1&acg_v4_audit=0'),null);
 assert.equal(canonicalLegacyEntry('/auth/callback','?code=opaque'),null);
});

test('central entry policy keeps callback, federation and native account gates distinct',()=>{
 for(const path of ['/login','/signup','/forgot-password','/auth/callback'])assert.equal(resolveEntrySurface(path,''),'personal-auth');
 for(const path of ['/terminal','/login/funded','/login/broker'])assert.equal(resolveEntrySurface(path,''),'terminal');
 assert.equal(resolveEntrySurface('/','?ticket=opaque&acg_auth=signin'),'terminal');
 assert.equal(resolveEntrySurface('/','?acg_landing_audit=1'),'landing');
 assert.equal(isNativeAccountLogin('/login/funded'),true);
 assert.equal(isNativeAccountLogin('/login/broker'),true);
 assert.equal(isNativeAccountLogin('/terminal'),false);
});

test('only clean same-origin terminal and account routes use in-document transitions',()=>{
 const url=p=>new URL(p,'https://acgtrader.com');
 assert.equal(canNavigateWithinEntry(url('/forgot-password'),url('/terminal')),true);
 assert.equal(canNavigateWithinEntry(url('/terminal'),url('/login/broker')),true);
 for(const p of ['/','/auth/callback','/terminal?ticket=x','/terminal?acg_v4_audit=1','https://other.example/login'])assert.equal(canNavigateWithinEntry(url('/login'),url(p)),false);
});
