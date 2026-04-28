import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: string | number;
  delta?: string;
  trend?: "up" | "down" | "flat";
  icon: LucideIcon;
  tone?: "default" | "accent" | "danger" | "success";
}

const toneMap: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "text-foreground",
  accent: "text-accent",
  danger: "text-destructive",
  success: "text-success",
};

const iconToneMap: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "bg-muted/60 text-secondary ring-border",
  accent: "bg-accent/10 text-accent ring-accent/20",
  danger: "bg-destructive/10 text-destructive ring-destructive/20",
  success: "bg-success/10 text-success ring-success/20",
};

export function StatCard({ label, value, delta, trend = "flat", icon: Icon, tone = "default" }: StatCardProps) {
  return (
    <div className="group relative overflow-hidden rounded-xl border border-border bg-card p-5 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-card">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
      <div className="mb-5 flex items-start justify-between">
        <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-medium">{label}</div>
        <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg ring-1 transition-transform group-hover:scale-105", iconToneMap[tone])}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <div className={cn("font-serif text-[2rem] font-semibold leading-none tabular-nums tracking-tight", toneMap[tone])}>{value}</div>
        {delta && (
          <div
            className={cn(
              "text-[11px] font-mono",
              trend === "up" && "text-success",
              trend === "down" && "text-destructive",
              trend === "flat" && "text-muted-foreground",
            )}
          >
            {delta}
          </div>
        )}
      </div>
    </div>
  );
}