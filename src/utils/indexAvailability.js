// The server enforces order permissions independently. Keep unsupported
// indices out of discovery even if a catalog sync restores their chart flag.
const released = new Set(['US500', 'US100', 'US30', 'US2000', 'GER40', 'JPN225', 'AUS200']);

export function isReleasedIndexOrOtherMarket(item) {
  const asset = String(item?.assetClass || '').toUpperCase();
  if (asset !== 'INDEX' && asset !== 'INDICES') return true;
  return released.has(String(item.symbol || '').toUpperCase())
    && item.status === 'ACTIVE' && item.executionEnabled === true && item.chartEnabled === true;
}
