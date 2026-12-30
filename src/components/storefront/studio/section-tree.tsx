"use client";

import { useState } from "react";
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  HelpCircle,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  Megaphone,
  MessageSquareQuote,
  Navigation,
  PanelBottom,
  Plus,
  Headphones,
  Sparkles,
  Tags,
  Trash2,
  Truck,
  type LucideIcon,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/hooks/use-i18n";
import {
  type StorefrontSection,
  type StorefrontSectionType,
} from "@/lib/storefront/studio-sections";
import { cn } from "@/lib/utils";

const SECTION_GROUPS: ReadonlyArray<{
  id: string;
  labelAr: string;
  labelFr: string;
  labelEn: string;
  types: readonly StorefrontSectionType[];
}> = [
  {
    id: "story",
    labelAr: "الرأس والعرض البصري",
    labelFr: "En-tête & histoire",
    labelEn: "Header & Visual Story",
    types: ["announcement", "navbar", "hero", "media"],
  },
  {
    id: "sell",
    labelAr: "المنتجات والطلب COD",
    labelFr: "Produits & commande COD",
    labelEn: "Catalog & COD Checkout",
    types: ["featured-products", "product-grid", "categories", "cod-checkout"],
  },
  {
    id: "trust",
    labelAr: "الثقة والأسئلة والدعم",
    labelFr: "Confiance, avis & support",
    labelEn: "Trust, Proof & Support",
    types: ["trust", "testimonials", "faq", "support", "footer"],
  },
];

export const SECTION_LABEL_KEYS: Record<StorefrontSectionType, string> = {
  announcement: "storefront.studio.section.announcement",
  navbar: "storefront.studio.section.navbar",
  hero: "storefront.studio.section.hero",
  trust: "storefront.studio.section.trust",
  "featured-products": "storefront.studio.section.featuredProducts",
  "product-grid": "storefront.studio.section.productGrid",
  categories: "storefront.studio.section.categories",
  media: "storefront.studio.section.media",
  testimonials: "storefront.studio.section.testimonials",
  faq: "storefront.studio.section.faq",
  "cod-checkout": "storefront.studio.section.codCheckout",
  support: "storefront.studio.section.support",
  footer: "storefront.studio.section.footer",
};

export const SECTION_ICONS: Record<StorefrontSectionType, LucideIcon> = {
  announcement: Megaphone,
  navbar: Navigation,
  hero: LayoutTemplate,
  trust: BadgeCheck,
  "featured-products": Sparkles,
  "product-grid": LayoutGrid,
  categories: Tags,
  media: ImageIcon,
  testimonials: MessageSquareQuote,
  faq: HelpCircle,
  "cod-checkout": Truck,
  support: Headphones,
  footer: PanelBottom,
};

type Props = {
  sections: readonly StorefrontSection[];
  selected: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onReorder: (id: string, targetIndex: number) => void;
  onToggle: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAdd: (type: StorefrontSectionType) => void;
};

