import { useEffect, useState } from "react";
import {
  BookOpen, ChevronRight, Layers, Pencil, Plus,
  Sparkles, Trash2, Users, X,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PageContainer } from "@/components/PageContainer";
import { SectionTitle } from "@/components/SectionTitle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, Course, Subject, type Modality, type SubjectType, type SectionRow } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useSemesterStore } from "@/store/semesterStore";
import { useToast } from "@/hooks/use-toast";

// ─── Form types ───────────────────────────────────────────────────────────────

interface CourseForm {
  code:       string;
  name:       string;
  yearLevel:  number;
}

interface SubjectForm {
  code:               string;
  name:               string;
  units:              number;
  hours:              number;
  yearLevel:          number;
  type:               SubjectType;
  modality:           Modality;
  enrollment:         number;
  requiredEquipment:  number[];
  subjectGroup:       string;
}

interface SectionForm {
  sectionNumber: string;
  sectionIndex:  number;
  yearLevel:     number;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function Courses() {
  const { current: currentSemester } = useSemesterStore();
  const { toast } = useToast();

  // ── Data ────────────────────────────────────────────────────────────────────
  const [courses,      setCourses]      = useState<Course[]>([]);
  const [subjects,     setSubjects]     = useState<Subject[]>([]);
  const [allSubjects,  setAllSubjects]  = useState<Subject[]>([]);
  const [equipment,    setEquipment]    = useState<{ id: number; name: string }[]>([]);
  const [sectionRows,  setSectionRows]  = useState<SectionRow[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<number | null>(null);

  // ── Loading ─────────────────────────────────────────────────────────────────
  const [loadingCourses,  setLoadingCourses]  = useState(true);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [loadingSections, setLoadingSections] = useState(false);
  const [generating,      setGenerating]      = useState(false);

  // ── Panel tab ───────────────────────────────────────────────────────────────
  const [detailTab, setDetailTab] = useState<"subjects" | "sections">("subjects");

  // ── Course dialog ───────────────────────────────────────────────────────────
  const [courseDialogOpen, setCourseDialogOpen] = useState(false);
  const [editingCourse,    setEditingCourse]    = useState<Course | null>(null);
  const [courseForm, setCourseForm] = useState<CourseForm>({ code: "", name: "", yearLevel: 1 });
  const [deleteCourseTarget, setDeleteCourseTarget] = useState<Course | null>(null);
  const [deleteCourseDialogOpen, setDeleteCourseDialogOpen] = useState(false);

  // ── Subject dialog ──────────────────────────────────────────────────────────
  const [subjectDialogOpen,    setSubjectDialogOpen]    = useState(false);
  const [subjectTab,           setSubjectTab]           = useState<"new" | "existing">("new");
  const [editingSubject,       setEditingSubject]       = useState<Subject | null>(null);
  const [existingSearch,       setExistingSearch]       = useState("");
  const [selectedExistingIds,  setSelectedExistingIds]  = useState<number[]>([]);
  const [subjectForm, setSubjectForm] = useState<SubjectForm>({
    code: "", name: "", units: 3, hours: 3, yearLevel: 1,
    type: "lecture", modality: "F2F", enrollment: 40,
    requiredEquipment: [],
    subjectGroup: "",
  });
  const [unlinkTarget, setUnlinkTarget] = useState<Subject | null>(null);
  const [unlinkDialogOpen, setUnlinkDialogOpen] = useState(false);

  // ── Section dialog ──────────────────────────────────────────────────────────
  const [sectionDialogOpen, setSectionDialogOpen] = useState(false);
  const [editingSection,    setEditingSection]    = useState<SectionRow | null>(null);
  const [sectionForm, setSectionForm] = useState<SectionForm>({
    sectionNumber: "", sectionIndex: 1, yearLevel: 1,
  });

  // ── Bulk dialog ─────────────────────────────────────────────────────────────
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [bulkCount,      setBulkCount]      = useState(1);

  // ─── Derived ─────────────────────────────────────────────────────────────────
  const selectedCourse = courses.find((c) => c.id === selectedCourseId);
  const lectures = subjects.filter((s) => s.type === "lecture").length;
  const labs     = subjects.filter((s) => s.type === "lab").length;
  const totalUnits = subjects.reduce((sum, s) => sum + s.units, 0);

  const bulkPreview = selectedCourse
    ? Array.from({ length: Math.min(bulkCount, 3) }, (_, i) => {
        const idx = sectionRows.length + i + 1;
        return `${selectedCourse.code}-${selectedCourse.yearLevel}${String(idx).padStart(2, "0")}`;
      })
    : [];

  
  const existingSubjectsFiltered = allSubjects.filter((s) => {
    if (subjects.some((cs) => cs.id === s.id)) return false;
    if (s.courseId !== null && s.courseId !== selectedCourseId) return false;
    if (Number(s.yearLevel) !== Number(selectedCourse?.yearLevel)) return false;  // ← force Number()
    if (!existingSearch.trim()) return true;
    const q = existingSearch.toLowerCase();
    return s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
  });

  // ─── Fetchers ─────────────────────────────────────────────────────────────────

  const fetchCourses = () => {
    setLoadingCourses(true);
    api.courses.list()
      .then((data) => {
        setCourses(data);
        if (data.length > 0 && !selectedCourseId) setSelectedCourseId(data[0].id);
      })
      .catch((err) => toast({ title: "Error loading courses", description: err.message, variant: "destructive" }))
      .finally(() => setLoadingCourses(false));
  };

  const fetchSubjects = () => {
    if (!selectedCourseId) return;
    setLoadingSubjects(true);
    api.courseSubjects
      .listByCourse(selectedCourseId)
      .then(setSubjects)
      .catch((err) => toast({ title: "Error loading subjects", description: err.message, variant: "destructive" }))
      .finally(() => setLoadingSubjects(false));
  };

  const fetchSections = () => {
    if (!selectedCourseId || !currentSemester) return;
    setLoadingSections(true);
    api.sections
      .list({
        course_id:     selectedCourseId,
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      })
      .then(setSectionRows)
      .catch((err) => toast({ title: "Error loading sections", description: err.message, variant: "destructive" }))
      .finally(() => setLoadingSections(false));
  };

  useEffect(() => { fetchCourses(); }, [currentSemester]);
  useEffect(() => { fetchSubjects(); }, [selectedCourseId]);
  useEffect(() => { fetchSections(); }, [selectedCourseId, currentSemester]);
  useEffect(() => {
    api.subjects.list().then(setAllSubjects).catch(() => {});
    api.equipment.list().then(setEquipment).catch(() => {});
  }, []);

  // ─── Course CRUD ──────────────────────────────────────────────────────────────

  const openNewCourse = () => {
    setEditingCourse(null);
    setCourseForm({ code: "", name: "", yearLevel: 1 });
    setCourseDialogOpen(true);
  };

  const openEditCourse = (course: Course, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingCourse(course);
    setCourseForm({ code: course.code, name: course.name, yearLevel: course.yearLevel });
    setCourseDialogOpen(true);
  };

  const handleSaveCourse = async () => {
    if (!courseForm.code.trim() || !courseForm.name.trim()) {
      toast({ title: "Validation", description: "Code and name are required.", variant: "destructive" });
      return;
    }
    try {
      if (editingCourse) {
        await api.courses.update(editingCourse.id, courseForm as any);
        toast({ title: "Course updated", description: courseForm.code });
      } else {
        const created = await api.courses.create(courseForm as any) as any;
        toast({ title: "Course created", description: courseForm.code });
        setSelectedCourseId(created.id);
      }
      setCourseDialogOpen(false);
      fetchCourses();
    } catch (err: any) {
      toast({ title: "Error", description: err?.body?.detail ?? String(err), variant: "destructive" });
    }
  };

  const handleDeleteCourse = async () => {
    if (!deleteCourseTarget) return;
    try {
      await api.courses.remove(deleteCourseTarget.id);
      toast({ title: "Deleted", description: `${deleteCourseTarget.code} removed.` });
      if (selectedCourseId === deleteCourseTarget.id) setSelectedCourseId(null);
      fetchCourses();
    } catch (err: any) {
      toast({ title: "Error", description: err?.body?.detail ?? String(err), variant: "destructive" });
    } finally {
      setDeleteCourseDialogOpen(false);
      setDeleteCourseTarget(null);
    }
  };

  // ─── Subject CRUD ─────────────────────────────────────────────────────────────

  const openNewSubject = () => {
    setEditingSubject(null);
    setSubjectTab("new");
    setSelectedExistingIds([]);
    setExistingSearch("");
    setSubjectForm({
      code: "", 
      name: "", 
      units: 3, 
      hours: 3,
      yearLevel:  selectedCourse?.yearLevel ?? 1,
      type: "lecture", 
      modality: "F2F", 
      enrollment: 40,
      requiredEquipment: [],
      subjectGroup: "",
    });
    setSubjectDialogOpen(true);
  };

  const openEditSubject = (subject: Subject) => {
    setEditingSubject(subject);
    setSubjectTab("new");
    setSubjectForm({
      code:              subject.code,
      name:              subject.name,
      units:             subject.units,
      hours:             subject.hours,
      yearLevel:         subject.yearLevel,
      type:              subject.type,
      modality:          subject.modality,
      enrollment:        subject.enrollment,
      requiredEquipment: subject.requiredEquipment ?? [],
      subjectGroup:      subject.subjectGroup,
    });
    setSubjectDialogOpen(true);
  };

  const handleSaveSubject = async () => {
    // Link existing subjects to this course
    if (subjectTab === "existing" && !editingSubject) {
      // ── CourseSubject operation: just link, don't touch subject data ──
      if (selectedExistingIds.length === 0) {
        toast({ title: "Nothing selected", description: "Pick at least one subject.", variant: "destructive" });
        return;
      }
      try {
        await Promise.all(
          selectedExistingIds.map((id) => api.courseSubjects.link(selectedCourseId!, id))
        );
        toast({ title: "Subjects linked", description: `${selectedExistingIds.length} subject(s) added.` });
        setSubjectDialogOpen(false);
        fetchSubjects();
      } catch (err: any) {
        toast({ title: "Error", description: String(err), variant: "destructive" });
      }
      return;
    }

    if (!subjectForm.code.trim() || !subjectForm.name.trim()) {
      toast({ title: "Validation", description: "Code and name are required.", variant: "destructive" });
      return;
    }
    try {
      // ── CourseSubject operation: just link, don't touch subject data ──
      if (editingSubject) {
        await api.subjects.update(editingSubject.id, subjectForm);
        toast({ title: "Subject updated", description: subjectForm.code });
      } else {
        const created = await api.subjects.create(subjectForm) as any;
        // Auto-link to current course after creation
        await api.courseSubjects.link(selectedCourseId!, created.id);
        toast({ title: "Subject created", description: subjectForm.code });
      }
      setSubjectDialogOpen(false);
      fetchSubjects();
    } catch (err: any) {
      toast({ title: "Error", description: err?.body?.detail ?? String(err), variant: "destructive" });
    }
  };

  const handleUnlinkSubject = async () => {
    if (!unlinkTarget) return;
    try {
      await api.courseSubjects.unlink(selectedCourseId!, unlinkTarget.id);
      toast({ title: "Removed", description: `${unlinkTarget.code} unlinked.` });
      fetchSubjects();
    } catch (err: any) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    } finally {
      setUnlinkDialogOpen(false);
      setUnlinkTarget(null);
    }
  };

  // ─── Section CRUD ─────────────────────────────────────────────────────────────

  const openNewSection = () => {
    setEditingSection(null);
    const nextIndex = sectionRows.length + 1;
    const yl = selectedCourse?.yearLevel ?? 1;
    setSectionForm({
      sectionNumber: `${selectedCourse?.code ?? ""}-${yl}${String(nextIndex).padStart(2, "0")}`,
      sectionIndex:  nextIndex,
      yearLevel:     yl,
    });
    setSectionDialogOpen(true);
  };

  const openEditSection = (s: SectionRow) => {
    setEditingSection(s);
    setSectionForm({
      sectionNumber: s.sectionNumber,
      sectionIndex:  s.sectionIndex,
      yearLevel:     s.yearLevel,
    });
    setSectionDialogOpen(true);
  };

  const handleSaveSection = async () => {
    if (!sectionForm.sectionNumber.trim()) {
      toast({ title: "Validation", description: "Section number is required.", variant: "destructive" });
      return;
    }
    try {
      if (editingSection) {
        await api.sections.update(editingSection.id, {
          section_number: sectionForm.sectionNumber,
          section_index:  sectionForm.sectionIndex,
          year_level:     sectionForm.yearLevel,
        });
        toast({ title: "Section updated", description: sectionForm.sectionNumber });
      } else {
        await api.sections.create({
          course_id:      selectedCourseId!,
          section_number: sectionForm.sectionNumber,
          section_index:  sectionForm.sectionIndex,
          year_level:     sectionForm.yearLevel,
          semester:       currentSemester?.semester,
          academic_year:  currentSemester?.academic_year,
        });
        toast({ title: "Section created", description: sectionForm.sectionNumber });
      }
      setSectionDialogOpen(false);
      fetchSections();
      fetchCourses();
    } catch (err: any) {
      toast({ title: "Error", description: err?.body?.detail ?? err.message ?? String(err), variant: "destructive" });
    }
  };

  const handleDeleteSection = async (s: SectionRow) => {
    if (!confirm(`Delete section "${s.sectionNumber}"?`)) return;
    try {
      await api.sections.remove(s.id);
      toast({ title: "Deleted", description: `${s.sectionNumber} removed.` });
      fetchSections();
      fetchCourses();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const handleBulkGenerate = async () => {
    if (bulkCount < 1 || !selectedCourseId || !currentSemester) return;
    try {
      const result = await api.sections.bulk({
        course_id:     selectedCourseId,
        count:         bulkCount,
        year_level:    selectedCourse?.yearLevel ?? 1,
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      });
      toast({ title: "Sections generated", description: `${result.created} section(s) created.` });
      setBulkDialogOpen(false);
      fetchSections();
      fetchCourses();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  // ─── Generate schedule ────────────────────────────────────────────────────────

  const handleGenerateSchedule = async () => {
    if (!selectedCourseId || !currentSemester) return;
    setGenerating(true);
    const t0 = performance.now();
    try {
      const result = await api.schedule.generate({
        courseId:      selectedCourseId,
        semester:      currentSemester.semester,
        academic_year: currentSemester.academic_year,
      });
      const runtime_seconds = (performance.now() - t0) / 1000;
      await api.schedule.saveRun({
        course_id:       selectedCourseId,
        semester:        currentSemester.semester,
        academic_year:   currentSemester.academic_year,
        runtime_seconds: result.runtime_seconds ?? runtime_seconds,
        status:          result.status,
        conflicts:       result.conflicts ?? 0,
        log:             result.solver_log ?? undefined,
      });
      if (result.status === "ok") {
        toast({
          title:       "Schedule generated",
          description: `${result.classes.length} classes scheduled in ${Math.round(result.runtime_seconds ?? runtime_seconds)}s.`,
        });
      } else {
        toast({
          title:       "Infeasible",
          description: result.violations?.[0] ?? "Check master data and try again.",
          variant:     "destructive",
        });
      }
    } catch (err: any) {
      if (err?.status === 423) {
        toast({ title: "Schedule is locked", description: "Unpublish first to regenerate.", variant: "destructive" });
      } else {
        toast({ title: "Error", description: err?.body?.detail ?? String(err), variant: "destructive" });
      }
    } finally {
      setGenerating(false);
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────────

  if (loadingCourses) {
    return (
      <>
        <AppHeader title="Courses" subtitle="Programs, sections, and instance generation" />
        <PageContainer>
          <div className="flex items-center justify-center py-12 text-muted-foreground">Loading courses...</div>
        </PageContainer>
      </>
    );
  }

  return (
    <>
      <AppHeader title="Courses" subtitle="Programs, sections, and instance generation" />
      <PageContainer>
        <SectionTitle
          eyebrow="Programs"
          title="Course Catalogue"
          description="Manage programs, subjects, and sections per semester."
          action={
            <Button size="sm" className="bg-accent text-accent-foreground hover:bg-accent/90" onClick={openNewCourse}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> New course
            </Button>
          }
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_1fr]">

          {/* ── Sidebar ──────────────────────────────────────────────────────── */}
          <div className="space-y-2">
            {courses.length === 0 && (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No courses yet. Click "New course" to get started.
              </div>
            )}
            {courses.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedCourseId(item.id)}
                className={cn(
                  "group w-full rounded-lg border bg-card p-4 text-left transition-all cursor-pointer",
                  selectedCourseId === item.id
                    ? "border-accent ring-1 ring-accent/30 shadow-card"
                    : "border-border shadow-soft hover:border-secondary/40",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-accent">{item.code}</span>
                      <Badge variant="outline" className="h-4 border-border/60 px-1.5 text-[10px] text-muted-foreground">
                        Year {item.yearLevel}
                      </Badge>
                    </div>
                    <div className="mt-1 font-serif text-base leading-tight text-foreground">{item.name}</div>
                    <div className="mt-2 font-mono text-xs text-muted-foreground">
                      {item.sections > 0
                        ? `${item.sections} sections`
                        : <span className="italic opacity-50">no sections yet</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <Button variant="ghost" size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      onClick={(e) => openEditCourse(item, e)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={(e) => { e.stopPropagation(); setDeleteCourseTarget(item); setDeleteCourseDialogOpen(true); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                </div>
              </div>
            ))}
          </div>

          {/* ── Detail panel ─────────────────────────────────────────────────── */}
          <div className="overflow-hidden rounded-lg border border-border bg-card shadow-soft">
            {selectedCourse ? (
              <>
                {/* Header */}
                <div className="border-b border-border bg-muted/30 px-6 py-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="font-mono text-xs uppercase tracking-wider text-accent">
                        {selectedCourse.code} · Year {selectedCourse.yearLevel}
                      </div>
                      <h3 className="mt-1 font-serif text-2xl text-foreground">{selectedCourse.name}</h3>
                    </div>
                    {subjects.length > 0 && sectionRows.length > 0 && (
                      <Button
                        size="sm"
                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={handleGenerateSchedule}
                        disabled={generating}
                      >
                        <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                        {generating ? "Generating..." : "Generate Schedule"}
                      </Button>
                    )}
                  </div>

                  {/* Stats row */}
                  <div className="mt-5 grid grid-cols-3 gap-6 border-t border-border/60 pt-5">
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Subjects</div>
                      <div className="mt-1 font-serif text-2xl tabular-nums text-foreground">{subjects.length}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {lectures} LEC · {labs} LAB
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Sections</div>
                      <div className="mt-1 font-serif text-2xl tabular-nums text-foreground">{sectionRows.length}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {currentSemester?.semester} · {currentSemester?.academic_year}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Units / sec</div>
                      <div className="mt-1 font-serif text-2xl tabular-nums text-foreground">{totalUnits}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {subjects.filter((s) => s.modality === "F2F").length} F2F ·{" "}
                        {subjects.filter((s) => s.modality === "Asynchronous").length} Async ·{" "}
                        {subjects.filter((s) => s.modality === "HyperFlex").length} HyperFlex
                      </div>
                    </div>
                  </div>
                </div>

                {/* Tabs */}
                <Tabs value={detailTab} onValueChange={(v) => setDetailTab(v as any)}>
                  <div className="border-b border-border px-6 pt-3">
                    <TabsList className="h-9 border border-border bg-muted/60 p-1">
                      <TabsTrigger value="subjects" className="px-4 text-xs">
                        <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                        Subjects {subjects.length > 0 && `(${subjects.length})`}
                      </TabsTrigger>
                      <TabsTrigger value="sections" className="px-4 text-xs">
                        <Layers className="mr-1.5 h-3.5 w-3.5" />
                        Sections {sectionRows.length > 0 && `(${sectionRows.length})`}
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  {/* ── Subjects tab ─────────────────────────────────────────── */}
                  <TabsContent value="subjects" className="m-0">
                    {loadingSubjects ? (
                      <div className="px-6 py-8 text-center text-muted-foreground">Loading subjects...</div>
                    ) : subjects.length === 0 ? (
                      <div className="px-6 py-8 text-center text-muted-foreground">No subjects yet.</div>
                    ) : (
                      <div className="divide-y divide-border">
                        {subjects.map((subject) => (
                          <div key={subject.id}
                            className="group flex items-center gap-4 px-6 py-3 transition-colors hover:bg-muted/30">
                            <div className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                              subject.type === "lab"
                                ? "bg-accent/15 text-accent"
                                : "bg-secondary/15 text-secondary",
                            )}>
                              {subject.type === "lab"
                                ? <Users className="h-4 w-4" />
                                : <BookOpen className="h-4 w-4" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-foreground">{subject.code}</span>
                                {subject.subjectGroup && (
                                  <Badge variant="outline" className="h-4 border-accent/40 px-1.5 text-[10px] text-accent">
                                    group · {subject.subjectGroup}
                                  </Badge>
                                )}
                                <Badge variant="outline" className={cn(
                                  "h-4 px-1.5 text-[10px]",
                                  subject.modality === "F2F"
                                    ? "border-success/40 text-success"
                                    : subject.modality === "HyperFlex"
                                    ? "border-accent/40 text-accent"
                                    : "border-muted-foreground/40 text-muted-foreground",
                                )}>
                                  {subject.modality}
                                </Badge>
                              </div>
                              <div className="mt-0.5 truncate text-sm text-foreground/80">{subject.name}</div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-xs tabular-nums text-foreground">{subject.units} units</div>
                              <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                                {subject.hours}h · {subject.type}
                              </div>
                            </div>
                            <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              <Button variant="ghost" size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                onClick={() => openEditSubject(subject)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                onClick={() => { setUnlinkTarget(subject); setUnlinkDialogOpen(true); }}>
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="border-t border-border px-6 py-3 flex justify-end">
                      <Button size="sm"
                        className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs"
                        onClick={openNewSubject}>
                        <Plus className="mr-1.5 h-3.5 w-3.5" /> Add subject
                      </Button>
                    </div>
                  </TabsContent>

                  {/* ── Sections tab ─────────────────────────────────────────── */}
                  <TabsContent value="sections" className="m-0">
                    {loadingSections ? (
                      <div className="px-6 py-8 text-center text-muted-foreground">Loading sections...</div>
                    ) : sectionRows.length === 0 ? (
                      <div className="px-6 py-8 text-center text-muted-foreground">
                        No sections for {currentSemester?.semester} {currentSemester?.academic_year} yet.
                      </div>
                    ) : (
                      <table className="w-full text-sm">
                        <thead className="border-b border-border bg-muted/20">
                          <tr className="text-left text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                            <th className="px-6 py-3 font-medium">#</th>
                            <th className="px-6 py-3 font-medium">Section</th>
                            <th className="px-6 py-3 font-medium">Year Level</th>
                            <th className="px-6 py-3 font-medium">Semester</th>
                            <th className="w-24 px-6 py-3 font-medium"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {sectionRows.map((s) => (
                            <tr key={s.id} className="transition-colors hover:bg-muted/20">
                              <td className="px-6 py-3 font-mono text-xs text-muted-foreground">
                                {String(s.sectionIndex).padStart(2, "0")}
                              </td>
                              <td className="px-6 py-3 font-mono text-sm font-semibold text-foreground">
                                {s.sectionNumber}
                              </td>
                              <td className="px-6 py-3">
                                <Badge variant="outline" className="text-[10px]">Year {s.yearLevel}</Badge>
                              </td>
                              <td className="px-6 py-3 font-mono text-xs text-muted-foreground">
                                {s.semester} · {s.academicYear}
                              </td>
                              <td className="px-6 py-3">
                                <div className="flex justify-end gap-1">
                                  <Button variant="ghost" size="icon"
                                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                    onClick={() => openEditSection(s)}>
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon"
                                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                    onClick={() => handleDeleteSection(s)}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    <div className="border-t border-border px-6 py-3 flex items-center justify-between">
                      <Button size="sm" variant="outline" className="h-8 text-xs"
                        onClick={() => setBulkDialogOpen(true)}>
                        <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Generate sections
                      </Button>
                      <Button size="sm"
                        className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs"
                        onClick={openNewSection}>
                        <Plus className="mr-1.5 h-3.5 w-3.5" /> Add section
                      </Button>
                    </div>
                  </TabsContent>
                </Tabs>
              </>
            ) : (
              <div className="flex h-64 items-center justify-center text-muted-foreground">
                Select a course to view details
              </div>
            )}
          </div>
        </div>
      </PageContainer>

      {/* ── Course Dialog ─────────────────────────────────────────────────────── */}
      <Dialog open={courseDialogOpen} onOpenChange={setCourseDialogOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{editingCourse ? "Edit Course" : "New Course"}</DialogTitle>
            <DialogDescription>
              {editingCourse ? "Update course details." : "Create a new program."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Code</Label>
              <Input className="col-span-3 font-mono" placeholder="e.g. BSIT"
                value={courseForm.code}
                onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value.toUpperCase() })} />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Name</Label>
              <Input className="col-span-3" placeholder="e.g. BS Information Technology"
                value={courseForm.name}
                onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Year Level</Label>
              <Select value={courseForm.yearLevel.toString()}
                onValueChange={(v) => setCourseForm({ ...courseForm, yearLevel: parseInt(v) })}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4].map((y) => (
                    <SelectItem key={y} value={y.toString()}>Year {y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>            
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCourseDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveCourse}>
              {editingCourse ? "Save changes" : "Create course"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Subject Dialog ────────────────────────────────────────────────────── */}
      <Dialog open={subjectDialogOpen} onOpenChange={setSubjectDialogOpen}>
        <DialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingSubject ? `Edit — ${editingSubject.code}` : "Add Subject"}</DialogTitle>
            <DialogDescription>
              {editingSubject ? "Update subject details." : "Create a new subject or add an existing one."}
            </DialogDescription>
          </DialogHeader>

          {!editingSubject && (
            <Tabs value={subjectTab} onValueChange={(v) => setSubjectTab(v as any)} className="mt-1">
              <TabsList className="h-9 border border-border bg-muted/60 p-1">
                <TabsTrigger value="new" className="px-4 text-xs">Create new</TabsTrigger>
                <TabsTrigger value="existing" className="px-4 text-xs">Add existing</TabsTrigger>
              </TabsList>

              <TabsContent value="existing" className="mt-4">
                <Input placeholder="Search by code or name…" className="mb-3 h-8 text-sm"
                  value={existingSearch}
                  onChange={(e) => setExistingSearch(e.target.value)} />
                <div className="max-h-64 overflow-y-auto rounded-md border border-border divide-y divide-border">
                  {existingSubjectsFiltered.length === 0 ? (
                    <div className="px-4 py-6 text-center text-sm text-muted-foreground">No subjects found.</div>
                  ) : existingSubjectsFiltered.map((s) => {
                    const checked = selectedExistingIds.includes(s.id);
                    return (
                      <label key={s.id} className={cn(
                        "flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors",
                        checked ? "bg-accent/10" : "hover:bg-muted/40",
                      )}>
                        <input type="checkbox" className="hidden" checked={checked}
                          onChange={() => setSelectedExistingIds((prev) =>
                            checked ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                          )} />
                        <div className={cn(
                          "h-4 w-4 shrink-0 rounded border transition-colors",
                          checked ? "border-accent bg-accent" : "border-border bg-card",
                        )} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold">{s.code}</span>
                            <Badge variant="outline" className="h-4 text-[10px]">{s.type}</Badge>
                            <Badge variant="outline" className="h-4 text-[10px]">{s.modality}</Badge>
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{s.name}</div>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{s.units}u</span>
                      </label>
                    );
                  })}
                </div>
                {selectedExistingIds.length > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">{selectedExistingIds.length} selected</p>
                )}
              </TabsContent>
            </Tabs>
          )}

          {(editingSubject || subjectTab === "new") && (
            <div className="grid gap-4 py-2">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Code</Label>
                <Input className="col-span-3 font-mono" placeholder="e.g. INFOSEC1L"
                  value={subjectForm.code}
                  onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Name</Label>
                <Input className="col-span-3"
                  value={subjectForm.name}
                  onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Units</Label>
                <Input type="number" step="0.5" min={0.5} className="col-span-3"
                  value={subjectForm.units}
                  onChange={(e) => setSubjectForm({ ...subjectForm, units: parseFloat(e.target.value) })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Hours/week</Label>
                <Input type="number" step="0.5" min={0.5} className="col-span-3"
                  value={subjectForm.hours}
                  onChange={(e) => setSubjectForm({ ...subjectForm, hours: parseFloat(e.target.value) })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Type</Label>
                <Select value={subjectForm.type}
                  onValueChange={(v) => setSubjectForm({ ...subjectForm, type: v as SubjectType })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lecture">Lecture</SelectItem>
                    <SelectItem value="lab">Lab</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Modality</Label>
                <Select value={subjectForm.modality}
                  onValueChange={(v) => setSubjectForm({ ...subjectForm, modality: v as Modality })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="F2F">F2F</SelectItem>
                    <SelectItem value="HyperFlex">HyperFlex</SelectItem>
                    <SelectItem value="Asynchronous">Asynchronous</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Enrollment</Label>
                <Input type="number" min={1} className="col-span-3"
                  value={subjectForm.enrollment}
                  onChange={(e) => setSubjectForm({ ...subjectForm, enrollment: parseInt(e.target.value) })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Year Level</Label>
                <Select value={subjectForm.yearLevel.toString()}
                  onValueChange={(v) => setSubjectForm({ ...subjectForm, yearLevel: parseInt(v) })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4].map((y) => (
                      <SelectItem key={y} value={y.toString()}>Year {y}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>    
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right text-xs leading-tight">
                  Subject<br />Group
                </Label>
                <div className="col-span-3">
                  <Input
                    className="font-mono"
                    placeholder="e.g. BLACKSWAN"
                    value={subjectForm.subjectGroup}
                    onChange={(e) => setSubjectForm({ ...subjectForm, subjectGroup: e.target.value.toUpperCase() })}
                  />
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Subjects with the same group are assigned to the same teacher.
                  </p>
                </div>
              </div>          
              {equipment.length > 0 && (
                <div className="grid grid-cols-4 items-start gap-4">
                  <Label className="text-right pt-2">Equipment</Label>
                  <div className="col-span-3 flex flex-wrap gap-2">
                    {equipment.map((item) => {
                      const checked = subjectForm.requiredEquipment.includes(item.id);
                      return (
                        <label key={item.id} className={cn(
                          "flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors",
                          checked
                            ? "border-accent bg-accent/10 text-accent"
                            : "border-border text-muted-foreground hover:border-accent/50",
                        )}>
                          <input type="checkbox" className="hidden" checked={checked}
                            onChange={() => setSubjectForm((f) => ({
                              ...f,
                              requiredEquipment: checked
                                ? f.requiredEquipment.filter((id) => id !== item.id)
                                : [...f.requiredEquipment, item.id],
                            }))} />
                          {item.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={() => setSubjectDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveSubject}>
              {editingSubject
                ? "Save changes"
                : subjectTab === "existing"
                ? `Add ${selectedExistingIds.length || ""} subject${selectedExistingIds.length !== 1 ? "s" : ""}`
                : "Create subject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Section Dialog ────────────────────────────────────────────────────── */}
      <Dialog open={sectionDialogOpen} onOpenChange={setSectionDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{editingSection ? "Edit Section" : "Add Section"}</DialogTitle>
            <DialogDescription>
              {currentSemester?.semester} · {currentSemester?.academic_year}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Section</Label>
              <Input className="col-span-3 font-mono" placeholder="e.g. BSIT-401"
                value={sectionForm.sectionNumber}
                onChange={(e) => setSectionForm({ ...sectionForm, sectionNumber: e.target.value.toUpperCase() })} />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Index</Label>
              <Input type="number" min={1} className="col-span-3"
                value={sectionForm.sectionIndex}
                onChange={(e) => setSectionForm({ ...sectionForm, sectionIndex: parseInt(e.target.value) })} />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Year Level</Label>
              <Select value={sectionForm.yearLevel.toString()}
                onValueChange={(v) => setSectionForm({ ...sectionForm, yearLevel: parseInt(v) })}>
                <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4].map((y) => (
                    <SelectItem key={y} value={y.toString()}>Year {y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSectionDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveSection}>
              {editingSection ? "Save changes" : "Add section"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Bulk Generate Dialog ──────────────────────────────────────────────── */}
      <Dialog open={bulkDialogOpen} onOpenChange={setBulkDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Generate Sections</DialogTitle>
            <DialogDescription>
              Auto-create sections for {selectedCourse?.code} · {currentSemester?.semester} {currentSemester?.academic_year}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">Count</Label>
              <Input type="number" min={1} max={50} className="col-span-3"
                value={bulkCount}
                onChange={(e) => setBulkCount(Math.max(1, parseInt(e.target.value) || 1))} />
            </div>
            {bulkPreview.length > 0 && (
              <div className="rounded-md border border-border bg-muted/30 px-4 py-3">
                <div className="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">Preview</div>
                <div className="flex flex-wrap gap-1.5">
                  {bulkPreview.map((name) => (
                    <span key={name}
                      className="rounded bg-accent/15 px-2 py-0.5 font-mono text-xs text-accent">
                      {name}
                    </span>
                  ))}
                  {bulkCount > 3 && (
                    <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                      +{bulkCount - 3} more
                    </span>
                  )}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Format: {selectedCourse?.code}-{selectedCourse?.yearLevel}
                  <span className="font-mono">NN</span> · continues from existing index
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleBulkGenerate}>
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              Generate {bulkCount} section{bulkCount !== 1 ? "s" : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={unlinkDialogOpen} onOpenChange={setUnlinkDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Remove Subject</DialogTitle>
            <DialogDescription>
              Remove <span className="font-semibold text-foreground">"{unlinkTarget?.code}"</span> from{" "}
              <span className="font-semibold text-foreground">{selectedCourse?.code}</span>? The subject will
              still exist in master data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUnlinkDialogOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleUnlinkSubject}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deleteCourseDialogOpen} onOpenChange={setDeleteCourseDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Delete Course</DialogTitle>
            <DialogDescription>
              Delete <span className="font-semibold text-foreground">"{deleteCourseTarget?.code} — {deleteCourseTarget?.name}"</span>? 
              This will also remove all subject links and sections. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteCourseDialogOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeleteCourse}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}