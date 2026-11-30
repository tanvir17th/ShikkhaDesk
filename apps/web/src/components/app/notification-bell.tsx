"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface NotificationItem { id: string; kind: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }

/** FR-073/074: in-app notification centre with read/unread state. Polls once a minute. */
export function NotificationBell() {
  const t = useTranslations("notifications");
  const lang = useLocale();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api<{ unread: number; items: NotificationItem[] }>("tenant/notifications?limit=20"),
    refetchInterval: 60_000,
  });
  const unread = q.data?.unread ?? 0;
  const read = async (body: { ids?: string[]; all?: boolean }) => {
    await api("tenant/notifications/read", { method: "POST", body }).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: ["notifications"] });
  };
  const when = (iso: string) => new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? t("unreadLabel", { count: unread }) : t("title")}>
          <Bell />
          {unread > 0 && (
            <span className="num absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">{t("title")}</p>
          {unread > 0 && (
            <Button variant="ghost" size="sm" onClick={() => void read({ all: true })}>
              <CheckCheck /> {t("markAll")}
            </Button>
          )}
        </div>
        {!q.data?.items.length ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {q.data.items.map((n) => (
              <li key={n.id}>
                <button
                  className={cn("flex w-full gap-2 px-3 py-2.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none", !n.readAt && "bg-primary/5")}
                  onClick={() => {
                    if (!n.readAt) void read({ ids: [n.id] });
                    if (n.link) router.push(n.link);
                  }}
                >
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-primary")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm", !n.readAt && "font-semibold")}>{n.title}</span>
                    {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {when(n.createdAt)}
                      {!n.readAt && <span className="sr-only"> · {t("unread")}</span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