export function SectionTree({
  sections,
  selected,
  onSelect,
  onMove,
  onReorder,
  onToggle,
  onDuplicate,
  onDelete,
  onAdd,
}: Props) {
  const { t, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const clearDrag = () => {
    setDraggingId(null);
    setDropIndex(null);
  };

  // Tree pattern: one tab stop (the selected row, else the first); arrows move between rows.
  const focusableId = sections.some((section) => section.id === selected)
    ? selected
    : (sections[0]?.id ?? null);

  function moveTreeFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.hasAttribute("data-section-select")) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-section-select]"));
    const at = items.indexOf(target);
    let nextIndex = at;
    if (event.key === "ArrowDown") nextIndex = Math.min(items.length - 1, at + 1);
    else if (event.key === "ArrowUp") nextIndex = Math.max(0, at - 1);
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    items[nextIndex]?.focus();
  }

  return (
    <div className="space-y-2.5">
      <div
        className="space-y-0.5"
        role="tree"
        aria-orientation="vertical"
        aria-label={t("storefront.studio.sectionsLabel")}
        onKeyDown={moveTreeFocus}
      >
        {sections.map((section, index) => {
          const active = selected === section.id;
          const dragging = draggingId === section.id;
          const dropTarget =
            draggingId !== null && draggingId !== section.id && dropIndex === index;
          const Icon = SECTION_ICONS[section.type];
          return (
            <div
              key={section.id}
              role="treeitem"
              aria-level={1}
              aria-selected={active}
              draggable
              data-storefront-section-row={section.id}
              data-storefront-section-type={section.type}
              data-dragging={dragging ? "true" : undefined}
              data-drop-target={dropTarget ? "true" : undefined}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", section.id);
                setDraggingId(section.id);
                setDropIndex(index);
              }}
              onDragOver={(event) => {
                if (!draggingId || draggingId === section.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropIndex(index);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const id = event.dataTransfer.getData("text/plain") || draggingId;
                if (id && id !== section.id) onReorder(id, index);
                clearDrag();
              }}
              onDragEnd={clearDrag}
              className={cn(
                "group relative overflow-hidden rounded-control border transition-[border-color,background-color,box-shadow,opacity,transform]",
                active
                  ? "border-primary/35 bg-primary-subtle"
                  : "border-transparent hover:bg-muted/60",
                dragging && "scale-[0.985] opacity-55",
                dropTarget && "border-primary bg-primary-soft",
              )}
            >
              {active || dropTarget ? (
                <span
                  className="absolute inset-block-2 start-0 w-0.5 rounded-full bg-primary"
                  aria-hidden="true"
                />
              ) : null}

              <div className="flex min-w-0 items-center gap-0.5 px-1 py-0.5">
                <span
                  className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded-control text-muted-foreground/50 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing"
                  title={t("storefront.studio.sectionsLabel")}
                  aria-hidden="true"
                >
                  <GripVertical className="size-3.5" />
                </span>

                <button
                  type="button"
                  data-section-select={section.id}
                  tabIndex={section.id === focusableId ? 0 : -1}
                  onClick={() => onSelect(section.id)}
                  onKeyDown={(event) => {
                    if (!event.altKey) return;
                    if (event.key === "ArrowUp" && index > 0) {
                      event.preventDefault();
                      onMove(section.id, -1);
                    }
                    if (event.key === "ArrowDown" && index < sections.length - 1) {
                      event.preventDefault();
                      onMove(section.id, 1);
                    }
                  }}
                  className={cn(
                    "min-w-0 flex-1 rounded-control px-1 py-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    !section.enabled && "text-muted-foreground",
                  )}
                  aria-current={active ? "true" : undefined}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        active ? "text-primary" : "text-muted-foreground",
                      )}
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-body-sm",
                        active ? "font-semibold" : "font-medium",
                        !section.enabled && "line-through decoration-muted-foreground/50",
                      )}
                    >
                      {t(SECTION_LABEL_KEYS[section.type])}
                    </span>
                  </span>
                </button>

                <TreeAction
                  label={t(
                    section.enabled
                      ? "storefront.studio.hideSection"
                      : "storefront.studio.showSection",
                  )}
                  onClick={() => onToggle(section.id)}
                  className={cn(
                    section.enabled && !active &&
                      "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                  )}
                >
                  {section.enabled ? <Eye /> : <EyeOff />}
                </TreeAction>
              </div>

              {active ? (
                <div data-studio-section-actions="true" className="flex flex-nowrap items-center justify-between gap-1.5 border-t border-primary/15 px-1.5 py-1">
                  <div className="flex shrink-0 items-center gap-0.5">
                    <TreeAction
                      label={t("storefront.studio.moveUp")}
                      disabled={index === 0}
                      onClick={() => onMove(section.id, -1)}
                    >
                      <ChevronUp />
                    </TreeAction>
                    <TreeAction
                      label={t("storefront.studio.moveDown")}
                      disabled={index === sections.length - 1}
                      onClick={() => onMove(section.id, 1)}
                    >
                      <ChevronDown />
                    </TreeAction>
                    <TreeAction
                      label={t("storefront.studio.duplicateSection")}
                      onClick={() => onDuplicate(section.id)}
                    >
                      <Copy />
                    </TreeAction>
                  </div>
                  <TreeAction
                    label={t("storefront.studio.deleteSection")}
                    disabled={sections.length === 1}
                    destructive
                    onClick={() => onDelete(section.id)}
                  >
                    <Trash2 />
                  </TreeAction>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex min-h-9 w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-body-sm font-medium text-primary outline-none transition-colors hover:bg-primary-subtle focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-4" aria-hidden="true" />
            {t("storefront.studio.addSection")}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="bottom"
          align="start"
          sideOffset={6}
          className="max-h-96 w-[var(--radix-dropdown-menu-trigger-width)] min-w-60 overflow-y-auto"
        >
          {SECTION_GROUPS.map((group, groupIndex) => (
            <div key={group.id}>
              {groupIndex > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel className="text-[11px] font-semibold text-muted-foreground">
                {lang === "ar" ? group.labelAr : lang === "fr" ? group.labelFr : group.labelEn}
              </DropdownMenuLabel>
              {group.types.map((type) => {
                const Icon = SECTION_ICONS[type];
                return (
                  <DropdownMenuItem key={type} onSelect={() => onAdd(type)} className="gap-2.5">
                    <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                    {t(SECTION_LABEL_KEYS[type])}
                  </DropdownMenuItem>
                );
              })}
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function TreeAction({
  label,
  disabled,
  destructive = false,
  onClick,
  className,
  children,
}: {
  label: string;
  disabled?: boolean;
  destructive?: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex size-7 items-center justify-center rounded-control outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-3.5",
        destructive
          ? "text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}
