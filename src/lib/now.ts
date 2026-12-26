/**
 * "Now" for the build: the real time, unless DEADEARTH_NOW (an ISO time) says otherwise.
 * scripts/deploy.mjs builds the site "as it will look at 09:00 UTC tomorrow" with it, to stage scheduled articles on the host
 * (they are published there by scripts/publish-releases.php). Never set it for a normal build.
 */
export function buildNow(): Date {
  const v = process.env.DEADEARTH_NOW;
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : new Date();
}
