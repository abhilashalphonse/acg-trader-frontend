# ACG Trader indicator guide

Open **Indicators** and search by name or abbreviation. Click a row to add it. The picker stays open so you can add more studies. Use the star to save a favorite without adding it. A checkmark means the study is enabled. Select it again to edit it. A crossed-out eye means the study is hidden. Select it to show it again.

Use **+** beside an existing study to add another copy. Volume has a single pane. If you have several copies, selecting the name opens their controls together. The library and **On chart** have separate search fields.

On desktop, type into search, then press **Enter** for the first result or use **↑** and **↓** to choose another. Press **Esc** to close. Hover over a name for its description, or open its settings for details.

**On chart** lets you hide a study, remove it, or change its inputs, colors and timeframe visibility. A small screen has a collapsible ƒx legend. Each copy of a study has independent settings.

## Starting points

| Looking for | Try | What to check |
| --- | --- | --- |
| Trend and range | EMA Ribbon, Supertrend, ADX / DMI | The ribbon starts at 9, 21 and 50 bars. Supertrend uses Wilder ATR. ADX shows strength and the two DI lines show direction. |
| Momentum | RSI, Stochastic RSI, MACD, Stochastic, CCI, ROC | The oscillator panes share the chart time scale. Values appear after their calculation windows fill. |
| Price channels | Bollinger Bands, Keltner Channels, Donchian Channels | Bollinger uses standard deviation. Keltner uses ATR around an EMA. Donchian uses the highest high and lowest low including the current candle. |
| Smoothing and volatility | SMA, EMA, HMA, WMA, ATR | HMA uses half the length rounded down and the square root rounded to the closest whole number. |
| Volume | Volume, VWAP, OBV, MFI | Check the Volume label. The feed may provide tick counts instead of exchange volume. OBV starts from zero at the beginning of loaded history. VWAP flags partial history. Missing volume makes the average unavailable until the next reset. |
| Session levels | Previous High & Low, Traditional Pivot Points, Opening Range | Use a 1m or 5m chart to see the 15-minute opening range. |

## Intraday reference levels

Previous High & Low and Traditional Pivot Points group the loaded candles into UTC days or Monday-based UTC weeks. The first partial period is skipped. Scroll left for more history or switch to a longer candle interval when there is too little data. A feed outage can affect any calculation. Pivots use the previous high, low and close. The current period cannot move those reference levels.

Opening Range uses New York 09:30, London 08:00 or Tokyo 09:00 in local time. It plots after the selected window ends. Bars must start at the open and cover the entire window without gaps. The chart interval must divide the window. Session times are clock windows and do not consult holiday calendars.

## ICT / SMC

These are ACG Trader's explicit chart rules. They describe price patterns and cannot identify who placed an order. The latest forming candle cannot confirm a swing, a break, a fill or a sweep. A swing needs the selected number of bars on each side. Equal-price ties favor the later bar. Lines may extend back to the swing being tested.

| Study | Rule |
| --- | --- |
| Market Structure | The first close beyond a confirmed swing is BOS. A break opposite the last break is CHoCH. A wick alone does not count. |
| Fair Value Gaps | The first and third candles have separated wicks by at least the configured number of ticks. The gap starts on the third candle. A wick reaching its far edge retires it. |
| Order Blocks | A confirmed swing break selects the last opposite candle within the lookback, starting no earlier than the broken swing. The zone covers its high to low from confirmation. A close through its far edge retires it. |
| Liquidity Sweeps | The first wick through a confirmed swing followed by a close back inside on the same candle. BSL labels high sweeps and SSL labels low sweeps. |
| Equal Highs & Lows | Two consecutive confirmed highs or lows within the selected tick tolerance. |
| Premium & Discount | The midpoint of the latest unbroken swing high and low separates the two zones. A broken range waits for a new confirmed swing. |
| ICT Kill Zones | New York local time with daylight saving. Asia 20:00–00:00, London 02:00–05:00, New York 07:00–10:00 and London close 10:00–12:00. Shading follows bar start times. |

For gaps and blocks, **Active only** keeps a bounded set of recent unfilled zones. **Include retired** shows recent zones up to their retirement candle. Labels can be hidden separately. A short chart history, a different feed or a different swing definition can change the patterns.

## Implementation references

The formula checks use TradingView's descriptions of [Supertrend](https://www.tradingview.com/support/solutions/43000634738-supertrend/), [ADX](https://www.tradingview.com/support/solutions/43000589099-average-directional-index-adx/) and [traditional pivots](https://www.tradingview.com/support/solutions/43000521824-pivot-points-standard/). The [SMC concept overview](https://research.titanfx.com/technical-analysis/candlestick-chart/what-is-smart-money-concepts) provides background on pattern terminology. The chart logic is implemented locally.

## Verification

Run `npm run check`. With Playwright installed and `npm run dev` serving the project, point `CHART_QA_URL` at `http://127.0.0.1:5174/tests/fixtures/chart-tools.html`. Run `node tests/ui/indicator-library.mjs` and `npm run test:ui`. The development fixture uses synthetic data and blocks backend requests.
