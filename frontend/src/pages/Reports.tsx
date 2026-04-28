import { useEffect, useState } from "react";
import { AlertTriangle, Download, FileText, TrendingUp, ScrollText, X } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PageContainer } from "@/components/PageContainer";
import { SectionTitle } from "@/components/SectionTitle";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { api, type Teacher, type Room, type ScheduledClass } from "@/lib/api";
import { useSemesterStore } from "@/store/semesterStore";
import { exportReports } from "@/lib/export";

const SLOTS_PER_WEEK = 6 * 13.5;

interface SolverRun {
  id: number;
  course_id: number;
  semester: string;
  academic_year: string;
  runtime_seconds: number;
  status: string;
  conflicts: number;
  generated_at: string;
  log: string | null;
}

function formatRuntime(s: number): string {
  if (s < 60) return `${Math.round(s)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString();
}

export default function Reports() {
  const { current: currentSemester } = useSemesterStore();

  const [teachers, setTeachers]           = useState<Teacher[]>([]);

  // Rooms State
  const [roomUtil, setRoomUtil] = useState<{
    name: string; type: string; capacity: number; used: number; pct: number;
  }[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  const [schedule, setSchedule]           = useState<ScheduledClass[]>([]);
  const [solverRuns, setSolverRuns]       = useState<SolverRun[]>([]);
  const [solverLogOpen, setSolverLogOpen] = useState(false);
  const [loadingTeachers, setLoadingTeachers]   = useState(true);
  
  const [loadingSchedule, setLoadingSchedule]   = useState(true);
  const [loadingRuns, setLoadingRuns]           = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<SolverRun | null>(null);

  // Fetch teachers — re-runs when semester changes
  useEffect(() => {
    if (!currentSemester) return;   // ← wait for semester
    let ignore = false;
    setLoadingTeachers(true);
    api.teachers
      .list({
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      })
      .then((data) => { if (!ignore) setTeachers(data); })
      .catch((err) => setError(err.message))
      .finally(() => { if (!ignore) setLoadingTeachers(false); });
    return () => { ignore = true; };
  }, [currentSemester]);   // ← semester in deps

  // Fetch rooms
  useEffect(() => {
    if (!currentSemester) return;
    let ignore = false;
    setLoadingRooms(true);
    api.reports
      .roomUtilization(currentSemester.semester, currentSemester.academic_year)
      .then((data) => { if (!ignore) setRoomUtil(data); })
      .catch((err) => setError(err.message))
      .finally(() => { if (!ignore) setLoadingRooms(false); });
    return () => { ignore = true; };
  }, [currentSemester]);

  // Fetch schedule — re-runs when semester changes
  useEffect(() => {
    if (!currentSemester) return;
    let ignore = false;
    setLoadingSchedule(true);
    api.schedule
      .list({
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      })
      .then((data) => { if (!ignore) setSchedule(data); })
      .catch((err) => setError(err.message))
      .finally(() => { if (!ignore) setLoadingSchedule(false); });
    return () => { ignore = true; };
  }, [currentSemester]);

  // Fetch solver runs when log dialog opens
  useEffect(() => {
    if (!solverLogOpen || !currentSemester) return;
    let ignore = false;
    setLoadingRuns(true);
    api.schedule
      .getRuns(currentSemester.semester, currentSemester.academic_year)
      .then((data) => { if (!ignore) setSolverRuns(data); })
      .catch(() => {})
      .finally(() => { if (!ignore) setLoadingRuns(false); });
    return () => { ignore = true; };
  }, [solverLogOpen, currentSemester]);

  // ── Per-teacher subjects actually taught this semester ────────────────────
  const teacherSubjectsMap = schedule.reduce<Record<string, Set<string>>>((acc, cls) => {
    if (!acc[cls.teacher]) acc[cls.teacher] = new Set();
    acc[cls.teacher].add(cls.subjectCode);
    return acc;
  }, {});

  // ── Export ────────────────────────────────────────────────────────────────
  const handleExport = (format: "csv" | "pdf") => {
    if (!currentSemester) return;
    exportReports({ format, semester: currentSemester.semester, academic_year: currentSemester.academic_year });
  };


  if (error) {
    return (
      <>
        <AppHeader title="Reports" subtitle="Faculty load, room utilization, and exports" />
        <PageContainer>
          <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-destructive">
            Error loading reports: {error}
          </div>
        </PageContainer>
      </>
    );
  }

  return (
    <>
      <AppHeader title="Reports" subtitle="Faculty load, room utilization, and exports" />
      <PageContainer>
        <SectionTitle
          eyebrow="Insights"
          title="Reports & Exports"
          description="Verify the solver output before publishing to the registrar."
          action={
            <div className="flex gap-2">
              <Button
                variant="outline" size="sm"
                className="border-border/70 text-xs"
                onClick={() => handleExport("pdf")}
                disabled={!currentSemester}
              >
                <FileText className="mr-1.5 h-3.5 w-3.5" /> PDF
              </Button>
              <Button
                size="sm"
                className="bg-accent text-accent-foreground hover:bg-accent/90 text-xs"
                onClick={() => handleExport("csv")}
                disabled={!currentSemester}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
              </Button>
            </div>
          }
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Faculty Load Report */}
          <div className="lg:col-span-2 overflow-hidden rounded-lg border border-border bg-card shadow-soft">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h3 className="font-serif text-lg text-foreground">Faculty Load Report</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Subjects actually taught · units vs contractual maximum
                </p>
              </div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                {currentSemester
                  ? `Sem ${currentSemester.semester} · ${currentSemester.academic_year}`
                  : "Current Semester"}
              </div>
            </div>

            {loadingTeachers || loadingSchedule ? (
              <div className="px-6 py-8 text-center text-muted-foreground">Loading faculty data...</div>
            ) : teachers.length === 0 ? (
              <div className="px-6 py-8 text-center text-muted-foreground">No faculty data available.</div>
            ) : (
              <div className="divide-y divide-border">
                {teachers.map((teacher) => {
                  const pct  = Math.min(Math.round((teacher.assignedUnits / teacher.maxUnits) * 100), 130);
                  const over = teacher.assignedUnits > teacher.maxUnits;
                  const taughtSubjects = Array.from(teacherSubjectsMap[teacher.name] ?? new Set());

                  return (
                    <div
                      key={teacher.id}
                      className={cn(
                        "px-6 py-4 transition-colors hover:bg-muted/20",
                        !teacher.isActive && "opacity-40"   // ← dim inactive
                      )}
                    >
                      <div className="mb-2 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary/15 font-serif font-semibold text-secondary">
                            {teacher.name.split(" ").map(p => p[0]).slice(0, 2).join("")}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <div className="text-sm font-medium text-foreground">{teacher.name}</div>
                              {!teacher.isActive && (
                                <Badge variant="outline" className="text-[9px] border-muted text-muted-foreground">
                                  inactive
                                </Badge>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {taughtSubjects.length > 0
                                ? taughtSubjects.join(" · ")
                                : <span className="italic opacity-50">no classes this semester</span>
                              }
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className={cn("font-mono text-sm tabular-nums", over && "font-semibold text-destructive")}>
                            {teacher.assignedUnits} / {teacher.maxUnits}{" "}
                            <span className="text-[10px] uppercase text-muted-foreground">units</span>
                          </div>
                          {over && (
                            <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-destructive">
                              <AlertTriangle className="h-3 w-3" /> over capacity
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="relative h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            over ? "bg-destructive" : pct > 85 ? "bg-accent" : "bg-success"
                          )}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right column */}
          <div className="space-y-5">
            {/* Room Utilization */}
            <div className="rounded-lg border border-border bg-card p-5 shadow-soft">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-serif text-base text-foreground">Room Utilization</h3>
                <TrendingUp className="h-4 w-4 text-success" />
              </div>
              {loadingRooms ? (
                <div className="text-center text-sm text-muted-foreground">Loading...</div>
              ) : roomUtil.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground">No room data.</div>
              ) : (
                <div className="space-y-3">
                  {roomUtil.map((room) => (
                    <div key={room.name}>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-medium text-foreground">{room.name}</span>
                          <span className={cn(
                            "ml-2 text-[10px] uppercase tracking-wide",
                            room.type === "lab"     ? "text-accent"
                            : room.type === "virtual" ? "text-muted-foreground"
                            : "text-secondary",
                          )}>
                            {room.type}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {room.used}h · {room.pct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            room.pct > 85 ? "bg-accent"
                            : room.pct > 50 ? "bg-success"
                            : "bg-secondary/40",
                          )}
                          style={{ width: `${Math.min(room.pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Solver Verdict */}
            <div className="rounded-lg border border-primary/40 bg-primary p-5 text-primary-foreground shadow-soft">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.22em] text-accent">
                Solver verdict
              </div>
              <h3 className="mb-3 font-serif text-xl">
                {schedule.length > 0
                  ? `${new Set(schedule.map(s => s.sectionLabel)).size} sections scheduled`
                  : "No schedule yet"}
              </h3>
              <p className="text-xs leading-relaxed text-primary-foreground/70">
                {schedule.length > 0
                  ? `${schedule.length} class instances placed across ${
                      new Set(schedule.map(s => s.room).filter(r => r !== "Asynchronous")).size
                    } physical rooms.`
                  : "Run schedule generation to see solver performance and feasibility."}
              </p>
              <Button
                size="sm"
                className="mt-4 bg-accent text-accent-foreground hover:bg-accent/90 text-xs"
                onClick={() => setSolverLogOpen(true)}
              >
                <ScrollText className="mr-1.5 h-3.5 w-3.5" />
                View solver log
              </Button>
            </div>
          </div>
        </div>

        {/* Solver Log Dialog */}
        <Dialog open={solverLogOpen} onOpenChange={(open) => {
          setSolverLogOpen(open);
          if (!open) setSelectedRun(null);
        }}>
          <DialogContent className="sm:max-w-[700px] max-h-[80vh] flex flex-col overflow-hidden">
            <DialogHeader>
              <DialogTitle className="font-serif">Solver Run Log</DialogTitle>
            </DialogHeader>

            {selectedRun ? (
              // ── Full log view ────────────────────────────────────────────────
              <div className="flex flex-col gap-3 overflow-hidden">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-fit text-xs"
                  onClick={() => setSelectedRun(null)}
                >
                  ← Back to runs
                </Button>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-medium uppercase",
                    selectedRun.status === "ok"
                      ? "bg-success/15 text-success"
                      : "bg-destructive/15 text-destructive"
                  )}>
                    {selectedRun.status}
                  </span>
                  <span>Course #{selectedRun.course_id}</span>
                  <span>·</span>
                  <span>{formatRuntime(selectedRun.runtime_seconds)}</span>
                  <span>·</span>
                  <span>{formatDate(selectedRun.generated_at)}</span>
                </div>
                <pre className="flex-1 overflow-y-auto rounded-lg bg-muted/60 p-4 font-mono text-[11px] leading-relaxed text-foreground/80 whitespace-pre-wrap">
                  {selectedRun.log ?? "No log output captured for this run."}
                </pre>
              </div>
            ) : (
              // ── Run list view ────────────────────────────────────────────────
              <div className="overflow-y-auto">
                {loadingRuns ? (
                  <div className="py-8 text-center text-muted-foreground">Loading runs...</div>
                ) : solverRuns.length === 0 ? (
                  <div className="py-8 text-center text-muted-foreground">
                    No solver runs found for this semester.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {solverRuns.map((run) => (
                      <button
                        key={run.id}
                        className="w-full py-3 px-1 text-left transition-colors hover:bg-muted/30"
                        onClick={() => setSelectedRun(run)}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className={cn(
                                "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium uppercase",
                                run.status === "ok"
                                  ? "bg-success/15 text-success"
                                  : "bg-destructive/15 text-destructive"
                              )}>
                                {run.status}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground">
                                Course #{run.course_id}
                              </span>
                              {run.log && (
                                <span className="text-[10px] text-muted-foreground/60">
                                  · has log
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-[11px] text-muted-foreground">
                              {formatDate(run.generated_at)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono text-sm tabular-nums text-foreground">
                              {formatRuntime(run.runtime_seconds)}
                            </div>
                            {run.conflicts > 0 && (
                              <div className="text-[10px] text-destructive">
                                {run.conflicts} conflicts
                              </div>
                            )}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </PageContainer>
    </>
  );
}