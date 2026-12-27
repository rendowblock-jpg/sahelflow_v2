import { readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { shopContext } from "@/lib/db";
import { dataRoot } from "@/lib/storage/data-root";

export const dynamic = "force-dynamic";

const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,120}$/;
const SAFE_FILENAME = /^[A-Za-z0-9._-]{1,160}.(webp|png|jpe?g|gif|avif)$/i;

const MIME_BY_EXT: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  avif: "image/avif",
};

type RouteContext = { params: Promise<{ shopSegment: string; filename: string }> };

function resolveSafeUpload(rootDir: string, segment: string, filename: string): string | null {
  const dir = resolve(join(rootDir, segment));
  const candidate = resolve(join(dir, filename));
  if (!candidate.startsWith(dir + sep)) return null;
  return candidate;
}

export async function GET(_req: NextRequest, { params }: RouteContext) {
  const { shopSegment, filename } = await params;
  const activeSegment = shopContext.shopId.replace(/[^A-Za-z0-9._-]/g, "_");
  if (
    !SAFE_SEGMENT.test(shopSegment) ||
    shopSegment !== activeSegment ||
    !SAFE_FILENAME.test(filename)
  ) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";

  const roots = [
    join(dataRoot(), "uploads"),
    join(process.cwd(), "public", "uploads"),
  ];

  for (const rootDir of roots) {
    const filePath = resolveSafeUpload(rootDir, shopSegment, filename);
    if (!filePath) continue;
    try {
      const bytes = await readFile(filePath);
      return new NextResponse(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      // Try fallback root
    }
  }

  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
