const MAX_SCREENS = 5;
/** Routes that never count as where the person was, because they are how feedback is sent. */
const IGNORED = new Set(['/feedback']);

let trail: string[] = [];

/** Notes the route now showing. Called by the root layout whenever the path changes. */
export function recordScreen(pathname: string) {
  if (IGNORED.has(pathname) || trail.at(-1) === pathname) {
    return;
  }
  trail = [...trail, pathname].slice(-MAX_SCREENS);
}

/** The last route shown before feedback opened, and the ones before it, oldest first. */
export function currentScreenTrail(): { screen: string | undefined; previousScreens: string[] } {
  return { screen: trail.at(-1), previousScreens: trail.slice(0, -1) };
}

export function resetScreenTrail() {
  trail = [];
}
