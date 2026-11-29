# Phase 8C.3 — Classical chart drawing commands

## Commands
- Draw support levels / resistance levels / support and resistance
- Draw trendlines / ascending trendline / descending trendline
- Draw parallel channel / ascending channel / descending channel / horizontal channel

Commands are explicit, chart-only and deterministic. No provider generation, separate market fetch, trade execution or billing reservation is added.

## Detection
- Split the displayed completed OHLC viewport at malformed, synthetic, incomplete or nonconsecutive bars. A gap cannot create a swing or a line across missing data. Unrelated intact historical segments remain eligible.
- A pivot is a strict one-candle fractal, confirmed only after the right candle closes.
- Tolerance: 20% of the median candle range in the contiguous segment; no absolute-price thresholds.
- Support/resistance: at least two confirmed same-side pivots within tolerance of a fixed first observed pivot; reject a subsequent close through the level beyond tolerance in that segment. At most three recent levels per side.
- Trendline: two confirmed rising lows or falling highs at least three bars apart; require slope movement greater than tolerance, no intervening wick penetration beyond tolerance and no subsequent close beyond the projected boundary. Rank by latest second anchor, then aligned swing touches, then latest first anchor. At most one per direction. Search the latest 32 pivots per side.
- Channel: select a qualifying ascending, descending or exactly horizontal baseline, use the observed opposing wick envelope, require two confirmed opposite-side touches within tolerance and width greater than twice tolerance, and reject subsequent closes outside the projected envelope. Draw one best eligible channel using two parallel trendline geometries with identical anchor times. Both must be visible and valid before the pair is sent to the native executor. No future price prediction is made.

## Native drawing semantics
The existing geometry validation, cursor, source identity, atomic batch, ownership, revision and Undo protections remain in force. Support/resistance are distinct semantic horizontal lines; trendline and channel are distinct semantic trendlines. A channel is initially a pair of independently editable native lines rather than a dedicated linked channel tool. Manual edits are not overwritten. Broader natural language and named editing orchestration remain future work.

## Acceptance
Unit tests verify exact anchors, mirrored descending structures, repeated levels, invalidation, gaps, channel parallelism, both-boundary visibility and receipt identity. The executor test verifies one atomic channel commit and undo with no partial offscreen commit. Mounted desktop/mobile tests verify visible native labels, anchors, Undo and no remote draw/generate/trade calls. Existing release and regression gates remain required.
