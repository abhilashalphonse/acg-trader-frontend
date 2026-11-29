# Phase 8C.5 — Chart-only position drawings

Examples: `Draw a long position with entry at 2650, SL at 2640 and TP at 2680`; `Draw a short position with entry at 2650, SL at 2660 and TP at 2620`.

- Explicit positive decimal prices only; long requires SL < entry < TP, short the reverse. Missing, malformed, conflicting or mixed position-drawing instructions fail locally. No inferred prices, sizing, account exposure, quote dependency, provider generation or trading API.
- Use up to eight latest contiguous real closed chart candles for time anchors, all three native anchors must fit the pinned viewport. No offscreen shifting of price levels.
- Existing consent, pinned context, cursor, receipt identity, ownership, interruption, commit and atomic undo machinery applies.
- Risk/reward is reduced exact decimal risk:reward (e.g. 1:3 or 2:3), displayed even when not selected. Native manual drawing behavior is unchanged; AI risk drawings and their duplicates cannot create orders or calculate account-based sizing.
- Acceptance: unit tests for command parsing, exact ratio, direction, visibility, receipt and cancellation; mounted desktop/mobile long and short tests for stored geometry, visible native labels, invalid request, cursor and undo with generation/trading network denied. Existing mandatory checks must pass before merge.
