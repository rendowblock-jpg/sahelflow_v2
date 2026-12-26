"use client";

import { useRef, useState } from "react";
import { Image as ImageIcon, Loader2, Trash2, Upload } from "lucide-react";

import { useI18n } from "@/hooks/use-i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { studioImageUrl, type StorefrontStudioProduct } from "./studio-types";

interface StudioImagePickerProps {
  label: string;
  value: string;
  onChange: (url: string) => void;
  products?: readonly StorefrontStudioProduct[];
  hint?: string;
  /** When true, only allows HTTPS URLs (strict hosted media contract). */
  httpsOnly?: boolean;
}

/**
 * Direct visual media control for Storefront Studio:
 * upload from computer, pick from existing product photos in one click,
 * or paste an HTTPS URL.
 */
export function StudioImagePicker({
  label,
  value,
  onChange,
  products = [],
  hint,
  httpsOnly = false,
}: StudioImagePickerProps) {
  const { locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const productImages = products
    .map((product) => ({ id: product.id, name: product.name, url: studioImageUrl(product.images) }))
    .filter((entry): entry is { id: string; name: string; url: string } => {
      if (!entry.url) return false;
      if (httpsOnly) return /^https:\/\//i.test(entry.url);
      return true;
    })
    .slice(0, 6);

  async function handleFile(file: File) {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("type", "image");
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!response.ok || !payload.url) {
        toast.error(
          payload.error ??
            (lang === "ar"
              ? "تعذر رفع الصورة."
              : lang === "fr"
                ? "Impossible de téléverser l'image."
                : "Could not upload image."),
        );
        return;
      }
      onChange(payload.url);
    } catch {
      toast.error(
        lang === "ar"
          ? "تعذر رفع الصورة."
          : lang === "fr"
            ? "Impossible de téléverser l'image."
            : "Could not upload image.",
      );
    } finally {
      setUploading(false);
    }
  }

  const uploadText =
    lang === "ar" ? "رفع صورة من الجهاز" : lang === "fr" ? "Importer une image" : "Upload image";
  const fromProductsText =
    lang === "ar" ? "أو اختر من صور المنتجات" : lang === "fr" ? "Ou choisir depuis vos produits" : "Or pick from products";
  const urlPlaceholder =
    lang === "ar" ? "أو الصق رابط HTTPS..." : lang === "fr" ? "Ou coller une URL HTTPS..." : "Or paste an HTTPS URL...";

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-body-sm font-medium text-foreground">{label}</span>
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            className="inline-flex items-center gap-1 rounded-control px-1.5 py-0.5 text-caption text-muted-foreground outline-none hover:bg-destructive-soft hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Trash2 className="size-3" aria-hidden="true" />
            <span>{lang === "ar" ? "إزالة" : lang === "fr" ? "Retirer" : "Remove"}</span>
          </button>
        ) : null}
      </div>

      {value ? (
        <div className="relative aspect-[16/9] overflow-hidden rounded-surface border bg-muted/40">
          {/* eslint-disable-next-line @next/next/no-img-element -- seller uploaded/authored preview */}
          <img src={value} alt="" className="size-full object-cover" />
        </div>
      ) : null}

      {!httpsOnly ? (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleFile(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className={cn(
              "flex min-h-9 w-full items-center justify-center gap-2 rounded-control border border-dashed border-border/80 bg-muted/25 px-3 py-2 text-caption font-medium text-foreground transition-colors",
              "hover:border-primary/45 hover:bg-primary-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            )}
          >
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="size-3.5 text-primary" aria-hidden="true" />
            )}
            <span>{uploadText}</span>
          </button>
        </>
      ) : null}

      {productImages.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">{fromProductsText}</p>
          <div className="grid grid-cols-6 gap-1.5">
            {productImages.map((item) => {
              const selected = value === item.url;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.name}
                  onClick={() => onChange(item.url)}
                  className={cn(
                    "relative aspect-square overflow-hidden rounded-control border bg-muted/40 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-primary ring-2 ring-primary/40"
                      : "border-border/70 hover:border-primary/40",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- product photo picker */}
                  <img src={item.url} alt={item.name} className="size-full object-cover" />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="relative">
        <ImageIcon
          className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="url"
          dir="ltr"
          value={value}
          placeholder={urlPlaceholder}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-full rounded-control border bg-background ps-8 pe-2.5 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      {hint ? <p className="text-[11px] leading-4 text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
