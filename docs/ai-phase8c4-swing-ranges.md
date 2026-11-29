# Phase 8C.4 — Native swing range drawings

## Commands
- Draw Fibonacci retracement / Draw fib
- Draw premium zone / Draw discount zone
- Draw premium and discount zones (premium, discount, equilibrium in a single batch)
- Draw equilibrium level / Draw 50% level
- Mark swing range / Draw dealing range

## Detection
Only the latest intact contiguous segment of the displayed chart's completed OHLC candles is used (at most 512 bars). Trailing forming candles are excluded. Malformed, synthetic, incomplete or nonconsecutive bars prevent a range from bridging that gap. A swing is a strict one-bar fractal confirmed by the right-hand candle. A candle that qualifies as both high and low is skipped because its intrabar ordering is unknown.

Select the latest confirmed swing and scan preceding opposite swings from nearest to oldest. The chosen range must enclose every observed wick from the origin to the last completed bar, inclusive. If no valid pair exists, return no drawing; do not invent anchors or select a broken historical range. Bullish range starts at a low and ends at a high; bearish range starts at a high and ends at a low. No prediction, order flow claim, or trade execution.

The midpoint is low + (high - low)/2. Premium is the upper half; discount is the lower half; equilibrium is the midpoint. Zones and full-range rectangle extend from the origin to the latest closed candle within the segment. Fib geometry preserves actual chronological swing anchor times and prices. AI Fibonacci labels place 0% at the terminal swing, 100% at the origin, with 23.6%, 38.2%, 50%, 61.8%, and 78.6% retracement levels. Existing manual Fibonacci behavior is unchanged.

## Native behavior and acceptance
All calculations are local; no new market request or provider generation. The existing semantic source IDs, viewport checks, cursor animation, atomic execution, manual drawing protection and Undo are reused. The combined range request requires all candidate geometries to be visible before dispatch. Range zones and the equilibrium line are independently editable native drawings, not a linked object. Existing source IDs deliberately prevent duplicated zones when the same range extends; already present drawings are not automatically changed.

Unit tests check bullish/bearish anchors, midpoint, invalidation, gap protection, exact scaled prices, explicit commands, and stable IDs. Native executor regression checks atomic batch, offscreen refusal, and separation from FVG/liquidity ownership. Mounted desktop/mobile tests check both directions, exact native stored anchors, all seven rendered Fibonacci levels, zone labels, and Undo, while rejecting remote drawing, generation, and trade calls. All applicable release gates must pass before merge.
