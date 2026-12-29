import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireTrustedAction } from "@/lib/identity/authorization";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
};

/**
 * Lightweight same-origin Studio Inspector Bridge loaded inside the Store Studio
 * preview <iframe>. Served as an external same-origin script so Tauri WebView2's
 * strict `script-src 'self'` CSP allows it without `'unsafe-inline'`.
 *
 * Responsibilities:
 *  1. Highlight hovered & selected storefront sections with crisp outlines + label pills.
 *  2. Forward section clicks to the host Studio via window.postMessage.
 *  3. Forward product card clicks to navigate the Studio preview into that Product Page.
 *  4. Enable double-click inline editing on headlines, eyebrows, leads, and CTA buttons.
 *  5. Block form submissions and external link navigations inside preview mode.
 *  6. Restore scroll position seamlessly across live draft re-renders.
 */
const STUDIO_BRIDGE_JS = `(function(){
  if (window.__sfStudioBridge) return;
  window.__sfStudioBridge = true;
  var rawOrigin = (document.body.getAttribute("data-sf-host-origin") || "").trim();
  if (!rawOrigin || !/^https?:\\/\\/[^\\s]+$/i.test(rawOrigin)) return;
  var ORIGIN = rawOrigin;

  // Inject studio overlay styles (hover/select rings & floating label pills)
  var style = document.createElement("style");
  style.textContent = [
    "[data-sf-section]{position:relative;cursor:pointer;transition:outline-color 140ms ease,box-shadow 140ms ease;}",
    "[data-sf-section]:hover{outline:1.5px solid rgba(99,102,241,0.72);outline-offset:-1.5px;}",
    "[data-sf-section][data-sf-selected='true']{outline:2.5px solid rgb(99,102,241);outline-offset:-2.5px;box-shadow:inset 0 0 0 2px rgba(99,102,241,0.16);}",
    "[data-sf-section]:hover::before,[data-sf-section][data-sf-selected='true']::before{",
    "  content:attr(data-sf-label);",
    "  position:absolute;top:6px;inset-inline-start:8px;z-index:9999;",
    "  background:rgb(15,23,42);color:#fff;font:600 11px/1.2 system-ui,-apple-system,sans-serif;",
    "  padding:4px 9px;border-radius:999px;pointer-events:none;letter-spacing:0.01em;",
    "  box-shadow:0 4px 12px rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.14);",
    "}",
    "[data-sf-section][data-sf-selected='true']::before{background:rgb(79,70,229);}",
    "[contenteditable='true']{outline:2px dashed rgb(99,102,241) !important;outline-offset:3px;border-radius:6px;cursor:text;}",
    ".sf-ann+.sf-head{top:auto !important;}",
    ".sf-lp-stack{display:flex;flex-direction:column;width:100%;max-width:760px;margin:0 auto 24px;}",
    "body[data-voice=noir] .sf-lp-stack,body[data-voice=prime] .sf-lp-stack,body[data-voice=reel] .sf-lp-stack{padding-top:64px;}",
    ".sf-lp-stack img{width:100%;height:auto;display:block;border-radius:var(--r-card,12px);object-fit:cover;}"
  ].join("\\n");
  document.head.appendChild(style);

  var SECTION_MAP = [
    [".sf-ann", "announcement"],
    ["header.sf-head", "navbar"],
    [".sf-hero, .nx-cover, .nx-stage, .lx-top, .lx-cover, .ax-top, .ax-collage, .ax-cover, .px-hero, .px-cover, .bx-hero, .bx-cover, .sf-pdp", "hero"],
    [".sf-trust, .ax-steps, .bx-sanctuary, .bx-ritual, .nx-ledger, .sf-chips", "trust"],
    [".sf-cats", "categories"],
    ["#catalog, .lx-index", "product-grid"],
    [".sf-rail", "featured-products"],
    [".sf-panel", "media"],
    [".sf-quotes, .sf-quotes-marquee", "testimonials"],
    [".sf-faq", "faq"],
    ["#order, .nx-order, .ax-order, .px-order, .bx-order, .sf-order-beam", "cod-checkout"],
    ["#contact", "support"],
    ["footer.sf-foot", "footer"]
  ];

  var labels = {};
  try {
    var rawLabels = document.body.getAttribute("data-sf-section-labels");
    if (rawLabels) labels = JSON.parse(rawLabels);
  } catch (e) {}

  function tagSections() {
    SECTION_MAP.forEach(function(pair) {
      var selector = pair[0];
      var type = pair[1];
      var nodes = document.querySelectorAll(selector);
      nodes.forEach(function(node) {
        var el = node.closest("[data-sf-section-id], section, header, footer, article, form") || node;
        if (!el.hasAttribute("data-sf-section")) {
          el.setAttribute("data-sf-section", type);
          el.setAttribute("data-sf-label", labels[type] || type);
        }
      });
    });
  }

  function applySelected(sectionId, type) {
    document.querySelectorAll("[data-sf-selected='true']").forEach(function(el) {
      el.removeAttribute("data-sf-selected");
    });
    var match = null;
    if (sectionId) {
      match = document.querySelector("[data-sf-section-id='" + CSS.escape(sectionId) + "']");
    }
    if (!match && type) {
      match = document.querySelector("[data-sf-section='" + CSS.escape(type) + "']");
    }
    if (match) match.setAttribute("data-sf-selected", "true");
    return match;
  }

  tagSections();
  applySelected(
    document.body.getAttribute("data-sf-selected-id"),
    document.body.getAttribute("data-sf-selected-type")
  );

  var initialScroll = Number(document.body.getAttribute("data-sf-restore-scroll") || "0");
  if (initialScroll > 0) {
    window.scrollTo({ top: initialScroll, behavior: "instant" });
  }

  // Click capture: interactive gallery thumbs, product navigation, OR section selection
  document.addEventListener("click", function(event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[contenteditable='true']")) return;

    var thumb = target.closest(".sf-gal-thumb[data-sf-slide]");
    if (thumb) {
      event.preventDefault();
      event.stopPropagation();
      var idx = Number(thumb.getAttribute("data-sf-slide") || "0");
      var track = document.querySelector(".sf-gal-track");
      var slide = track && track.children[idx];
      if (slide) {
        slide.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
        document.querySelectorAll(".sf-gal-thumb[data-sf-slide]").forEach(function(b, pos) {
          b.setAttribute("aria-pressed", String(pos === idx));
        });
        document.querySelectorAll(".sf-dots i").forEach(function(d, pos) {
          if (pos === idx) d.setAttribute("aria-current", "true");
          else d.removeAttribute("aria-current");
        });
        var cnt = document.querySelector(".sf-count b");
        if (cnt) cnt.textContent = String(idx + 1);
      }
      return;
    }

    var link = target.closest("a[href]");
    if (link) {
      var href = link.getAttribute("href") || "";
      var productMatch = href.match(/\\/p\\/([^/?#]+)/);
      if (productMatch) {
        event.preventDefault();
        event.stopPropagation();
        window.parent.postMessage({
          type: "sf-studio:navigate-product",
          productId: decodeURIComponent(productMatch[1])
        }, ORIGIN);
        return;
      }
      var langMatch = href.match(/[?&]lang=(ar|fr|en)\\b/);
      if (langMatch) {
        event.preventDefault();
        event.stopPropagation();
        window.parent.postMessage({
          type: "sf-studio:set-locale",
          locale: langMatch[1]
        }, ORIGIN);
        return;
      }
      var legalMatch = href.match(/\\/legal\\/(returns|terms|privacy)(?:[?#]|$)/);
      if (legalMatch) {
        event.preventDefault();
        event.stopPropagation();
        window.parent.postMessage({
          type: "sf-studio:navigate-legal",
          legalKind: legalMatch[1]
        }, ORIGIN);
        return;
      }
      if (link.classList.contains("sf-brand")) {
        event.preventDefault();
        event.stopPropagation();
        window.parent.postMessage({ type: "sf-studio:navigate-home" }, ORIGIN);
        return;
      }
      if (href.startsWith("#")) {
        event.preventDefault();
        var anchor = href.length > 1 ? document.getElementById(href.slice(1)) : null;
        if (anchor) anchor.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      event.preventDefault();
    }

    var sectionEl = target.closest("[data-sf-section-id], [data-sf-section]");
    if (sectionEl) {
      var sectionId = sectionEl.getAttribute("data-sf-section-id") || null;
      var sectionType = sectionEl.getAttribute("data-sf-section") || null;
      applySelected(sectionId, sectionType);
      window.parent.postMessage({
        type: "sf-studio:select-section",
        sectionId: sectionId,
        sectionType: sectionType
      }, ORIGIN);
    }
  }, true);

  // Double-click inline text editing on key hero/announcement copy across all 6 styles
  var INLINE_MAP = [
    [".sf-ann-set span:first-child", "announcement.text"],
    [".sf-h1, .nx-brand, .lx-brand, .ax-brand, .px-giant, .bx-brand", "hero.headline"],
    [".sf-eyebrow, .sf-tag", "hero.eyebrow"],
    [".sf-lead, .sf-sub", "hero.body"],
    [".sf-hero .sf-btn span, .nx-cta span, .lx-cta span, .ax-cta span, .px-cta span, .bx-cta span, .sf-hcta", "hero.ctaLabel"]
  ];

  document.addEventListener("dblclick", function(event) {
    var target = event.target;
    if (!(target instanceof HTMLElement)) return;
    var matchedField = null;
    var editableEl = null;
    for (var i = 0; i < INLINE_MAP.length; i++) {
      var candidate = target.closest(INLINE_MAP[i][0]);
      if (candidate instanceof HTMLElement) {
        editableEl = candidate;
        matchedField = INLINE_MAP[i][1];
        break;
      }
    }
    if (!editableEl || !matchedField) return;
    event.preventDefault();
    event.stopPropagation();

    var original = editableEl.textContent || "";
    editableEl.setAttribute("contenteditable", "true");
    editableEl.focus();

    function finish(commit) {
      editableEl.removeAttribute("contenteditable");
      editableEl.removeEventListener("blur", onBlur);
      editableEl.removeEventListener("keydown", onKey);
      var nextVal = (editableEl.textContent || "").trim();
      if (commit && nextVal !== original.trim()) {
        window.parent.postMessage({
          type: "sf-studio:inline-edit",
          field: matchedField,
          value: nextVal
        }, ORIGIN);
      } else if (!commit) {
        editableEl.textContent = original;
      }
    }
    function onBlur() { finish(true); }
    function onKey(e) {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
    }
    editableEl.addEventListener("blur", onBlur);
    editableEl.addEventListener("keydown", onKey);
  }, true);

  // Never actually submit forms in Studio preview
  document.addEventListener("submit", function(event) {
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // Report scroll changes so host can preserve scroll on re-render
  var scrollTick = 0;
  window.addEventListener("scroll", function() {
    if (scrollTick) return;
    scrollTick = window.setTimeout(function() {
      scrollTick = 0;
      window.parent.postMessage({
        type: "sf-studio:scroll",
        scrollY: Math.round(window.scrollY || 0)
      }, ORIGIN);
    }, 120);
  }, { passive: true });

  // Listen to host highlight / scroll & 60fps instant live-patch commands
  window.addEventListener("message", function(event) {
    if (ORIGIN !== "*" && event.origin !== ORIGIN) return;
    var msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "sf-studio:highlight") {
      var el = applySelected(msg.sectionId || null, msg.sectionType || null);
      if (msg.scroll && el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    if (msg.type === "sf-studio:live-patch") {
      if (msg.cssVars && typeof msg.cssVars === "object") {
        Object.keys(msg.cssVars).forEach(function(key) {
          var val = msg.cssVars[key];
          if (typeof val === "string" && key.indexOf("--") === 0) {
            document.body.style.setProperty(key, val);
          }
        });
      }
      if (typeof msg.radius === "string") document.body.setAttribute("data-radius", msg.radius);
      if (typeof msg.density === "string") document.body.setAttribute("data-density", msg.density);
      if (typeof msg.ratio === "string") document.body.setAttribute("data-ratio", msg.ratio);
      if (typeof msg.scheme === "string") document.body.setAttribute("data-scheme", msg.scheme);
      if (msg.text && typeof msg.text === "object") {
        if (typeof msg.text.headline === "string" && msg.text.headline.trim()) {
          var h1 = document.querySelector(".sf-h1, .nx-brand, .lx-brand, .ax-brand, .px-giant, .bx-brand");
          if (h1 && !h1.isContentEditable) h1.textContent = msg.text.headline;
        }
        if (typeof msg.text.body === "string" && msg.text.body.trim()) {
          var lead = document.querySelector(".sf-hero .sf-lead, .nx-stage .sf-sub, .nx-cover .sf-lead, .lx-top .sf-sub, .lx-cover .sf-lead, .ax-quote .sf-sub, .ax-cover .sf-lead, .px-hero .sf-sub, .px-cover .sf-lead, .bx-intro .sf-sub, .bx-cover .sf-lead");
          if (lead && !lead.isContentEditable) lead.textContent = msg.text.body;
        }
        if (typeof msg.text.ctaLabel === "string" && msg.text.ctaLabel.trim()) {
          var ctaSpan = document.querySelector(".sf-hero .sf-btn span, .nx-cta span, .lx-cta span, .ax-cta span, .px-cta span, .bx-cta span");
          if (ctaSpan && !ctaSpan.isContentEditable) ctaSpan.textContent = msg.text.ctaLabel;
        }
        if (typeof msg.text.announcement === "string" && msg.text.announcement.trim()) {
          document.querySelectorAll(".sf-ann-set span").forEach(function(span) {
            if (!span.isContentEditable) span.textContent = msg.text.announcement;
          });
        }
      }
    }
  });

  // Live announcement countdown + progressive 3D tilt & spotlight optics in Studio preview
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var cdEl = document.querySelector("[data-sf-countdown]");
  if (cdEl && !window.__sfStudioCd) {
    window.__sfStudioCd = true;
    var leftSec = Math.max(1, Number(cdEl.getAttribute("data-sf-countdown") || "15")) * 60;
    var clockOut = cdEl.querySelector("bdi") || cdEl;
    window.setInterval(function() {
      leftSec = leftSec > 1 ? leftSec - 1 : Math.max(1, Number(cdEl.getAttribute("data-sf-countdown") || "15")) * 60;
      clockOut.textContent = String(Math.floor(leftSec / 60)).padStart(2, "0") + ":" + String(leftSec % 60).padStart(2, "0");
    }, 1000);
  }
  if (!reduceMotion && window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    document.querySelectorAll("[data-sf-tilt]").forEach(function(stage) {
      stage.addEventListener("pointermove", function(e) {
        var r = stage.getBoundingClientRect();
        if (!r.width || !r.height) return;
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        stage.style.setProperty("--rx", (-y * 7).toFixed(2) + "deg");
        stage.style.setProperty("--ry", (x * 7).toFixed(2) + "deg");
      });
      stage.addEventListener("pointerleave", function() {
        stage.style.removeProperty("--rx");
        stage.style.removeProperty("--ry");
      });
    });
    document.querySelectorAll("[data-sf-spot]").forEach(function(card) {
      card.addEventListener("pointermove", function(e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty("--sx", Math.round(e.clientX - r.left) + "px");
        card.style.setProperty("--sy", Math.round(e.clientY - r.top) + "px");
      });
    });
  }

  window.parent.postMessage({ type: "sf-studio:ready" }, ORIGIN);
})();
`;

