# Phase 8C.2 — Local market structure annotations

## Supported direct commands
Draw orderblocks / bullish or bearish order blocks; Mark BOS; Draw CHoCH; Draw MSS; Mark market structure (BOS + CHoCH); Mark liquidity sweeps (including buy-side or sell-side); Draw supply zones / demand zones / supply and demand zones.

## Deterministic definitions
These are chart-pattern hypotheses, not evidence of actual orders or guaranteed trading signals.
- Swing: one candle on either side, strict local high/low, confirmed only after the right candle closes. Most recent confirmed high and low are the active references.
- BOS: first close beyond a confirmed swing establishes the directional baseline; later same-direction breaks are BOS.
- CHoCH: first close break against the established direction. MSS is the displacement-qualified subset of CHoCH; the combined structure command avoids plotting both labels on the same event.
- Sweep: wick strictly beyond the active confirmed swing, close strictly back inside, at most one sweep per reference. A later close break is permitted.
- Displacement: directional candle body >= 1.5 times the median of up to 10 preceding candle bodies (at least 3, nonzero median), and >= 60% of its own range.
- Order block: last opposing candle within five bars before a displacement break (not before the broken pivot), full candle range, break close leaves that range, and no subsequent close through the distal edge.
- Supply/demand: compressed adjacent base immediately before a displacement break, at most three bars, each range <= median preceding range and body <= half its own range; total base <= 1.5 times the median preceding range. Break closes beyond the base; distal-close invalidation removes the candidate.
- Missing, malformed, explicitly incomplete or synthetic bars split segments. No swing or structure inference across a gap. Historical candles do not require market freshness, and gaps do not invalidate unrelated segments.

## Native implementation
The existing local planner filters and deduplicates candidates by semantic geometry identity, most recent first, with at most six visible actions per request. Structure lines and zone rectangles use the 8C.1 native geometry contract, labels, styles, stable source IDs, cursor, ownership and atomic Undo. Existing liquidity and FVG behavior is unchanged. Selected drawing management uses existing generic commands; unrestricted language and compound orchestration remain 8C.6 work. All calculations use the pinned chart viewport; there are no AI provider calls, new market requests, trade execution or billing reservations for these commands.

## Acceptance
Unit tests cover exact price/time geometry, symmetry, close vs wick, invalidation, displacement, missing bars, command scope and pinned receipts. Mounted desktop/mobile tests require correct native labels and anchors, Undo, and no generation/draw/trade network request. Existing CI and paired release gates remain required.
