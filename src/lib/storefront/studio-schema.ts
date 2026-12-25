import { z } from "zod";

import { STOREFRONT_PAGE_MODES, STOREFRONT_TEMPLATE_IDS } from "./presentation-types";
import { STOREFRONT_TRACKING_PATTERNS } from "./studio-tracking";

const color = z.string().regex(/^#[0-9a-f]{6}$/i);

export const storefrontOfferTierSchema = z
  .object({
    q: z.number().int().min(2).max(100),
    t: z.number().int().min(0).max(999_999_999),
  })
  .strict();

export const storefrontOfferLadderSchema = z
  .array(storefrontOfferTierSchema)
  .max(5)
  .superRefine((tiers, context) => {
    for (let i = 1; i < tiers.length; i += 1) {
      if (tiers[i]!.q <= tiers[i - 1]!.q) {
        context.addIssue({
          code: "custom",
          path: [i, "q"],
          message: "Offer tier quantities must be strictly increasing",
        });
      }
    }
  });

export const storefrontOffersSchema = z.record(
  z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/),
  storefrontOfferLadderSchema,
);
const text = (max: number) => z.string().max(max);
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/);
const httpsUrl = z
  .string()
  .url()
  .max(2_048)
  .refine((value) => new URL(value).protocol === "https:");
const settingValue = z.union([
  z.string().max(2_000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
const settings = z.record(z.string().max(80), settingValue);

function settingText(
  value: Record<string, string | number | boolean | null>,
  key: string,
): string | null {
  const candidate = value[key];
  return typeof candidate === "string" ? candidate : null;
}

function addMaxTextIssue(
  context: z.RefinementCtx,
  value: string | null,
  max: number,
  path: (string | number)[],
  label: string,
) {
  if (value !== null && value.length > max) {
    context.addIssue({
      code: "custom",
      path,
      message: `${label} exceeds ${max} characters`,
    });
  }
}

const storefrontMediaSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            id,
            url: httpsUrl,
            alt: text(240),
            position: z.number().int().min(0).max(7),
          })
          .strict(),
      )
      .max(8),
    coverMediaId: id.nullable(),
  })
  .strict()
  .superRefine((media, context) => {
    const ids = new Set(media.items.map((item) => item.id));
    if (ids.size !== media.items.length) {
      context.addIssue({ code: "custom", message: "Duplicate media id" });
    }
    if (media.items.some((item, index) => item.position !== index)) {
      context.addIssue({
        code: "custom",
        message: "Media positions must be contiguous",
      });
    }
    if (media.coverMediaId !== null && !ids.has(media.coverMediaId)) {
      context.addIssue({
        code: "custom",
        message: "Cover media must belong to its media set",
      });
    }
  });

