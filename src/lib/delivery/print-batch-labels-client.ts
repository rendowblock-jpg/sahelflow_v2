"use client";

/**
 * Opens the merged 100×150mm A6 thermal batch bordereau HTML sheet (with
 * scannable Code128B barcodes) returned by `POST /api/delivery/labels/batch`
 * in a clean print-ready browser window.
 */
export async function openBatchA6PrintSheet(
  deliveryIds: readonly string[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const uniqueIds = [...new Set(deliveryIds.map((id) => id.trim()).filter(Boolean))].slice(0, 100);
  if (uniqueIds.length === 0) {
    return { ok: false, error: "No deliveries selected for label printing." };
  }
  let response: Response;
  try {
    response = await fetch("/api/delivery/labels/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deliveryIds: uniqueIds }),
    });
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error && error.message
          ? error.message
          : "Network error while generating A6 labels.",
    };
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: body.error || "Failed to generate A6 labels." };
  }
  const html = await response.text();
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const popup = window.open(url, "_blank", "noopener,noreferrer");
  if (!popup) {
    // Fallback download when popup blocker intervenes
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `sahelflow-a6-labels-${uniqueIds.length}.html`;
    anchor.click();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { ok: true };
}