function candidateAssetRoots(): string[] {
  const cwd = process.cwd();
  return [
    resolve(cwd, "public", "_sf"),
    resolve(cwd, "control-plane", "storefront", "public", "_sf"),
  ];
}

type RouteContext = { params: Promise<{ path: string[] }> };

export const GET = withErrorHandler(
  async (_request: NextRequest, context: RouteContext) => {
    await requireTrustedAction("storefront.read");
    const { path: segments } = await context.params;
    if (!Array.isArray(segments) || segments.length === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Reject any path traversal or unsafe characters
    for (const segment of segments) {
      if (!segment || segment === "." || segment === ".." || !/^[A-Za-z0-9._-]+$/.test(segment)) {
        return NextResponse.json({ error: "Invalid asset path" }, { status: 400 });
      }
    }

    if (segments.length === 1 && segments[0] === "studio-bridge.js") {
      return new NextResponse(STUDIO_BRIDGE_JS, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    for (const root of candidateAssetRoots()) {
      const filePath = resolve(root, ...segments);
      if (!filePath.startsWith(root + sep)) continue;
      try {
        const bytes = await readFile(filePath);
        const ext = extname(filePath).toLowerCase();
        return new NextResponse(bytes, {
          status: 200,
          headers: {
            "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream",
            "Cache-Control": "public, max-age=31536000, immutable",
          },
        });
      } catch {
        // Try next candidate root
      }
    }

    return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  },
  "GET /api/storefront/preview-assets/[...path]",
);
