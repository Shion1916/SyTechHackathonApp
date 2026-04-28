import { useEffect, useState } from "react";
import {
  AlertOctagon,
  Building2,
  CalendarCheck,
  Download,
  FileText,
  GitMerge,
  Send,
  Lock
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PageContainer } from "@/components/PageContainer";
import { ScheduleGrid } from "@/components/ScheduleGrid";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, type Course, type ScheduledClass } from "@/lib/api";
import { useSemesterStore } from "@/store/semesterStore";   // ← add
import { exportSchedule } from "@/lib/export";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

export default function Schedule() {
  const { toast } = useToast();
  const { current: currentSemester } = useSemesterStore(); // ← add

  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<number | null>(null);
  const [section, setSection] = useState<string>("all");
  const [allSections, setAllSections] = useState<string[]>([]);  // ← add
  const [schedule, setSchedule] = useState<ScheduledClass[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unpublishDialogOpen, setUnpublishDialogOpen] = useState(false);

  const [summary, setSummary] = useState<{
    sections:    { scheduled: number; planned: number };
    conflicts:   { count: number; status: string };
    utilization: { pct: number };
    published:   { count: number; is_published: boolean };
    last_run:    { runtime_seconds: number | null; generated_at: string | null };
  } | null>(null);

  function formatRuntime(s: number | null): string {
    if (s === null) return "N/A";
    if (s < 60)    return `${Math.round(s)}s`;
    return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
  }

  // ── Fetch courses — re-runs when semester changes ─────────────────────────
  useEffect(() => {
    if (!currentSemester) return;
    let ignore = false;
    setLoadingCourses(true);
    setSelectedCourseId(null);   // reset course when semester changes
    setSchedule([]);
    setSummary(null);

    api.courses
      .list({
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      })
      .then((data) => {
        if (!ignore) {
          setCourses(data);
          if (data.length > 0) setSelectedCourseId(data[0].id);
          setLoadingCourses(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || "Failed to load courses");
          setLoadingCourses(false);
        }
      });
    return () => { ignore = true; };
  }, [currentSemester]);   // ← semester in deps

  // ── Fetch schedule — always fetch all, filter client-side ─────────────────
  useEffect(() => {
    if (!selectedCourseId || !currentSemester) return;
    let ignore = false;
    setLoadingSchedule(true);
    setError(null);

    api.schedule
      .list({
        courseId:      selectedCourseId,
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
        // NO sectionLabel here — always fetch all, filter client-side
      })
      .then((data) => {
        if (!ignore) {
          // Populate section dropdown from full unfiltered data
          const sections = Array.from(new Set(data.map(s => s.sectionLabel))).sort();
          setAllSections(sections);

          // Filter client-side
          const filtered = section === "all"
            ? data
            : data.filter(s => s.sectionLabel === section);
          setSchedule(filtered);
          setLoadingSchedule(false);
        }
      })
      .catch((err) => {
        if (!ignore) { setError(err.message); setLoadingSchedule(false); }
      });

    return () => { ignore = true; };
  }, [selectedCourseId, section, currentSemester]);

  // ── Fetch summary — re-runs when course OR semester changes ───────────────
  useEffect(() => {
    if (!selectedCourseId || !currentSemester) return;
    let ignore = false;
    setSummary(null);

    api.schedule
      .summary(
        selectedCourseId,
        currentSemester.semester,       // ← add
        currentSemester.academic_year,  // ← add
      )
      .then((data) => { if (!ignore) setSummary(data); })
      .catch(() => {});
    return () => { ignore = true; };
  }, [selectedCourseId, currentSemester]);   // ← currentSemester in deps

  // ── Stats ─────────────────────────────────────────────────────────────────
  const totalSections     = summary?.sections.planned    ?? courses.find(c => c.id === selectedCourseId)?.sections ?? 0;
  const scheduledSections = summary?.sections.scheduled  ?? new Set(schedule.map(s => s.sectionLabel)).size;
  const hardConflicts     = summary?.conflicts.count     ?? 0;
  const conflictStatus    = summary?.conflicts.status    ?? "ok";
  const utilizationPct    = summary?.utilization.pct     ?? 0;
  const runtime           = formatRuntime(summary?.last_run?.runtime_seconds ?? null);
  const isPublished       = summary?.published?.is_published ?? false;
  const TARGET_SECONDS    = 300;

  // Replace handleExport:
  const handleExport = (format: "csv" | "pdf") => {
    if (!selectedCourseId || !currentSemester) return;
    exportSchedule({
      format,
      semester:      currentSemester.semester,
      academic_year: currentSemester.academic_year,
      courseId:      selectedCourseId,
    });
  };

  const handlePublish = async () => {
    if (!selectedCourseId || !currentSemester?.semester || !currentSemester?.academic_year) return;
    setPublishing(true);
    try {
      await api.schedule.publish({
        courseId:      selectedCourseId,
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      });

      // Refresh summary so isPublished updates immediately
      const updated = await api.schedule.summary(
        selectedCourseId,
        currentSemester.semester,
        currentSemester.academic_year,
      );
      setSummary(updated);

      toast({
        title:       "Schedule published",
        description: "This schedule is now locked and cannot be regenerated.",
      });
    } catch (err: any) {
      setError(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    if (!selectedCourseId || !currentSemester?.semester || !currentSemester?.academic_year) return;
    setUnpublishing(true);
    try {
      await api.schedule.unpublish({
        courseId:      selectedCourseId,
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      });
      const updated = await api.schedule.summary(
        selectedCourseId,
        currentSemester.semester,
        currentSemester.academic_year,
      );
      setSummary(updated);
      toast({ title: "Schedule unpublished", description: "This schedule is now unlocked and can be regenerated." });
    } catch (err: any) {
      setError(err?.body?.detail ?? err?.message ?? "Unpublish failed");
    } finally {
      setUnpublishing(false);
      setUnpublishDialogOpen(false);
    }
  };

  if (loadingCourses) {
    return (
      <>
        <AppHeader title="Schedule" subtitle="Master timetable · Loading courses..." showGenerate />
        <PageContainer>
          <div className="flex items-center justify-center py-12">
            <div className="text-muted-foreground">Loading courses...</div>
          </div>
        </PageContainer>
      </>
    );
  }

  const selectedCourse = courses.find((c) => c.id === selectedCourseId);
  const pageSubtitle = selectedCourse
    ? `Master timetable · ${selectedCourse.code} · Year ${selectedCourse.yearLevel}`
    : "Master timetable";

  return (
    <>
      <AppHeader title="Schedule" subtitle={pageSubtitle} showGenerate />
      <PageContainer>
        {error && (
          <div className="mb-4 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-destructive">
            Error: {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Sections Scheduled"
            value={`${scheduledSections} / ${totalSections}`}
            delta={scheduledSections === totalSections ? "fully planned" : `${totalSections - scheduledSections} short`}
            trend={scheduledSections === totalSections ? "up" : "down"}
            icon={CalendarCheck}
          />
          <StatCard
            label="Hard Conflicts"
            value={hardConflicts}
            delta={
              conflictStatus === "infeasible" ? "infeasible — relax constraints" :
              hardConflicts === 0 ? "solver verified" :
              `${hardConflicts} to resolve`
            }
            trend={hardConflicts === 0 ? "up" : "down"}
            icon={AlertOctagon}
            tone={hardConflicts === 0 ? "success" : "danger"}
          />
          <StatCard
            label="Room Utilization"
            value={`${utilizationPct}%`}
            delta="of total capacity"
            trend="up"
            icon={Building2}
          />
          <StatCard
            label="Solver Runtime"
            value={runtime}
            delta={
              summary?.last_run?.runtime_seconds == null ? "no run yet" :
              summary.last_run.runtime_seconds <= TARGET_SECONDS
                ? `under ${TARGET_SECONDS}s target`
                : `+${Math.round(summary.last_run.runtime_seconds - TARGET_SECONDS)}s over target`
            }
            trend={
              summary?.last_run?.runtime_seconds == null ? "up" :
              summary.last_run.runtime_seconds <= TARGET_SECONDS ? "up" : "down"
            }
            icon={GitMerge}
            tone="accent"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card/60 p-3 shadow-soft backdrop-blur">
          <div className="flex items-center gap-2">
            <span className="hidden text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground sm:inline">
              Filter
            </span>
            <Select
              value={selectedCourseId?.toString() ?? ""}
              onValueChange={(val) => { setSelectedCourseId(parseInt(val)); setSection("all"); }}
            >
              <SelectTrigger className="h-9 w-[220px] border-border/70 bg-background/60">
                <SelectValue placeholder="Course" />
              </SelectTrigger>
              <SelectContent>
                {courses.map((course) => (
                  <SelectItem key={course.id} value={course.id.toString()}>
                    {course.code} — Year {course.yearLevel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={section} onValueChange={setSection}>
              <SelectTrigger className="h-9 w-[180px] border-border/70 bg-background/60">
                <SelectValue placeholder="Section" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sections</SelectItem>
                {allSections.map((sec) => (    // ← allSections not schedule
                  <SelectItem key={sec} value={sec}>{sec}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5 border-border/70 text-xs"
              onClick={() => handleExport("csv")} disabled={!selectedCourseId}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5 border-border/70 text-xs"
              onClick={() => handleExport("pdf")} disabled={!selectedCourseId}>
              <FileText className="h-3.5 w-3.5" /> PDF
            </Button>
            <div className="mx-1 h-5 w-px bg-border" />
            {isPublished ? (
              <Button
                size="sm"
                className="gap-1.5 text-xs bg-destructive/10 text-destructive border border-destructive/30 hover:bg-destructive/20"
                onClick={handleUnpublish}
                disabled={unpublishing || !selectedCourseId}
                variant="outline"
              >
                <Lock className="h-3.5 w-3.5" />
                {unpublishing ? "Unlocking..." : "Unpublish"}
              </Button>
            ) : (
              <Button
                size="sm"
                className="gap-1.5 text-xs bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={handlePublish}
                disabled={publishing || !selectedCourseId || schedule.length === 0}
              >
                <Send className="h-3.5 w-3.5" />
                {publishing ? "Publishing..." : "Publish"}
              </Button>
            )}
          </div>
        </div>

        {loadingSchedule ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-muted-foreground">Loading schedule...</div>
          </div>
        ) : (
          <ScheduleGrid
            filterSection={section === "all" ? undefined : section}
            scheduleData={schedule}
          />
        )}

        <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
          <div className="mb-4 flex items-center gap-3">
            <div className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
              Subject Legend
            </div>
            <div className="h-px flex-1 bg-border" />
            <div className="text-[10px] font-mono text-muted-foreground">
              {`{ ${new Set(schedule.map((s) => s.subjectCode)).size} subjects }`}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
            {Array.from(new Set(schedule.map((s) => s.subjectCode))).map((code, idx) => (
              <div key={code} className="flex items-center gap-2 group">
                <span className={`h-3 w-3 rounded-sm ring-1 ring-border transition-transform group-hover:scale-125 bg-class-${(idx % 7) + 1}`} />
                <span className="font-mono text-[11px] text-foreground/80">{code}</span>
              </div>
            ))}
            {schedule.length === 0 && (
              <div className="col-span-full text-muted-foreground text-xs">
                No schedule data to display legend.
              </div>
            )}
          </div>
        </div>
      </PageContainer>
    </>
  );
}