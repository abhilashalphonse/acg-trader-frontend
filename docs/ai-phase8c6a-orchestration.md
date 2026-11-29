# Phase 8C.6A — bounded chart-command orchestration

Direct user commands only. Examples: Mark order blocks, liquidity and FVGs; Draw Fibonacci and premium and discount zones; Show me the important support levels; Undo everything you just drew.

- Deterministic grammar reuses existing chart commands, preserves compound native groups, rejects duplicate and ambiguous clauses. Up to three groups, eight unique native drawings in one pinned transaction. No truncation: unavailable or offscreen group leaves entire batch unchanged. Over-limit requests fail locally.
- Native executor, ownership registry, cursor cancellation, revision fences and atomic Undo are unchanged. No provider generation, trade action or inferred price.
- "That rectangle/trendline/drawing" appearance references only the currently selected native object of the appropriate type, with existing verified ownership checks. No conversational guess or implicit selection.
- Mixed creation/deletion, bulk removal and unspecified geometry extension are not executed. These need separately designed confirmed mutation transactions (8C.6B). Unsupported action-shaped messages fail locally. Existing single-object deletion confirmation is unchanged.
- Unit and mounted desktop/mobile tests cover deterministic command parsing, one batch, exact semantic order, invalid mixed trading instruction and single undo. Acceptance required before merge.