const storefrontSectionSchema = z
  .object({
    id,
    type: z.enum([
      "announcement",
      "navbar",
      "hero",
      "trust",
      "featured-products",
      "product-grid",
      "categories",
      "media",
      "testimonials",
      "faq",
      "cod-checkout",
      "support",
      "footer",
    ]),
    enabled: z.boolean(),
    settings,
    blocks: z
      .array(z.object({ id, type: id, settings }).strict())
      .max(50),
  })
  .strict()
  .superRefine((section, context) => {
    if (section.type === "media") {
      addMaxTextIssue(
        context,
        settingText(section.settings, "eyebrow"),
        80,
        ["settings", "eyebrow"],
        "Media eyebrow",
      );
      addMaxTextIssue(
        context,
        settingText(section.settings, "title"),
        140,
        ["settings", "title"],
        "Media title",
      );
      addMaxTextIssue(
        context,
        settingText(section.settings, "body"),
        1_000,
        ["settings", "body"],
        "Media body",
      );
      addMaxTextIssue(
        context,
        settingText(section.settings, "imageAlt"),
        240,
        ["settings", "imageAlt"],
        "Media image description",
      );

      const imageUrl = settingText(section.settings, "imageUrl");
      if (imageUrl && imageUrl.trim()) {
        const trimmed = imageUrl.trim();
        const isLocalUpload = trimmed.startsWith("/uploads/");
        const parsed = httpsUrl.safeParse(trimmed);
        if (!isLocalUpload && !parsed.success) {
          context.addIssue({
            code: "custom",
            path: ["settings", "imageUrl"],
            message: "Media image URL must use HTTPS",
          });
        }
      }

      const align = settingText(section.settings, "align");
      if (align && align !== "split" && align !== "media-end") {
        context.addIssue({
          code: "custom",
          path: ["settings", "align"],
          message: "Unsupported media alignment",
        });
      }
    }

    if (section.type === "featured-products" || section.type === "product-grid") {
      addMaxTextIssue(
        context,
        settingText(section.settings, "title"),
        120,
        ["settings", "title"],
        "Catalog section title",
      );
    }

    if (section.type === "categories") {
      addMaxTextIssue(
        context,
        settingText(section.settings, "title"),
        120,
        ["settings", "title"],
        "Category section title",
      );
    }

    if (section.type === "footer") {
      addMaxTextIssue(
        context,
        settingText(section.settings, "tagline"),
        240,
        ["settings", "tagline"],
        "Footer tagline",
      );
    }

    if (section.type === "testimonials") {
      addMaxTextIssue(
        context,
        settingText(section.settings, "title"),
        120,
        ["settings", "title"],
        "Testimonials title",
      );
      section.blocks.forEach((block, index) => {
        if (block.type !== "testimonial") {
          context.addIssue({
            code: "custom",
            path: ["blocks", index, "type"],
            message: "Testimonials sections only accept testimonial blocks",
          });
        }
        addMaxTextIssue(
          context,
          settingText(block.settings, "quote"),
          1_000,
          ["blocks", index, "settings", "quote"],
          "Testimonial quote",
        );
        addMaxTextIssue(
          context,
          settingText(block.settings, "name"),
          120,
          ["blocks", index, "settings", "name"],
          "Testimonial name",
        );
        addMaxTextIssue(
          context,
          settingText(block.settings, "role"),
          160,
          ["blocks", index, "settings", "role"],
          "Testimonial role",
        );
      });
    }

    if (section.type === "faq") {
      addMaxTextIssue(
        context,
        settingText(section.settings, "title"),
        120,
        ["settings", "title"],
        "FAQ title",
      );
      section.blocks.forEach((block, index) => {
        if (block.type !== "faq") {
          context.addIssue({
            code: "custom",
            path: ["blocks", index, "type"],
            message: "FAQ sections only accept FAQ blocks",
          });
        }
        addMaxTextIssue(
          context,
          settingText(block.settings, "question"),
          240,
          ["blocks", index, "settings", "question"],
          "FAQ question",
        );
        addMaxTextIssue(
          context,
          settingText(block.settings, "answer"),
          1_600,
          ["blocks", index, "settings", "answer"],
          "FAQ answer",
        );
      });
    }
  });

export const storefrontCompositionSchema = z
  .object({
    page: z.enum(["home", "product", "checkout", "thank-you"]),
    sections: z.array(storefrontSectionSchema).min(1).max(50),
  })
  .strict()
  .superRefine((composition, context) => {
    const ids = composition.sections.flatMap((section) => [
      section.id,
      ...section.blocks.map((block) => block.id),
    ]);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: "custom",
        message: "Section and block ids must be unique",
      });
    }
  });

const storefrontContactSchema = z
  .object({
    phone: text(64),
    whatsapp: text(64),
    email: text(254),
    address: text(240),
  })
  .strict();

/** Optional ad-tracking ids. "" means removed (the Studio normalises it away before save and publish). Strict on purpose: the id ends up inside a script the buyer runs. */
const storefrontTrackingSchema = z
  .object({
    metaPixelId: z.union([z.literal(""), z.string().regex(new RegExp(STOREFRONT_TRACKING_PATTERNS.meta))]).optional(),
    tiktokPixelId: z.union([z.literal(""), z.string().regex(new RegExp(STOREFRONT_TRACKING_PATTERNS.tiktok))]).optional(),
  })
  .strict();

/** Legal pages of the hosted store. The limits are repeated in control-plane/storefront/shared.ts (validPublicLegal); studio-legal.test.ts keeps both equal. */
export const STOREFRONT_LEGAL_LIMITS = { sellerName: 120, registerNumber: 60, extraReturns: 600, extraTerms: 1500, maxReturnDays: 30 } as const;
export const STOREFRONT_RETURN_SHIPPING = ["seller", "buyer", "none"] as const;

export const storefrontLegalSchema = z
  .object({
    sellerName: z.string().trim().min(1).max(STOREFRONT_LEGAL_LIMITS.sellerName),
    registerNumber: text(STOREFRONT_LEGAL_LIMITS.registerNumber),
    returnsDays: z.number().int().min(0).max(STOREFRONT_LEGAL_LIMITS.maxReturnDays),
    returnShipping: z.enum(STOREFRONT_RETURN_SHIPPING),
    extraReturns: text(STOREFRONT_LEGAL_LIMITS.extraReturns),
    extraTerms: text(STOREFRONT_LEGAL_LIMITS.extraTerms),
    /** Empty until the seller presses "I read this"; valid only for the texts it was pressed on (studio-legal.ts). */
    reviewedFingerprint: z.string().max(16),
  })
  .strict();

