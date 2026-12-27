"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

function contentPath(pathname: string): string | null {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  if (path === "/settings") return null;
  return path;
}

export default function DashboardTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const reduceMotion = useReducedMotion();
  const [contentKey, setContentKey] = useState(
    () => contentPath(pathname) ?? pathname,
  );
  const nextContentPath = contentPath(pathname);
  if (nextContentPath !== null && nextContentPath !== contentKey) {
    setContentKey(nextContentPath);
  }

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  return (
    <div
      key={nextContentPath ?? contentKey}
      className={mounted && !reduceMotion ? "h-full sf-route-enter" : "h-full"}
    >
      {children}
    </div>
  );
}
