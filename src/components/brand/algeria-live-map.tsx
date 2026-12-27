"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

import {
  ALGERIA_CITIES,
  ALGERIA_LIVE_ROUTES,
  ALGERIA_MAP_HEIGHT,
  ALGERIA_MAP_WIDTH,
  algeriaArcPath,
  algeriaMapDots,
  algeriaOutlinePath,
  projectAlgeria,
  type AlgeriaCity,
} from "@/lib/brand/algeria-map";
import { cn } from "@/lib/utils";

import styles from "./algeria-live-map.module.css";

const DOTS = algeriaMapDots(0.36);
const OUTLINE = algeriaOutlinePath();
const SVG_NS = "http://www.w3.org/2000/svg";

/** Calm, refined ambient presence across Algeria's wilayas (never tied to one hub). */
const MAX_IN_FLIGHT = 3;
const DISPATCH_EVERY_MS: readonly [number, number] = [1_600, 2_600];
const PULSE_DURATION_MS = 3_400;

interface PulseNode {
  id: number;
  city: AlgeriaCity;
  start: number;
  duration: number;
  group: SVGGElement;
  ring: SVGCircleElement;
  halo: SVGCircleElement;
  core: SVGCircleElement;
  link: SVGPathElement | null;
}

const subscribeNever = () => () => {};
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | undefined>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) node.setAttribute(key, String(value));
  }
  parent?.appendChild(node);
  return node;
}

/**
 * Architectural Algeria commerce constellation for entry surfaces: a serene
 * dotted silhouette of all 58 wilayas with calm ambient node pulses and subtle
 * peer-to-peer shimmer arcs. Universal for any seller in any wilaya — never
 * tied to a single departure city. Colours follow the active theme preset.
 */
export function AlgeriaLiveMap({ className }: { className?: string }) {
  const reactId = useId().replace(/:/g, "");
  const glowId = `sf-dz-glow-${reactId}`;
  const clipId = `sf-dz-clip-${reactId}`;
  const blurId = `sf-dz-blur-${reactId}`;
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const prefersReducedMotion = useReducedMotion();
  const reduceMotion = hydrated && prefersReducedMotion === true;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const liveRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const root = svgRef.current;
    const layer = liveRef.current;
    if (!root || !layer || reduceMotion) return;

    const nodes: PulseNode[] = [];
    const recent: AlgeriaCity[] = [];
    let nextId = 1;
    let nextPulse = performance.now() + 400;
    let last = performance.now();
    let frame = 0;

    const pickCity = (): AlgeriaCity => {
      const choices = ALGERIA_LIVE_ROUTES.filter(
        (city) => !recent.includes(city) && !nodes.some((n) => n.city === city),
      );
      const pool = choices.length > 0 ? choices : ALGERIA_LIVE_ROUTES;
      const city = pool[Math.floor(Math.random() * pool.length)] ?? "oran";
      recent.push(city);
      if (recent.length > 6) recent.shift();
      return city;
    };

    const spawn = (now: number) => {
      const city = pickCity();
      const [x, y] = projectAlgeria(ALGERIA_CITIES[city]);
      const peer = nodes.length > 0 ? nodes[nodes.length - 1]?.city ?? null : null;
      const group = svg("g", { class: styles.flight }, layer);
      let link: SVGPathElement | null = null;
      if (peer && peer !== city) {
        const d = algeriaArcPath(peer, city);
        link = svg("path", { d, pathLength: 1, class: styles.arc }, group);
        link.style.opacity = "0";
      }
      const halo = svg("circle", { cx: x, cy: y, r: 10, class: styles.halo, filter: `url(#${blurId})` }, group);
      const ring = svg("circle", { cx: x, cy: y, r: 5, class: styles.ring }, group);
      const core = svg("circle", { cx: x, cy: y, r: 3.4, class: styles.parcel }, group);
      halo.style.opacity = "0";
      ring.style.opacity = "0";
      core.style.opacity = "0";
      nodes.push({
        id: nextId++,
        city,
        start: now,
        duration: PULSE_DURATION_MS,
        group,
        ring,
        halo,
        core,
        link,
      });
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const gap = now - last;
      last = now;
      if (gap > 250) {
        for (const node of nodes) node.start += gap;
        nextPulse += gap;
      }
      if (root.clientWidth === 0) return;

      if (now >= nextPulse && nodes.length < MAX_IN_FLIGHT) {
        spawn(now);
        const [min, max] = DISPATCH_EVERY_MS;
        nextPulse = now + min + Math.random() * (max - min);
      }

      for (let index = nodes.length - 1; index >= 0; index -= 1) {
        const node = nodes[index];
        if (!node) continue;
        const t = clamp01((now - node.start) / node.duration);
        // Smooth bell curve: gentle rise, calm hold, whisper fade.
        const envelope = Math.sin(Math.PI * t);
        const ringExpand = 1 - (1 - t) ** 2;
        node.ring.setAttribute("r", (5 + 16 * ringExpand).toFixed(1));
        node.ring.style.opacity = (0.48 * envelope).toFixed(3);
        node.halo.setAttribute("r", (9 + 6 * envelope).toFixed(1));
        node.halo.style.opacity = (0.34 * envelope).toFixed(3);
        node.core.style.opacity = (0.85 * envelope).toFixed(3);
        if (node.link) {
          node.link.style.opacity = (0.28 * envelope).toFixed(3);
        }
        if (t >= 1) {
          node.group.remove();
          nodes.splice(index, 1);
        }
      }
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      layer.replaceChildren();
    };
  }, [blurId, reduceMotion]);

  return (
    <div className={cn(styles.board, className)}>
      <svg
        ref={svgRef}
        className={styles.map}
        viewBox={`0 0 ${ALGERIA_MAP_WIDTH} ${ALGERIA_MAP_HEIGHT}`}
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={glowId} cx="0.48" cy="0.36" r="0.68">
            <stop offset="0" className={styles.glowCore} />
            <stop offset="1" className={styles.glowEdge} />
          </radialGradient>
          <clipPath id={clipId}>
            <path d={OUTLINE} />
          </clipPath>
          <filter id={blurId} x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>
        <path className={styles.shape} d={OUTLINE} pathLength={1} />
        <g className={styles.dots} clipPath={`url(#${clipId})`}>
          {DOTS.map(([x, y], index) => (
            <circle key={index} cx={x} cy={y} r="2.2" />
          ))}
        </g>
        <rect
          className={styles.glow}
          width={ALGERIA_MAP_WIDTH}
          height={ALGERIA_MAP_HEIGHT}
          fill={`url(#${glowId})`}
          clipPath={`url(#${clipId})`}
        />
        <g>
          {ALGERIA_LIVE_ROUTES.map((city) => {
            const [x, y] = projectAlgeria(ALGERIA_CITIES[city]);
            return <circle key={city} className={styles.city} cx={x} cy={y} r="3" />;
          })}
        </g>
        <g ref={liveRef} />
      </svg>
    </div>
  );
}
