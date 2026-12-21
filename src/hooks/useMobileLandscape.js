import { useSyncExternalStore } from 'react';

// Screen bounds are stable as the browser bars or a keyboard reduce the
// visual viewport. Older iPhones report portrait screen bounds in both poses.
function isTouchPhone(win) {
  const { screen, navigator, document } = win;
  if (document.fullscreenElement || document.webkitFullscreenElement ||
      !(navigator.maxTouchPoints > 0 || 'ontouchstart' in win) || !win.matchMedia('(pointer: coarse)').matches ||
      win.matchMedia('(hover: hover)').matches) return false;
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  // Large phones can report more than 500 CSS pixels at smaller display
  // scales. Require an explicit phone signal before extending that range.
  const phone = navigator.userAgentData?.mobile === true ||
    /iPhone|Android.*Mobile/i.test(navigator.userAgent || '');
  return short > 0 && (short <= 500 || (short < 600 && phone)) && long >= 540;
}

// A rotation may change screen orientation before updating the layout width.
// Keep the chart's existing portrait profile stable across both events.
export function hasCompactPhoneScreen(win) {
  return isTouchPhone(win) && Math.min(win.screen.width, win.screen.height) <= 430;
}

export function isLandscapePhone(win) {
  const { screen, innerWidth, innerHeight } = win;
  if (!isTouchPhone(win) || innerWidth < 520 || innerWidth >= 1024) return false;
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  // A portrait keyboard can flip the CSS orientation but cannot make the
  // layout viewport as wide as the physical long edge.
  if (innerWidth <= short || innerWidth < long * 0.8 || innerWidth <= innerHeight) return false;
  if (screen.width > screen.height) return true;
  return screen.orientation?.type?.startsWith('landscape') || Math.abs(win.orientation) === 90;
}

function listen(update) {
  const targets = [
    [window, 'resize'], [window, 'orientationchange'], [window.screen.orientation, 'change'],
    [window.visualViewport, 'resize'], [document, 'fullscreenchange'], [document, 'webkitfullscreenchange'],
    [window.matchMedia('(orientation: landscape)'), 'change'],
    [window.matchMedia('(pointer: coarse)'), 'change'],
  ];
  for (const [target, event] of targets) target?.addEventListener?.(event, update);
  return () => {
    for (const [target, event] of targets) target?.removeEventListener?.(event, update);
  };
}

const inactive = () => false;
const skip = () => () => {};
const snapshot = () => isLandscapePhone(window);
export default function useMobileLandscape(enabled) {
  return useSyncExternalStore(enabled ? listen : skip, enabled ? snapshot : inactive, inactive);
}
