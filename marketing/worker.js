// sahelflow.com edge entry (Cloudflare Workers with static assets).
// Everything is a static file except /get/windows, which always points at the
// newest installer named by the updater manifest, so the website never
// needs a redeploy when a release ships.
const MANIFEST = "https://github.com/rendowblock-jpg/sahelflow_v2/releases/latest/download/latest.json";
const RELEASES = "https://github.com/rendowblock-jpg/sahelflow_v2/releases/latest";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/get/windows" || url.pathname === "/get/windows/") {
      const redirectHeaders = (location) =>
        new Response(null, {
          status: 302,
          headers: {
            Location: location,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Frame-Options": "DENY",
          },
        });
      try {
        const response = await fetch(MANIFEST, {
          cf: { cacheTtl: 300, cacheEverything: true },
          signal: AbortSignal.timeout(4000),
        });
        if (response.ok) {
          const manifest = await response.json();
          const platforms = manifest?.platforms ?? {};
          const installer =
            [platforms["windows-x86_64"]?.url].find(
              (candidate) =>
                typeof candidate === "string" &&
                /^https:\/\/github\.com\/rendowblock-jpg\/sahelflow_v2\/releases\/download\/[^?#]+\.exe$/.test(candidate),
            ) ??
            [platforms["windows-x86_64"]?.url, platforms["windows-x86_64-msi"]?.url].find(
              (candidate) =>
                typeof candidate === "string" &&
                /^https:\/\/github\.com\/rendowblock-jpg\/sahelflow_v2\/releases\/download\/[^?#]+\.msi$/.test(candidate),
            );
          if (typeof installer === "string") {
            return redirectHeaders(installer);
          }
        }
      } catch {
        // Fall through to the releases page.
      }
      return redirectHeaders(RELEASES);
    }
    return env.ASSETS.fetch(request);
  },
};