export type StorefrontLegal = z.infer<typeof storefrontLegalSchema>;

const storefrontBuilderSchema = z
  .object({
    schemaVersion: z.literal(1),
    composition: storefrontCompositionSchema,
    productMedia: z.record(id, storefrontMediaSchema),
    collections: z
      .array(
        z
          .object({
            id,
            title: text(120),
            slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),
            enabled: z.boolean(),
            productIds: z.array(id).max(500),
            media: storefrontMediaSchema,
          })
          .strict(),
      )
      .max(100),
    seo: z
      .object({
        title: text(120),
        description: text(320),
        socialImageUrl: httpsUrl.nullable(),
        noIndex: z.boolean(),
      })
      .strict(),
    // Existing V2 rows predate contact-in-theme. Defaulting here upgrades them in
    // memory without invalidating their composition, SEO, media or shipping state.
    contact: storefrontContactSchema.optional().default({
      phone: "",
      whatsapp: "",
      email: "",
      address: "",
    }),
    domain: z
      .object({
        hostname: z.string().max(253).nullable(),
        status: z.enum(["disconnected", "pending", "verified", "error"]),
        verificationName: z.string().max(253).nullable(),
        verificationValue: z.string().max(512).nullable(),
        lastCheckedAt: z.string().datetime().nullable(),
      })
      .strict(),
    shippingRules: z
      .array(
        z
          .object({
            wilayaCode: z.string().regex(/^(0[1-9]|[1-5][0-9]|6[0-9])$/),
            deliveryMode: z.enum(["home", "desk"]),
            feeDzd: z.number().int().min(0).max(100_000),
          })
          .strict(),
      )
      .max(138),
    // Wire/DB home of the legal block (theme JSON, like contact): the Studio lifts it into draft.legal on load.
    legal: storefrontLegalSchema.optional(),
    // Wire/DB home of quantity offer ladders: the Studio lifts it into draft.offers on load; never enters publicArtifact.theme.
    offers: storefrontOffersSchema.optional(),
  })
  .strict()
  .superRefine((builder, context) => {
    const keys = builder.shippingRules.map(
      (rule) => `${rule.wilayaCode}:${rule.deliveryMode}`,
    );
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: "custom",
        path: ["shippingRules"],
        message: "Duplicate shipping rule",
      });
    }
  });

export const storefrontStudioThemeSchema = z
  .object({
    schemaVersion: z.literal(2),
    template: z.enum(STOREFRONT_TEMPLATE_IDS),
    mode: z.enum(STOREFRONT_PAGE_MODES).optional(),
    primaryColor: color,
    accentColor: color,
    backgroundColor: color,
    surfaceColor: color,
    textColor: color,
    showPrices: z.boolean(),
    showStock: z.boolean(),
    density: z.enum(["airy", "balanced", "compact"]),
    radius: z.enum(["soft", "rounded", "sharp"]),
    announcement: z.object({ enabled: z.boolean(), text: text(160) }),
    hero: z.object({
      enabled: z.boolean(),
      style: z.enum(["editorial", "split", "centered"]),
      eyebrow: text(80),
      headline: text(140),
      body: text(320),
      ctaLabel: text(60),
    }),
    catalog: z.object({
      cardStyle: z.enum(["minimal", "elevated", "outlined"]),
      imageRatio: z.enum(["square", "portrait", "landscape"]),
      showSku: z.boolean(),
      showCategoryNavigation: z.boolean(),
    }),
    checkout: z.object({
      layout: z.enum(["drawer", "sticky", "inline"]),
      showOrderNotes: z.boolean(),
      showCodPromise: z.boolean(),
      codPromiseText: text(180),
    }),
    trust: z.object({
      showCodBadge: z.boolean(),
      showPhoneConfirmationBadge: z.boolean(),
      showDeliveryBadge: z.boolean(),
      showSupportBadge: z.boolean(),
    }),
    builder: storefrontBuilderSchema,
    // Optional and without a schema version bump (like builder.contact): rows saved before it existed stay valid and gain no key.
    tracking: storefrontTrackingSchema.optional(),
  })
  .strict();

export const storefrontStudioDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),
    description: z.string().max(500),
    theme: storefrontStudioThemeSchema,
    selectedProductIds: z.array(z.string().min(2).max(128)).min(1).max(500),
    isActive: z.boolean(),
    legal: storefrontLegalSchema.optional(),
    offers: storefrontOffersSchema.optional(),
  })
  .strict();
