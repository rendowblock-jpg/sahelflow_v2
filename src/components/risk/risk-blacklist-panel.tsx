"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Search, UserX } from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StateSurface } from "@/components/shared/state-surface";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/hooks/use-i18n";
import { toast } from "@/lib/toast";

interface BlacklistedCustomer {
  id: string;
  name: string;
  phone: string;
  notes: string | null;
  orderCount: number;
}

interface Props {
  customers: BlacklistedCustomer[];
  canManage?: boolean;
}

export function RiskBlacklistPanel({ customers, canManage = false }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (customer) =>
        customer.name.toLowerCase().includes(q) ||
        customer.phone.toLowerCase().includes(q) ||
        (customer.notes ?? "").toLowerCase().includes(q),
    );
  }, [customers, query]);

  const handleRemove = async (customerId: string) => {
    if (!canManage) return;
    setRemovingId(customerId);
    try {
      const response = await fetch(`/api/risk/blacklist/${customerId}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error(t("error.removeFailed"));
      toast.success(t("risk.blacklist.remove"));
      router.refresh();
    } catch {
      toast.error(t("error.removeFromBlacklist"));
    } finally {
      setRemovingId(null);
      setConfirmId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Ban className="size-4" aria-hidden="true" />
          {t("risk.blacklist.title")}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t("risk.blacklist.subtitle")}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {customers.length === 0 ? (
          <StateSurface
            icon={UserX}
            title={t("risk.blacklist.empty")}
            tone="neutral"
            size="inline"
          />
        ) : (
          <>
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("common.search")}
                aria-label={t("common.search")}
                className="ps-8"
              />
            </div>
            {filteredCustomers.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                {t("common.noResults")}
              </p>
            ) : (
              <div className="space-y-2">
                {filteredCustomers.map((customer) => (
                  <div
                    key={customer.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-surface border p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/customers/${customer.id}`}
                          className="text-sm font-semibold text-foreground underline-offset-4 hover:underline"
                        >
                          {customer.name}
                        </Link>
                        <span dir="ltr" className="font-mono text-xs text-muted-foreground">
                          {customer.phone}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("risk.blacklist.orders")}: {customer.orderCount}
                        {customer.notes ? ` · ${customer.notes}` : ""}
                      </p>
                    </div>
                    {canManage ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmId(customer.id)}
                        disabled={removingId === customer.id}
                      >
                        {t("risk.blacklist.remove")}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>

      {canManage ? (
        <ConfirmDialog
          open={confirmId !== null}
          onOpenChange={(open) => !open && setConfirmId(null)}
          title={t("risk.blacklist.remove")}
          description={t("risk.blacklist.subtitle")}
          onConfirm={() => {
            if (confirmId) void handleRemove(confirmId);
          }}
        />
      ) : null}
    </Card>
  );
}
