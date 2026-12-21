# Production frontend release

`acgtrader.com` is served by Cloudflare Pages project `acg-trader-frontend`. Its production API is `https://api.acgtrader.com` on OVH/Coolify. The terminal connects to `wss://api.acgtrader.com/v1/ws`. The local Docker package can be retained as a build and recovery artifact.

1. Before release, verify DNS and the serving Pages project. Record the approved source SHA, static release asset hashes and the current successful Pages production deployment for rollback.
2. Publish the exact approved frontend through the existing Cloudflare Pages project. Observe the release approval and branch controls. A workflow-only merge must keep the pinned production release in place. Check automatic Pages and legacy Railway main-branch triggers before merging. Existing Firebase PR previews retain their current purpose.
3. In the Pages production deployment record, confirm the approved source revision and deployment ID. Run **Verify public Cloudflare Pages release** with that revision, the deployment ID prefix, and the entrypoint SHA-256 from the approved build or sealed archive. The action compares the public hostname and the immutable Pages deployment to the independent asset hash. It also checks the configured API and WebSocket strings in the served bundle.
4. Record the result in the release handoff. Run an authorized browser smoke on the public hostname. Check the signed-in Funded-to-Trader handoff, the HTTP 101 upgrade on the production WebSocket, and live prices. Keep this verification charge-free.

A correct deployment target, matching public asset, and working customer flow are required for acceptance. If rollback is needed, select the recorded prior successful Pages production deployment and verify the restored public assets and customer flow. Backend or data recovery follows the separate OVH procedure.

Retain the deployment URL, verification output and the browser smoke result with the release. Preview and fallback URLs are tracked separately in the infrastructure dependency audit.
