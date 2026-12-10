// V6 is the public home. Existing authenticated terminal, federation, and audit routes take priority.
// The approved V6 page is a standalone HTML asset so its typography/layout remain unchanged.
export function shouldOpenStandaloneAuth(path = '/', search = '') {
  const params = new URLSearchParams(search);
  if (params.has('ticket') || params.has('acg_ticket')) return false;
  if (params.has('acg_v4_audit') || params.has('acg_mobile_audit')) return false;
  if (path === '/auth/callback') return true;
  return Object.hasOwn(AUTH_MODES, path) || ['signin', 'signup', 'recover'].includes(params.get('acg_auth'));
}

export function shouldOpenLandingPreview(search = '') {
  const params = new URLSearchParams(search);
  if (params.get('acg_landing_audit') !== '1') return false;
  if (params.has('ticket') || params.has('acg_ticket')) return false;
  if (params.get('acg_login') === '1') return false;
  if (params.get('acg_v4_audit') === '1' || params.get('acg_mobile_audit') === '1') return false;
  return true;
}

// Legacy marker contains NO credential or account data; root is always public
// unless an explicit legacy terminal/auth/federation/audit launch is requested.
export const ACTIVE_TERMINAL_MARKER = 'acg-trader-terminal-session-present-v1';
export function shouldOpenPublicHome(path = '/', search = '') {
  if (path !== '/') return false;
  const p = new URLSearchParams(search);
  if (p.has('ticket') || p.has('acg_ticket')) return false;
  if (p.has('acg_login') || p.has('acg_connect_prop') || p.has('acg_terminal')) return false;
  if (p.has('acg_v4_audit') || p.has('acg_mobile_audit')) return false;
  if (p.get('acg_dock_audit') === '1') return false;
  if (p.has('acg_auth') || p.has('acg_onboarding_audit')) return false;
  return true;
}

export const AUTH_MODES = Object.freeze({'/login':'signin','/signup':'signup','/forgot-password':'recover'});
export const AUTH_PATHS = Object.freeze({signin:'/login',signup:'/signup',recover:'/forgot-password'});
export function authModeForPath(path, search='') {
  if(path==='/auth/callback') return 'callback';
  const legacy=new URLSearchParams(search).get('acg_auth');
  return Object.hasOwn(AUTH_MODES,path) ? AUTH_MODES[path] : Object.hasOwn(AUTH_PATHS,legacy) ? legacy : 'signin';
}
// Do not consume a federation ticket, OAuth callback or intentional developer
// audit here. Preserve every unrelated parameter and the hash on old links.
export function canonicalLegacyEntry(path='/',search='',hash='') {
  if(path!=='/' && path!=='/terminal') return null;
  const p=new URLSearchParams(search);
  if(p.has('ticket')||p.has('acg_ticket')||p.has('acg_landing_audit')||p.has('acg_v4_audit')||p.has('acg_mobile_audit')||p.has('acg_dock_audit')) return null;
  let target;
  if(Object.hasOwn(AUTH_PATHS,p.get('acg_auth'))){target=AUTH_PATHS[p.get('acg_auth')];p.delete('acg_auth');p.delete('acg_onboarding_audit');}
  else if(p.get('acg_connect_prop')==='1'){target='/login/broker';p.delete('acg_connect_prop');}
  else if(p.get('acg_login')==='1'){target='/login/funded';p.delete('acg_login');}
  else if(p.get('acg_terminal')==='1'){target='/terminal';p.delete('acg_terminal');}
  if(!target) return null;
  const query=p.toString();return target+(query?'?'+query:'')+hash;
}

// One route policy for the browser entry and both account gates. The public
// sample surface is never selected for explicit login, ticket or audit routes.
export function shouldUseGuestMarketWorkspace(pathname='/',search='') {
  if(pathname!=='/terminal')return false;
  const params=new URLSearchParams(search);
  return !['ticket','acg_ticket','acg_login','acg_connect_prop','acg_terminal',
    'acg_auth','acg_v4_audit','acg_mobile_audit','acg_onboarding_audit','acg_dock_audit','acg_landing_audit']
    .some(key=>params.has(key));
}
export function isBrokerLogin(pathname='/',search='') {
  return pathname==='/login/broker' || new URLSearchParams(search).get('acg_connect_prop')==='1';
}
export function isNativeAccountLogin(pathname='/') {
  return pathname==='/login/funded' || pathname==='/login/broker';
}
export function resolveEntrySurface(pathname='/',search='') {
  if(shouldOpenLandingPreview(search))return 'landing';
  if(shouldOpenStandaloneAuth(pathname,search))return 'personal-auth';
  if(shouldOpenPublicHome(pathname,search))return 'landing';
  return 'terminal';
}

 // Presentation hint only: never a credential or proof of authorization.
 // Local storage covers a PWA relaunch; session storage supports existing tabs.
export function hasReturningSessionHint() {
  try { if(window.sessionStorage.getItem(ACTIVE_TERMINAL_MARKER)==='1')return true; } catch {/* optional */}
  try { return window.localStorage.getItem(ACTIVE_TERMINAL_MARKER)==='1'; } catch {return false;}
}
export function setReturningSessionHint(present) {
  for(const name of ['sessionStorage','localStorage']){
    try { if(present)window[name].setItem(ACTIVE_TERMINAL_MARKER,'1');else window[name].removeItem(ACTIVE_TERMINAL_MARKER); } catch {/* optional */}
  }
}
const INTERNAL_ENTRY_PATHS=new Set(['/terminal','/login','/signup','/forgot-password','/login/funded','/login/broker']);
export function canNavigateWithinEntry(from,to) {
  return from.origin===to.origin && INTERNAL_ENTRY_PATHS.has(from.pathname) && INTERNAL_ENTRY_PATHS.has(to.pathname)
    && !from.search && !from.hash && !to.search && !to.hash;
}

export const ENTRY_NAVIGATION_EVENT='acg-entry-navigation';
export function navigateEntry(path){
 const from=new URL(window.location.href),to=new URL(path,from);
 if(!canNavigateWithinEntry(from,to)){window.location.assign(to.href);return;}
 window.history.pushState({},'',to.pathname);
 window.dispatchEvent(new Event(ENTRY_NAVIGATION_EVENT));
}
