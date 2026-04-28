import { useState, useEffect } from "react";
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { useSemesterStore } from "@/store/semesterStore";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SOLVER_FIELDS = [
  { key: "time_limit_sec",      label: "Solver time limit (seconds)",     min: 10,  max: 300,  step: 10  },
  { key: "max_days_section",    label: "Max campus days per section",      min: 1,   max: 6,    step: 1   },
  { key: "campus_days_target",  label: "Target on-campus days per section",min: 1,   max: 4,    step: 1   },
  { key: "max_classes_per_day", label: "Max classes per day (soft)",       min: 2,   max: 8,    step: 1   },
  { key: "late_slot_start",     label: "Late slot threshold (period#)",    min: 10,  max: 26,   step: 1   },
  { key: "w_teacher_days",      label: "Weight: minimise teacher days",    min: 0,   max: 10,   step: 1   },
  { key: "w_load_balance",      label: "Weight: load balancing",           min: 0,   max: 10,   step: 1   },
  { key: "w_late_slots",        label: "Weight: avoid late slots",         min: 0,   max: 10,   step: 1   },
  { key: "w_room_compact",      label: "Weight: room compactness",         min: 0,   max: 10,   step: 1   },
  { key: "w_gaps",              label: "Weight: gap minimisation",         min: 0,   max: 10,   step: 1   },
  { key: "w_campus_grouping",   label: "Weight: campus day grouping",      min: 0,   max: 10,   step: 1   },
] as const;

export function SettingsModal({ open, onOpenChange }: SettingsModalProps) {
  const { settings, updateSettings } = useSemesterStore();
  const { toast } = useToast();

  const [yearsPast,   setYearsPast]   = useState(settings.yearsPast);
  const [yearsFuture, setYearsFuture] = useState(settings.yearsFuture);
  const [solver, setSolver] = useState<Record<string, number>>({});
  const [loadingSolver, setLoadingSolver] = useState(false);
  const [savingSolver,  setSavingSolver]  = useState(false);

  useEffect(() => {
    if (!open) return;
    setYearsPast(settings.yearsPast);
    setYearsFuture(settings.yearsFuture);
    setLoadingSolver(true);
    api.settings.getSolver()
      .then(data => setSolver(data as Record<string, number>))
      .catch(() => {})
      .finally(() => setLoadingSolver(false));
  }, [open, settings]);

  const handleSaveSemester = () => {
    if (yearsPast < 0 || yearsFuture < 0) {
      toast({ title: "Invalid", description: "Years must be non-negative", variant: "destructive" });
      return;
    }
    updateSettings({ yearsPast, yearsFuture });
    toast({ title: "Saved", description: "Semester range updated" });
    onOpenChange(false);
  };

  const handleSaveSolver = async () => {
    setSavingSolver(true);
    try {
      await api.settings.updateSolver(solver);
      toast({ title: "Saved", description: "Solver settings updated. Next generation will use new values." });
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    } finally {
      setSavingSolver(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Configure semester display and solver optimization parameters.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="semester">
          <TabsList className="w-full">
            <TabsTrigger value="semester" className="flex-1 text-xs">Semester</TabsTrigger>
            <TabsTrigger value="solver"   className="flex-1 text-xs">Solver</TabsTrigger>
          </TabsList>

          {/* Semester tab */}
          <TabsContent value="semester" className="mt-4">
            <div className="grid gap-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="yearsPast" className="text-right text-xs">Years past</Label>
                <Input
                  id="yearsPast" type="number" min="0"
                  value={yearsPast}
                  onChange={(e) => setYearsPast(parseInt(e.target.value) || 0)}
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="yearsFuture" className="text-right text-xs">Years future</Label>
                <Input
                  id="yearsFuture" type="number" min="0"
                  value={yearsFuture}
                  onChange={(e) => setYearsFuture(parseInt(e.target.value) || 0)}
                  className="col-span-3"
                />
              </div>
            </div>
            <DialogFooter className="mt-6">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={handleSaveSemester}>Save</Button>
            </DialogFooter>
          </TabsContent>

          {/* Solver tab */}
          <TabsContent value="solver" className="mt-4">
            {loadingSolver ? (
              <div className="py-8 text-center text-sm text-muted-foreground">Loading settings...</div>
            ) : (
              <div className="space-y-5">
                {SOLVER_FIELDS.map(({ key, label, min, max, step }) => (
                  <div key={key}>
                    <div className="mb-2 flex items-center justify-between">
                      <Label className="text-xs">{label}</Label>
                      <span className="font-mono text-sm tabular-nums text-foreground">
                        {solver[key] ?? "—"}
                      </span>
                    </div>
                    <Slider
                      min={min} max={max} step={step}
                      value={[solver[key] ?? min]}
                      onValueChange={([v]) => setSolver(s => ({ ...s, [key]: v }))}
                      className="w-full"
                    />
                    <div className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
                      <span>{min}</span>
                      <span>{max}</span>
                    </div>
                  </div>
                ))}

                <div className="rounded-lg bg-muted/40 p-3 text-[11px] text-muted-foreground">
                  <strong>Note:</strong> Slots per day is fixed at 26 (07:30–20:30, 30-min blocks).
                  Teacher breaks are controlled via availability settings per faculty member.
                  Changes take effect on the next schedule generation.
                </div>
              </div>
            )}
            <DialogFooter className="mt-6">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={handleSaveSolver} disabled={savingSolver || loadingSolver}>
                {savingSolver ? "Saving..." : "Save solver settings"}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}