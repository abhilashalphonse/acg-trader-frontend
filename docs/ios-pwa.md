# ACG Trader iOS web app

Canonical URLs: homepage `/`, sign-in `/login`, registration `/signup`, terminal `/terminal`, password recovery `/forgot-password`, ACG Funded `/login/funded` and authorized broker/prop `/login/broker`. Legacy account launch links and the existing Supabase OAuth callback remain compatible.

The manifest starts at `/terminal` with standalone display and first-party PNG icons. Both entry HTML documents use `viewport-fit=cover`. iOS installation does not require offline price caching. The existing alert worker is not an offline trading cache. Guests use the approved public market catalog, genuine historical candles and a read-only live stream. The server disables public market access unless the provider's redistribution approval and symbol allowlist are configured. No generated prices are shown if unavailable.

## Automated and physical-device acceptance

The existing guest browser workflow runs desktop/mobile Chrome and an iPhone-sized WebKit browser test for routes, auth UI and decoded icon sizes. Emulation is not a physical installed iPhone.

After production deployment, on a physical iPhone:
1. In Safari open the canonical homepage and explore markets. Check /terminal.
2. Share > Add to Home Screen; choose Open as Web App when available. Verify the app icon and label.
3. Launch from Home Screen; verify standalone terminal and notch/home indicator spacing. Rotate and open the keyboard.
4. Sign in with an authorized test account. Verify clean route, sign-out and email/Google callback as applicable. Never use live-money orders for acceptance.
5. Close and reopen the installed app; lock/unlock and background/foreground; verify session restoration and real quote recovery when the market is open.
6. Disable and restore connectivity. Verify no executable stale quote or duplicate order; never use cached prices.
7. Verify login, signup, recovery and authorized account connection can return to charts. Check no unrelated browser window opens for same-origin routes.
Record device/iOS version, deployed SHA and each result. Google OAuth/confirmation email and installed-app storage boundaries require real-device checks. Do not mark physical acceptance passed from emulation.

Public browser CI uses a test-only HTTP history/SSE fixture. It does not certify the actual PU Prime feed, production permission, installed iPhone storage, or a full authenticated UI handoff. Verify these against the isolated real MT5 candidate before enabling public access.

The private MT5 paired runner now exercises actual public BTCUSD chart history and a changing price, verifies closed OHLC against the authoritative market route, then signs in through the broker form in the same browser and checks preserved symbol, timeframe and chart type. The original financial checks remain required. Screenshots remain on the private acceptance host. Do not treat emulated WebKit as physical iPhone certification.
