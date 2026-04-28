import { useMemo, useState } from "react";
import { Repeat2 } from "lucide-react";
import { type ScheduledClass } from "@/lib/api";
import { cn, days, fmtHour, halfHours } from "@/lib/utils";    // ‹─ import halfHours

const colorMap: Record<number, string> = {
  1: "bg-class-1/10 border-l-class-1 text-class-1 hover:bg-class-1/15",
  2: "bg-class-2/10 border-l-class-2 text-class-2 hover:bg-class-2/15",
  3: "bg-class-3/10 border-l-class-3 text-class-3 hover:bg-class-3/15",
  4: "bg-class-4/10 border-l-class-4 text-class-4 hover:bg-class-4/15",
  5: "bg-class-5/10 border-l-class-5 text-class-5 hover:bg-class-5/15",
  6: "bg-class-6/10 border-l-class-6 text-class-6 hover:bg-class-6/15",
  7: "bg-class-7/10 border-l-class-7 text-class-7 hover:bg-class-7/15",
};

interface ScheduleGridProps {
  filterSection?: string;
  scheduleData?: ScheduledClass[];
}

export function ScheduleGrid({ filterSection, scheduleData }: ScheduleGridProps) {
  const [hovered, setHovered] = useState<number | null>(null);

  const data = scheduleData ?? [];

  const filtered = useMemo(
    () => (filterSection ? data.filter((item) => item.sectionLabel === filterSection) : data),
    [filterSection, data],
  );

  // Build a lookup keyed by (day, half‑hour float) → ScheduledClass
  // Each class occupies every half‑hour slot from its start to start+duration-0.5
  const lookup = useMemo(() => {
    const map = new Map<string, ScheduledClass>();
    filtered.forEach((item) => {
      const start = item.startHour + (item.startMinute || 0) / 60;   // e.g. 8.5
      const duration = item.duration;                                // in hours
      // Add an entry for each 0.5h slot the class occupies
      for (let h = start; h < start + duration; h += 0.5) {
        map.set(`${item.day}-${h}`, item);
      }
    });
    return map;
  }, [filtered]);

  const conflictCount = filtered.filter((item) => item.conflicts).length ?? 0;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      {/* Header same as before */}
      <div className="flex items-center justify-between border-b border-border bg-gradient-to-b from-muted/40 to-transparent px-6 py-5">
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/5 ring-1 ring-primary/10">
            <Repeat2 className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h3 className="font-serif text-lg leading-tight text-foreground">Weekly Master Schedule</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Recurs every week of the semester · {filtered.length} sessions ·{" "}
              <span className={cn("font-medium", conflictCount === 0 ? "text-success" : "text-destructive")}>
                {conflictCount} {conflictCount === 1 ? "conflict" : "conflicts"}
              </span>
            </p>
          </div>
        </div>
        <div className="hidden items-center gap-2 rounded-full border border-border bg-background/60 px-3 py-1.5 sm:flex">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Solver verified</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[860px]">
          {/* Sticky header row */}
          <div className="sticky top-0 z-10 grid grid-cols-[88px_repeat(6,1fr)] border-b border-border bg-card/95 backdrop-blur">
            <div className="px-3 py-3.5 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">Time</div>
            {days.map((day) => (
              <div key={day} className="border-l border-border px-3 py-3.5 text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground/80">
                {day}
              </div>
            ))}
          </div>

          {/* Half‑hour rows */}
          {halfHours.map((hour) => (
            <div key={hour} className="grid min-h-[30px] grid-cols-[88px_repeat(6,1fr)] border-b border-border/50 last:border-b-0">
              <div className="border-r border-border bg-muted/20 px-3 py-1 text-right text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                {fmtHour(hour)}
              </div>
              {days.map((_, idx) => {
                const day = idx + 1;
                const item = lookup.get(`${day}-${hour}`);
                // Only render class card on its first slot (isStart)
                const isStart = item && Math.abs(item.startHour + (item.startMinute || 0) / 60 - hour) < 0.01;

                // If not start slot, render empty placeholder
                if (item && !isStart) {
                  return <div key={day} className="border-l border-border/50" />;
                }

                return (
                  <div key={day} className="relative border-l border-border/50 p-0.5 transition-colors hover:bg-muted/20">
                    {isStart && item && (
                      <div
                        onMouseEnter={() => setHovered(item.id)}
                        onMouseLeave={() => setHovered(null)}
                        className={cn(
                          "absolute inset-x-0.5 cursor-pointer overflow-hidden rounded-lg border-l-[3px] px-2 py-1 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card",
                          colorMap[item.colorIndex],
                        )}
                        style={{
                          top: 2,
                          // Height based on duration: each 0.5h = 30px row height
                          height: `calc(${item.duration * 2} * 30px - 4px)`,
                        }}
                      >
                        <div className="flex items-baseline justify-between gap-1">
                          <div className="font-mono text-[10px] font-bold tracking-wider">{item.subjectCode}</div>
                          <div className="rounded-sm bg-foreground/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider opacity-70">
                            {item.type === "lab" ? "LAB" : "LEC"}
                          </div>
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[11px] font-semibold leading-tight text-foreground">{item.subjectName}</div>
                        <div className="mt-0.5 space-y-0.5">
                          <div className="truncate text-[10px] text-foreground/75">{item.teacher}</div>
                          <div className="flex items-center justify-between gap-1 text-[10px] text-foreground/60">
                            <span className="truncate">{item.room}</span>
                            <span className="rounded-sm bg-foreground/5 px-1 font-mono">{item.sectionLabel}</span>
                          </div>
                        </div>
                        {hovered === item.id && (
                          <div className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-accent/70 ring-offset-1 ring-offset-card" />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}