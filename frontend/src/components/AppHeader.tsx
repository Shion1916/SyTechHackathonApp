import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Search, Sparkles, ChevronDown, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useSemesterStore, getSemesterDisplay } from "@/store/semesterStore";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

interface AppHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  showGenerate?: boolean;   // only Schedule page passes this
}

export function AppHeader({ title, subtitle, action, showGenerate }: AppHeaderProps) {
  const { current, available, loadSettings, setCurrent } = useSemesterStore();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleGenerate = async () => {
    if (!current) return;
    setGenerating(true);
    try {
      const courses = await api.courses.list({
        semester:      current.semester,
        academic_year: current.academic_year,
      });

      if (courses.length === 0) {
        toast({
          title:       "No courses",
          description: "No courses found for this semester.",
          variant:     "destructive",
        });
        return;
      }

      const t0 = performance.now();
      let totalClasses = 0;
      const failures: string[] = [];

      for (const course of courses) {
        try {
          const result = await api.schedule.generate({
            courseId:      course.id,
            semester:      current.semester,
            academic_year: current.academic_year,
          });

          const runtime_seconds = (performance.now() - t0) / 1000;

          // Save run regardless of status
          await api.schedule.saveRun({
            course_id:       course.id,
            semester:        current.semester,
            academic_year:   current.academic_year,
            runtime_seconds: result.runtime_seconds ?? runtime_seconds,
            status:          result.status,
            conflicts:       result.conflicts ?? 0,
            log:             result.solver_log ?? undefined,
          });

          if (result.status === "ok") {
            totalClasses += result.classes.length;
          } else {
            failures.push(`${course.code}: ${result.violations?.[0] ?? "infeasible"}`);
          }
        } catch (err: any) {
          if (err?.status === 423) {
            // Published — skip silently, don't count as failure
            failures.push(`${course.code}: published (skipped)`);
          } else {
            failures.push(`${course.code}: request failed`);
          }
        }
      }

      if (failures.length === 0) {
        toast({
          title:       "Semester schedule generated",
          description: `${totalClasses} classes scheduled across ${courses.length} courses.`,
        });
      } else {
        toast({
          title:       `${courses.length - failures.length} / ${courses.length} courses scheduled`,
          description: failures.join(" · "),
          variant:     "destructive",
        });
      }
      setDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-card/80 backdrop-blur px-6">
        <div className="flex items-center gap-3 min-w-0">
          <SidebarTrigger className="text-muted-foreground hover:text-foreground" />
          <div className="h-6 w-px bg-border" />
          <div className="min-w-0">
            <h1 className="font-serif text-xl text-foreground truncate">{title}</h1>
            {subtitle && (
              <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative hidden md:block">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search rooms, courses, faculty…"
              className="pl-9 w-72 h-9 bg-background/60 border-border/70"
            />
          </div>

          {/* Semester dropdown — controls Schedule + Courses display */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2 border-border/70">
                <span className="text-xs font-medium">
                  {current ? getSemesterDisplay(current) : "Select semester"}
                </span>
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {available.map((sem) => (
                <DropdownMenuItem
                  key={`${sem.semester}-${sem.academic_year}`}
                  onClick={() => setCurrent(sem)}
                >
                  {getSemesterDisplay(sem)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {action}

          {/* Only shown on Schedule page */}
          {showGenerate && (
            <Button
              size="sm"
              className="gap-1.5 bg-accent text-accent-foreground hover:bg-accent/90"
              onClick={() => setDialogOpen(true)}
              disabled={!current}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Generate
            </Button>
          )}
        </div>
      </header>

      {/* Confirmation dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Generate Semester Schedule</DialogTitle>
            <DialogDescription>
              This will generate schedules for <strong>all courses</strong> in{" "}
              <strong>{current ? getSemesterDisplay(current) : "the current semester"}</strong>.
              Existing schedules for this semester will be replaced.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleGenerate} disabled={generating || !current}>
              {generating ? (
                <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />Generating...</>
              ) : (
                <><Sparkles className="mr-2 h-3.5 w-3.5" />Generate All</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}