# Phase 8C.1 — Universal chart-only drawing architecture

## Audit
The native catalog already supports trendline, ray, extended-line, horizontal and vertical lines, horizontal ray, ruler, rectangle, Fibonacci, text, long and short position drawings. Parallel channels have no native tool ID; Phase 8C.3 may compose two trendlines in one atomic batch. No renderer or drawing-store replacement is required.

## Contract
- Chart-only geometry uses finite positive prices and integer UTC seconds. Native point shapes and risk-target anchors are explicitly validated; long/short stop and target ordering is enforced.
- Optional allowlisted semantic kind, label and bounded style travel through the same geometry adapter. Semantic kinds are independent of native shapes. The legacy liquidity/FVG source hashes remain unchanged; new semantic kinds have distinct identities.
- Use chart-local candles and existing chart transforms. No live quote freshness, market API request or provider computation is introduced. Receipt expiry protects the pinned action, not candle age.
- The native executor animates every required anchor and commits one atomic, undoable batch. Existing drawings, manual edits, revision checks, cancellation, page-session ownership and readback verification remain protected.
- Generic selected drawing appearance/deletion works across native types; specific FVG/liquidity commands cannot target other tagged concepts. Deletion retains explicit confirmation.
- Native risk tool geometry is visual planning only; no AI order submission or account sizing is introduced.
- Existing native renderer handles Fibonacci and risk presentation. AI labels on structure lines/rays reuse the existing annotation renderer.

## Scope
This increment provides adapters, not new market detectors or chat commands. Existing liquidity/FVG commands remain available. OB/BOS/CHoCH/MSS/sweep/supply/demand detection comes in 8C.2; remaining detectors, channels and risk/reward command planning follow their scheduled increments.

## Acceptance
Unit coverage for all native tool IDs, invalid fields, styles, semantic identity, risk direction, three-anchor animation, atomic batch/undo, offscreen rejection and ownership. Existing desktop/mobile drawing and paired trading acceptance must still pass before production release.
