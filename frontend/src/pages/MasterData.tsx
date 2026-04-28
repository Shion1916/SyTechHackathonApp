import { useEffect, useState } from "react";
import { Clock, Pencil, Plus, Trash2 } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PageContainer } from "@/components/PageContainer";
import { SectionTitle } from "@/components/SectionTitle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Calendar } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  api, type Teacher, type Room, type Subject,
  type Modality, type SubjectType, type Course,
} from "@/lib/api";
import { AvailabilitySlot } from "@/types";

// ─── Timeslot config type ─────────────────────────────────────────────────────
interface TimeslotConfig {
  school_start:  string;
  class_start:   string;
  school_end:    string;
  interval_min:  number;
  total_slots:   number;
}

const BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ??
  "http://127.0.0.1:11037";

async function fetchJson(path: string, opts: RequestInit = {}) {
  const res  = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.detail ?? `HTTP ${res.status}`);
  return data;
}

// ─── Component ────────────────────────────────────────────────────────────────
export default function MasterData() {
  const { toast } = useToast();

  // ── Data ────────────────────────────────────────────────────────────────────
  const [teachers,  setTeachers]  = useState<Teacher[]>([]);
  const [rooms,     setRooms]     = useState<Room[]>([]);
  const [subjects,  setSubjects]  = useState<Subject[]>([]);
  const [equipment, setEquipment] = useState<{ id: number; name: string }[]>([]);
  const [courses,   setCourses]   = useState<Course[]>([]);

  // ── Loading / error ─────────────────────────────────────────────────────────
  const [loadingTeachers,  setLoadingTeachers]  = useState(true);
  const [loadingRooms,     setLoadingRooms]     = useState(true);
  const [loadingSubjects,  setLoadingSubjects]  = useState(true);
  const [loadingEquipment, setLoadingEquipment] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── UI ──────────────────────────────────────────────────────────────────────
  const [showInactive,        setShowInactive]        = useState(false);
  const [subjectCourseFilter, setSubjectCourseFilter] = useState("all");
  const [subjectYearFilter,   setSubjectYearFilter]   = useState("all");

  // ── Delete dialog ───────────────────────────────────────────────────────────
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: "subject" | "teacher" | "room" | "equipment";
    id: number; name: string;
  } | null>(null);

  // ── Teacher state ───────────────────────────────────────────────────────────
  const [teacherDialogOpen, setTeacherDialogOpen] = useState(false);
  const [editingTeacher,    setEditingTeacher]    = useState<Teacher | null>(null);
  const [teacherForm, setTeacherForm] = useState({
    name: "", maxUnits: 24, expertiseIds: [] as number[], isActive: true,
  });

  // ── Availability state ──────────────────────────────────────────────────────
  const [availDialogOpen, setAvailDialogOpen] = useState(false);
  const [availTeacher,    setAvailTeacher]    = useState<Teacher | null>(null);
  const [availSlots,      setAvailSlots]      = useState<Set<number>>(new Set());
  const [allTimeslots,    setAllTimeslots]    = useState<AvailabilitySlot[]>([]);
  const [savingAvail,     setSavingAvail]     = useState(false);

  // ── Room state ──────────────────────────────────────────────────────────────
  const [roomDialogOpen, setRoomDialogOpen] = useState(false);
  const [editingRoom,    setEditingRoom]    = useState<Room | null>(null);
  const [roomForm, setRoomForm] = useState({
    name: "", capacity: 30, type: "lecture" as SubjectType,
    building: "", floor: 1, equipmentIds: [] as number[],
  });

  // ── Subject state ───────────────────────────────────────────────────────────
  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false);
  const [editingSubject,    setEditingSubject]    = useState<Subject | null>(null);
  const [subjectForm, setSubjectForm] = useState({
    code: "", name: "", units: 3, hours: 1, yearLevel: 1,
    type: "lecture" as SubjectType, modality: "F2F" as Modality,
    enrollment: 40, courseId: null as number | null,
    requiredEquipment: [] as number[],
    subjectGroup: "",   // ← new field
  });

  // ── Equipment state ─────────────────────────────────────────────────────────
  const [equipmentDialogOpen,     setEquipmentDialogOpen]     = useState(false);
  const [editEquipmentDialogOpen, setEditEquipmentDialogOpen] = useState(false);
  const [newEquipmentName,        setNewEquipmentName]        = useState("");
  const [editingEquipment,        setEditingEquipment]        = useState<{ id: number; name: string } | null>(null);
  const [editEquipmentName,       setEditEquipmentName]       = useState("");

  // ── Timeslot state ──────────────────────────────────────────────────────────
  const [tsConfig,       setTsConfig]       = useState<TimeslotConfig | null>(null);
  const [loadingTs,      setLoadingTs]      = useState(true);
  const [tsDialogOpen,   setTsDialogOpen]   = useState(false);
  const [regenerating,   setRegenerating]   = useState(false);
  const [tsForm, setTsForm] = useState({
    school_start: "07:00",
    class_start:  "07:30",
    school_end:   "21:00",
    interval_min: 30,
  });

  // ─── Fetchers ─────────────────────────────────────────────────────────────
  const fetchTeachers  = () => { setLoadingTeachers(true);  api.teachers.list().then(setTeachers).catch(e => setError(e.message)).finally(() => setLoadingTeachers(false)); };
  const fetchRooms     = () => { setLoadingRooms(true);     api.rooms.list().then(setRooms).catch(e => setError(e.message)).finally(() => setLoadingRooms(false)); };
  const fetchSubjects  = () => { setLoadingSubjects(true);  api.subjects.list().then(setSubjects).catch(e => setError(e.message)).finally(() => setLoadingSubjects(false)); };
  const fetchEquipment = () => { setLoadingEquipment(true); api.equipment.list().then(setEquipment).catch(e => setError(e.message)).finally(() => setLoadingEquipment(false)); };

  const fetchTsConfig = () => {
    setLoadingTs(true);
    fetchJson("/timeslots/config")
      .then((data: TimeslotConfig) => {
        setTsConfig(data);
        setTsForm({
          school_start: data.school_start,
          class_start:  data.class_start,
          school_end:   data.school_end,
          interval_min: data.interval_min,
        });
      })
      .catch(() => {})
      .finally(() => setLoadingTs(false));
  };

  const fetchTimeslots = () => {
    fetch(`${BASE_URL}/timeslots`)
      .then(r => r.json())
      .then((data: any[]) => {
        const slots: AvailabilitySlot[] = data.map(ts => {
          const st    = ts.start_time as string;
          const parts = st.split(":");
          const total = parseInt(parts[0]) * 60 + parseInt(parts[1]);
          return {
            timeslot_id: ts.id,
            day:         ts.day_of_week,
            period:      Math.round((total - 7 * 60 - 30) / 30 + 1),
            start_time:  st.slice(0, 5),
            end_time:    ts.end_time?.slice(0, 5) ?? "",
          };
        });
        setAllTimeslots(slots);
      })
      .catch(() => {});
  };

  useEffect(() => { fetchTeachers(); },  []);
  useEffect(() => { fetchRooms(); },     []);
  useEffect(() => { fetchSubjects(); },  []);
  useEffect(() => { fetchEquipment(); }, []);
  useEffect(() => { fetchTsConfig(); fetchTimeslots(); }, []);
  useEffect(() => { api.courses.list().then(setCourses).catch(console.error); }, []);

  // ─── Delete ───────────────────────────────────────────────────────────────
  const confirmDelete = (type: "subject" | "teacher" | "room" | "equipment", id: number, name: string) => {
    setDeleteTarget({ type, id, name });
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.type === "subject")   await api.subjects.remove(deleteTarget.id);
      if (deleteTarget.type === "teacher")   await api.teachers.remove(deleteTarget.id);
      if (deleteTarget.type === "room")      await api.rooms.remove(deleteTarget.id);
      if (deleteTarget.type === "equipment") await api.equipment.delete(deleteTarget.id);
      toast({ title: "Deleted", description: `${deleteTarget.name} removed.` });
      if (deleteTarget.type === "subject")   fetchSubjects();
      if (deleteTarget.type === "teacher")   fetchTeachers();
      if (deleteTarget.type === "room")      fetchRooms();
      if (deleteTarget.type === "equipment") fetchEquipment();
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    } finally {
      setDeleteDialogOpen(false);
      setDeleteTarget(null);
    }
  };

  // ─── Teacher handlers ─────────────────────────────────────────────────────
  const handleAddTeacher = () => {
    setEditingTeacher(null);
    setTeacherForm({ name: "", maxUnits: 24, expertiseIds: [], isActive: true });
    setTeacherDialogOpen(true);
  };

  const handleEditTeacher = (teacher: Teacher) => {
    setEditingTeacher(teacher);
    setTeacherForm({ name: teacher.name, maxUnits: teacher.maxUnits, expertiseIds: teacher.expertiseIds ?? [], isActive: teacher.isActive ?? true });
    setTeacherDialogOpen(true);
  };

  const handleSaveTeacher = async () => {
    if (!teacherForm.name.trim()) {
      toast({ title: "Validation error", description: "Name is required", variant: "destructive" });
      return;
    }
    try {
      if (editingTeacher) {
        await api.teachers.update(editingTeacher.id, teacherForm);
        toast({ title: "Faculty updated", description: teacherForm.name });
      } else {
        await api.teachers.create(teacherForm);
        toast({ title: "Faculty added", description: teacherForm.name });
      }
      fetchTeachers();
      setTeacherDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    }
  };

  const handleToggleActive = async (teacher: Teacher) => {
    try {
      await api.teachers.update(teacher.id, { isActive: !teacher.isActive });
      fetchTeachers();
      toast({ title: teacher.isActive ? "Deactivated" : "Activated", description: teacher.name });
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    }
  };

  // ─── Availability handlers ────────────────────────────────────────────────
  const handleOpenAvailability = async (teacher: Teacher) => {
    setAvailTeacher(teacher);
    setAvailDialogOpen(true);
    try {
      const slots = await api.teachers.getAvailability(teacher.id);
      setAvailSlots(new Set(slots.map(s => s.timeslot_id)));
    } catch { setAvailSlots(new Set()); }
  };

  const handleSaveAvailability = async () => {
    if (!availTeacher) return;
    setSavingAvail(true);
    try {
      await api.teachers.setAvailability(availTeacher.id, Array.from(availSlots));
      toast({ title: "Availability saved", description: `${availTeacher.name}'s schedule updated.` });
      setAvailDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    } finally { setSavingAvail(false); }
  };

  const toggleSlot = (id: number) => setAvailSlots(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleDay  = (day: number) => {
    const ids  = allTimeslots.filter(s => s.day === day).map(s => s.timeslot_id);
    const allS = ids.every(id => availSlots.has(id));
    setAvailSlots(prev => { const n = new Set(prev); ids.forEach(id => allS ? n.delete(id) : n.add(id)); return n; });
  };
  const selectAll = () => setAvailSlots(new Set(allTimeslots.map(s => s.timeslot_id)));
  const clearAll  = () => setAvailSlots(new Set());

  // ─── Room handlers ────────────────────────────────────────────────────────
  const handleAddRoom = () => {
    setEditingRoom(null);
    setRoomForm({ name: "", capacity: 30, type: "lecture", building: "", floor: 1, equipmentIds: [] });
    setRoomDialogOpen(true);
  };

  const handleEditRoom = (room: Room) => {
    setEditingRoom(room);
    setRoomForm({ name: room.name, capacity: room.capacity, type: room.type, building: room.building, floor: room.floor, equipmentIds: room.equipmentIds ?? [] });
    setRoomDialogOpen(true);
  };

  const handleSaveRoom = async () => {
    if (!roomForm.name.trim()) {
      toast({ title: "Validation error", description: "Room name is required", variant: "destructive" });
      return;
    }
    try {
      if (editingRoom) {
        await api.rooms.update(editingRoom.id, roomForm as any);
        toast({ title: "Room updated", description: roomForm.name });
      } else {
        await api.rooms.create(roomForm as any);
        toast({ title: "Room added", description: roomForm.name });
      }
      fetchRooms();
      setRoomDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    }
  };

  // ─── Subject handlers ─────────────────────────────────────────────────────
  const handleAddSubject = () => {
    setEditingSubject(null);
    setSubjectForm({ code: "", name: "", units: 3, hours: 1, yearLevel: 1, type: "lecture", modality: "F2F", enrollment: 40, courseId: null, requiredEquipment: [], subjectGroup: "" });
    setSubjectDialogOpen(true);
  };

  const handleEditSubject = (subject: Subject) => {
    setEditingSubject(subject);
    setSubjectForm({
      code:              subject.code,
      name:              subject.name,
      units:             subject.units,
      hours:             subject.hours,
      yearLevel:         subject.yearLevel,
      type:              subject.type,
      modality:          subject.modality,
      enrollment:        subject.enrollment,
      courseId:          subject.courseId,
      requiredEquipment: subject.requiredEquipment ?? [],
      subjectGroup:      (subject as any).subjectGroup ?? "",
    });
    setSubjectDialogOpen(true);
  };

  const handleSaveSubject = async () => {
    if (!subjectForm.code.trim() || !subjectForm.name.trim()) {
      toast({ title: "Validation error", description: "Code and name are required", variant: "destructive" });
      return;
    }
    try {
      const payload = {
        code:              subjectForm.code,
        name:              subjectForm.name,
        units:             subjectForm.units,
        hours:             subjectForm.hours,
        yearLevel:         subjectForm.yearLevel,
        type:              subjectForm.type,
        modality:          subjectForm.modality,
        enrollment:        subjectForm.enrollment,
        courseId:          subjectForm.courseId,
        requiredEquipment: subjectForm.requiredEquipment,
        subjectGroup:      subjectForm.subjectGroup.trim() || null,
      };
      if (editingSubject) {
        await api.subjects.update(editingSubject.id, payload as any);
        toast({ title: "Subject updated", description: subjectForm.code });
      } else {
        await api.subjects.create(payload as any);
        toast({ title: "Subject created", description: subjectForm.code });
      }
      fetchSubjects();
      setSubjectDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    }
  };

  // ─── Equipment handlers ───────────────────────────────────────────────────
  const handleAddEquipment = () => { setNewEquipmentName(""); setEquipmentDialogOpen(true); };

  const handleSaveEquipment = async () => {
    if (!newEquipmentName.trim()) {
      toast({ title: "Validation", description: "Equipment name is required", variant: "destructive" });
      return;
    }
    try {
      await api.equipment.create({ name: newEquipmentName.trim() });
      toast({ title: "Equipment added", description: newEquipmentName });
      setNewEquipmentName("");
      fetchEquipment();
      setEquipmentDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    }
  };

  const handleEditEquipment = (item: { id: number; name: string }) => {
    setEditingEquipment(item);
    setEditEquipmentName(item.name);
    setEditEquipmentDialogOpen(true);
  };

  const handleSaveEditEquipment = async () => {
    if (!editingEquipment || !editEquipmentName.trim()) return;
    try {
      await api.equipment.update(editingEquipment.id, { name: editEquipmentName.trim() });
      toast({ title: "Equipment updated", description: editEquipmentName });
      fetchEquipment();
      setEditEquipmentDialogOpen(false);
    } catch (err) {
      toast({ title: "Error", description: String(err), variant: "destructive" });
    }
  };

  // ─── Timeslot handlers ────────────────────────────────────────────────────
  const handleOpenTsDialog = () => {
    if (tsConfig) {
      setTsForm({
        school_start: tsConfig.school_start,
        class_start:  tsConfig.class_start,
        school_end:   tsConfig.school_end,
        interval_min: tsConfig.interval_min,
      });
    }
    setTsDialogOpen(true);
  };

  const handleRegenerate = async () => {
    if (!confirm(
      "This will:\n" +
      "• Delete ALL teacher availability\n" +
      "• Delete all unpublished schedule rows\n" +
      "• Regenerate timeslots from scratch\n\n" +
      "Published schedules are preserved. Continue?"
    )) return;

    setRegenerating(true);
    try {
      const result = await fetchJson("/timeslots/regenerate", {
        method: "POST",
        body: JSON.stringify({
          school_start:  tsForm.school_start,
          class_start:   tsForm.class_start,
          school_end:    tsForm.school_end,
          interval_min:  tsForm.interval_min,
        }),
      });
      toast({
        title:       "Timeslots regenerated",
        description: `${result.created} slots created (${result.slots_per_day}/day). Teacher availability cleared.`,
      });
      setTsDialogOpen(false);
      fetchTsConfig();
      fetchTimeslots();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setRegenerating(false);
    }
  };

  // ─── Derived ──────────────────────────────────────────────────────────────
  const filteredSubjects = subjects.filter(s => {
    const courseMatch =
      subjectCourseFilter === "all"    ? true :
      subjectCourseFilter === "shared" ? s.courseId === null :
      s.courseId === parseInt(subjectCourseFilter);
    const yearMatch = subjectYearFilter === "all" ? true : s.yearLevel === parseInt(subjectYearFilter);
    return courseMatch && yearMatch;
  });

  // Preview slots per day for timeslot config
  const previewSlotsPerDay = (() => {
    try {
      const [sh, sm] = tsForm.school_start.split(":").map(Number);
      const [eh, em] = tsForm.school_end.split(":").map(Number);
      const total    = (eh * 60 + em) - (sh * 60 + sm);
      return Math.floor(total / tsForm.interval_min);
    } catch { return 0; }
  })();

  if (error) {
    return (
      <>
        <AppHeader title="Master Data" subtitle="Rooms, faculty, subjects, and equipment" />
        <PageContainer>
          <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-destructive">
            Error loading master data: {error}
          </div>
        </PageContainer>
      </>
    );
  }

  return (
    <>
      <AppHeader title="Master Data" subtitle="Rooms, faculty, subjects, and equipment" />
      <PageContainer>
        <SectionTitle
          eyebrow="Catalog"
          title="Master Data"
          description="The solver only works as well as the inputs it reads. Keep the catalogue clean and current."
        />

        <Tabs defaultValue="teachers" className="w-full">
          <TabsList className="h-10 border border-border bg-muted/60 p-1">
            <TabsTrigger value="teachers"  className="px-4 text-xs">Faculty</TabsTrigger>
            <TabsTrigger value="rooms"     className="px-4 text-xs">Rooms</TabsTrigger>
            <TabsTrigger value="subjects"  className="px-4 text-xs">Subjects</TabsTrigger>
            <TabsTrigger value="equipment" className="px-4 text-xs">Equipment</TabsTrigger>
            <TabsTrigger value="timeslots" className="px-4 text-xs">
              <Clock className="mr-1.5 h-3 w-3" />Timeslots
            </TabsTrigger>
          </TabsList>

          {/* ── TEACHERS ── */}
          <TabsContent value="teachers" className="mt-5">
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-soft">
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-5 py-3">
                <div className="flex items-center gap-3">
                  <div className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                    {loadingTeachers ? "Loading..." : `${teachers.filter(t => showInactive || t.isActive).length} faculty members`}
                  </div>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Switch checked={showInactive} onCheckedChange={setShowInactive} className="scale-75" />
                    <span className="text-[10px] text-muted-foreground">Show inactive</span>
                  </label>
                </div>
                <Button size="sm" className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs" onClick={handleAddTeacher}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add faculty
                </Button>
              </div>
              {loadingTeachers ? (
                <div className="px-5 py-8 text-center text-muted-foreground">Loading teachers...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border bg-muted/20">
                      <tr className="text-left text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                        <th className="px-5 py-3 font-medium">Name</th>
                        <th className="px-5 py-3 font-medium">Expertise</th>
                        <th className="px-5 py-3 text-right font-medium">Load</th>
                        <th className="px-5 py-3 font-medium">Utilization</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="w-32 px-5 py-3 font-medium"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {teachers.filter(t => showInactive || t.isActive).map(teacher => {
                        const pct  = Math.round((teacher.assignedUnits / teacher.maxUnits) * 100);
                        const over = teacher.assignedUnits > teacher.maxUnits;
                        return (
                          <tr key={teacher.id} className={cn("transition-colors hover:bg-muted/20", !teacher.isActive && "opacity-50")}>
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-foreground">{teacher.name}</div>
                              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">ID #{teacher.id.toString().padStart(4, "0")}</div>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="flex flex-wrap gap-1">
                                {teacher.expertise.map(item => (
                                  <Badge key={item} variant="outline" className="h-5 border-border/60 text-[10px] font-mono text-foreground/70">{item}</Badge>
                                ))}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className={cn("font-mono text-sm tabular-nums", over ? "font-semibold text-destructive" : "text-foreground")}>
                                {teacher.assignedUnits} / {teacher.maxUnits}
                              </div>
                              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">units</div>
                            </td>
                            <td className="w-48 px-5 py-3.5">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                  <div className={cn("h-full rounded-full", over ? "bg-destructive" : pct > 85 ? "bg-accent" : "bg-success")}
                                    style={{ width: `${Math.min(pct, 100)}%` }} />
                                </div>
                                <div className="w-9 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{pct}%</div>
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <Badge variant="outline"
                                className={cn("text-[10px] cursor-pointer select-none", teacher.isActive ? "border-success/40 bg-success/10 text-success" : "border-muted text-muted-foreground")}
                                onClick={() => handleToggleActive(teacher)}>
                                {teacher.isActive ? "Active" : "Inactive"}
                              </Badge>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="flex justify-end gap-1">
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" title="Availability" onClick={() => handleOpenAvailability(teacher)}>
                                  <Calendar className="h-3.5 w-3.5" />
                                </Button>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => handleEditTeacher(teacher)}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => confirmDelete("teacher", teacher.id, teacher.name)}>
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── ROOMS ── */}
          <TabsContent value="rooms" className="mt-5">
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-soft">
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-5 py-3">
                <div className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                  {loadingRooms ? "Loading..." : `${rooms.filter(r => r.id !== 99).length} rooms`}
                </div>
                <Button size="sm" className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs" onClick={handleAddRoom}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add room
                </Button>
              </div>
              {loadingRooms ? (
                <div className="p-8 text-center text-muted-foreground">Loading rooms...</div>
              ) : (
                <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2 lg:grid-cols-3">
                  {rooms.filter(r => r.id !== 99).map(room => (
                    <div key={room.id} className="rounded-lg border border-border bg-card p-5 shadow-soft transition-shadow hover:shadow-card">
                      <div className="mb-3 flex items-start justify-between">
                        <div>
                          <div className="font-serif text-lg text-foreground">{room.name}</div>
                          <div className="mt-0.5 text-xs text-muted-foreground">{room.building} · Floor {room.floor}</div>
                        </div>
                        <Badge variant="outline" className={cn("text-[10px] uppercase tracking-wider", room.type === "lab" ? "border-accent/30 bg-accent/15 text-accent" : "border-secondary/30 bg-secondary/15 text-secondary")}>
                          {room.type}
                        </Badge>
                      </div>
                      <div className="mb-3 flex items-baseline gap-2">
                        <div className="font-serif text-3xl tabular-nums text-foreground">{room.capacity}</div>
                        <div className="text-xs text-muted-foreground">seats</div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-3">
                        {room.equipment.map(item => (
                          <span key={item} className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{item}</span>
                        ))}
                        {room.equipment.length === 0 && <span className="text-[10px] text-muted-foreground/50 italic">No equipment</span>}
                      </div>
                      <div className="mt-3 flex justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => handleEditRoom(room)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => confirmDelete("room", room.id, room.name)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── SUBJECTS ── */}
          <TabsContent value="subjects" className="mt-5">
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-soft">
              <div className="flex items-center gap-3 border-b border-border bg-muted/30 px-5 py-3">
                <Select value={subjectCourseFilter} onValueChange={setSubjectCourseFilter}>
                  <SelectTrigger className="h-8 w-48 text-xs"><SelectValue placeholder="All courses" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Courses</SelectItem>
                    <SelectItem value="shared">Shared</SelectItem>
                    {courses.map(c => <SelectItem key={c.id} value={c.id.toString()}>{c.code}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={subjectYearFilter} onValueChange={setSubjectYearFilter}>
                  <SelectTrigger className="h-8 w-36 text-xs"><SelectValue placeholder="All years" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Years</SelectItem>
                    {[1,2,3,4].map(y => <SelectItem key={y} value={y.toString()}>Year {y}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="ml-auto text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                  {loadingSubjects ? "Loading..." : `${filteredSubjects.length} subjects`}
                </div>
              </div>
              {loadingSubjects ? (
                <div className="px-5 py-8 text-center text-muted-foreground">Loading subjects...</div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="border-b border-border bg-muted/30">
                    <tr className="text-left text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                      <th className="px-5 py-3 font-medium">Code</th>
                      <th className="px-5 py-3 font-medium">Name</th>
                      <th className="px-5 py-3 font-medium">Group</th>
                      <th className="px-5 py-3 font-medium">Course</th>
                      <th className="px-5 py-3 font-medium">Year</th>
                      <th className="px-5 py-3 font-medium">Type</th>
                      <th className="px-5 py-3 font-medium">Modality</th>
                      <th className="px-5 py-3 text-right font-medium">Units</th>
                      <th className="px-5 py-3 text-right font-medium">Hours</th>
                      <th className="px-5 py-3 font-medium w-20"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredSubjects.map(subject => {
                      const course = courses.find(c => c.id === subject.courseId);
                      const grp    = (subject as any).subjectGroup;
                      return (
                        <tr key={subject.id} className="transition-colors hover:bg-muted/20">
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-foreground">{subject.code}</td>
                          <td className="px-5 py-3 text-foreground/85">{subject.name}</td>
                          <td className="px-5 py-3">
                            {grp
                              ? <Badge variant="outline" className="h-4 border-accent/40 px-1.5 text-[10px] text-accent font-mono">{grp}</Badge>
                              : <span className="text-[10px] text-muted-foreground/40 italic">—</span>}
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-muted-foreground">
                            {course ? course.code : <span className="italic text-muted-foreground/50">Shared</span>}
                          </td>
                          <td className="px-5 py-3 text-center font-mono text-xs text-muted-foreground">{subject.yearLevel}</td>
                          <td className="px-5 py-3">
                            <Badge variant="outline" className={cn("text-[10px] uppercase", subject.type === "lab" ? "border-accent/40 text-accent" : "border-secondary/40 text-secondary")}>
                              {subject.type}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-muted-foreground">{subject.modality}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">{subject.units}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-muted-foreground">{subject.hours}</td>
                          <td className="px-5 py-3">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => handleEditSubject(subject)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => confirmDelete("subject", subject.id, subject.code)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              <div className="border-t border-border p-3 text-right">
                <Button size="sm" className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs" onClick={handleAddSubject}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add subject
                </Button>
              </div>
            </div>
          </TabsContent>

          {/* ── EQUIPMENT ── */}
          <TabsContent value="equipment" className="mt-5">
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-soft">
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-5 py-3">
                <div className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                  {loadingEquipment ? "Loading..." : `${equipment.length} equipment items`}
                </div>
                <Button size="sm" className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs" onClick={handleAddEquipment}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add equipment
                </Button>
              </div>
              {loadingEquipment ? (
                <div className="px-5 py-8 text-center text-muted-foreground">Loading equipment...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border bg-muted/20">
                      <tr className="text-left text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                        <th className="px-5 py-3 font-medium">ID</th>
                        <th className="px-5 py-3 font-medium">Name</th>
                        <th className="w-24 px-5 py-3 font-medium"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {equipment.map(item => (
                        <tr key={item.id} className="transition-colors hover:bg-muted/20">
                          <td className="px-5 py-3 font-mono text-xs text-foreground">{item.id}</td>
                          <td className="px-5 py-3 text-foreground/85">{item.name}</td>
                          <td className="px-5 py-3">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => handleEditEquipment(item)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => confirmDelete("equipment", item.id, item.name)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ── TIMESLOTS ── */}
          <TabsContent value="timeslots" className="mt-5">
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-soft">
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-5 py-3">
                <div className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                  School Schedule Configuration
                </div>
                <Button size="sm" className="h-8 bg-accent text-accent-foreground hover:bg-accent/90 text-xs" onClick={handleOpenTsDialog}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit Schedule
                </Button>
              </div>

              {loadingTs ? (
                <div className="px-5 py-8 text-center text-muted-foreground">Loading...</div>
              ) : tsConfig ? (
                <div className="p-6">
                  {/* Current config cards */}
                  <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                    {[
                      { label: "School Opens",    value: tsConfig.school_start },
                      { label: "Classes Start",   value: tsConfig.class_start },
                      { label: "School Closes",   value: tsConfig.school_end },
                      { label: "Slot Interval",   value: `${tsConfig.interval_min} min` },
                    ].map(({ label, value }) => (
                      <div key={label} className="rounded-lg border border-border bg-muted/20 p-4 text-center">
                        <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">{label}</div>
                        <div className="mt-2 font-serif text-2xl tabular-nums text-foreground">{value}</div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex items-center gap-6 rounded-lg border border-border bg-muted/10 px-5 py-3">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Total slots/day</span>
                      <div className="font-mono text-lg font-semibold text-foreground">{tsConfig.total_slots}</div>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Schedulable hours/day</span>
                      <div className="font-mono text-lg font-semibold text-foreground">
                        {(() => {
                          const [sh, sm] = tsConfig.class_start.split(":").map(Number);
                          const [eh, em] = tsConfig.school_end.split(":").map(Number);
                          return ((eh * 60 + em) - (sh * 60 + sm)) / 60;
                        })()}h
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Total week slots</span>
                      <div className="font-mono text-lg font-semibold text-foreground">{tsConfig.total_slots * 6}</div>
                    </div>
                  </div>

                  <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
                    ⚠️ Changing the schedule will clear all teacher availability and unpublished schedules. Published schedules are preserved.
                  </div>
                </div>
              ) : (
                <div className="px-5 py-8 text-center text-muted-foreground">No timeslots configured yet.</div>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {/* ── DIALOG: Timeslot Config ── */}
        <Dialog open={tsDialogOpen} onOpenChange={setTsDialogOpen}>
          <DialogContent className="sm:max-w-[460px]">
            <DialogHeader>
              <DialogTitle>School Schedule Configuration</DialogTitle>
              <DialogDescription>
                Set school hours and regenerate all timeslots. This will clear teacher availability and unpublished schedules.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">School opens</Label>
                <Input type="time" className="col-span-3 font-mono"
                  value={tsForm.school_start}
                  onChange={e => setTsForm({ ...tsForm, school_start: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Classes start</Label>
                <Input type="time" className="col-span-3 font-mono"
                  value={tsForm.class_start}
                  onChange={e => setTsForm({ ...tsForm, class_start: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">School closes</Label>
                <Input type="time" className="col-span-3 font-mono"
                  value={tsForm.school_end}
                  onChange={e => setTsForm({ ...tsForm, school_end: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Interval</Label>
                <Select value={tsForm.interval_min.toString()}
                  onValueChange={v => setTsForm({ ...tsForm, interval_min: parseInt(v) })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="15">15 minutes</SelectItem>
                    <SelectItem value="30">30 minutes</SelectItem>
                    <SelectItem value="60">60 minutes (1 hour)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Preview */}
              <div className="rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">Preview</div>
                <div className="flex gap-6 font-mono text-xs">
                  <div>
                    <span className="text-muted-foreground">Slots/day: </span>
                    <span className="font-semibold text-foreground">{previewSlotsPerDay}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Total (6 days): </span>
                    <span className="font-semibold text-foreground">{previewSlotsPerDay * 6}</span>
                  </div>
                </div>
                <div className="mt-1 font-mono text-xs text-muted-foreground">
                  {tsForm.school_start} → {tsForm.school_end} · first class at {tsForm.class_start}
                </div>
              </div>

              <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                ⚠️ This will delete all teacher availability and unpublished schedules. Update solver_settings.slots_per_day to {previewSlotsPerDay - 1} after regenerating.
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTsDialogOpen(false)}>Cancel</Button>
              <Button variant="destructive" onClick={handleRegenerate} disabled={regenerating}>
                {regenerating ? "Regenerating..." : "Regenerate Timeslots"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Add Equipment ── */}
        <Dialog open={equipmentDialogOpen} onOpenChange={setEquipmentDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Add Equipment</DialogTitle>
              <DialogDescription>Enter the name of the equipment.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Name</Label>
                <Input value={newEquipmentName} onChange={e => setNewEquipmentName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSaveEquipment()} className="col-span-3" autoFocus />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEquipmentDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveEquipment}>Add</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Edit Equipment ── */}
        <Dialog open={editEquipmentDialogOpen} onOpenChange={setEditEquipmentDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Edit Equipment</DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Name</Label>
                <Input value={editEquipmentName} onChange={e => setEditEquipmentName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSaveEditEquipment()} className="col-span-3" autoFocus />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditEquipmentDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveEditEquipment}>Save</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Add/Edit Subject ── */}
        <Dialog open={subjectDialogOpen} onOpenChange={setSubjectDialogOpen}>
          <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingSubject ? "Edit Subject" : "Add Subject"}</DialogTitle>
              <DialogDescription>Fill in the subject details.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Code</Label>
                <Input value={subjectForm.code} onChange={e => setSubjectForm({ ...subjectForm, code: e.target.value })} className="col-span-3 font-mono" />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Name</Label>
                <Input value={subjectForm.name} onChange={e => setSubjectForm({ ...subjectForm, name: e.target.value })} className="col-span-3" />
              </div>
              {/* ── Subject Group — NEW FIELD ── */}
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right text-xs leading-tight">
                  Subject<br />Group
                </Label>
                <div className="col-span-3">
                  <Input
                    value={subjectForm.subjectGroup}
                    onChange={e => setSubjectForm({ ...subjectForm, subjectGroup: e.target.value.toUpperCase() })}
                    className="font-mono"
                    placeholder="e.g. INFOSEC1 (links lecture + lab)"
                  />
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Subjects with the same group code are assigned to the same teacher. Leave blank to auto-derive from code.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Units</Label>
                <Input type="number" step="0.5" value={subjectForm.units} onChange={e => setSubjectForm({ ...subjectForm, units: parseFloat(e.target.value) })} className="col-span-3" />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Duration in hours</Label>
                <Input type="number" min={1.5} max={3} step={0.5} value={subjectForm.hours} onChange={e => setSubjectForm({ ...subjectForm, hours: parseFloat(e.target.value) })} className="col-span-3" />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Type</Label>
                <Select value={subjectForm.type} onValueChange={v => setSubjectForm({ ...subjectForm, type: v as SubjectType })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lecture">Lecture</SelectItem>
                    <SelectItem value="lab">Lab</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Modality</Label>
                <Select value={subjectForm.modality} onValueChange={v => setSubjectForm({ ...subjectForm, modality: v as Modality })}>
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
                <Input type="number" value={subjectForm.enrollment} onChange={e => setSubjectForm({ ...subjectForm, enrollment: parseInt(e.target.value) })} className="col-span-3" />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Year Level</Label>
                <Select value={subjectForm.yearLevel.toString()} onValueChange={v => setSubjectForm({ ...subjectForm, yearLevel: parseInt(v) as 1|2|3|4 })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[1,2,3,4].map(y => <SelectItem key={y} value={y.toString()}>Year {y}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Course</Label>
                <Select value={subjectForm.courseId?.toString() ?? "shared"} onValueChange={v => setSubjectForm({ ...subjectForm, courseId: v === "shared" ? null : parseInt(v) })}>
                  <SelectTrigger className="col-span-3"><SelectValue placeholder="Select course or shared" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="shared">All Courses (Shared)</SelectItem>
                    {courses.map(c => <SelectItem key={c.id} value={c.id.toString()}>{c.code} — Year {c.yearLevel}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-start gap-4">
                <Label className="text-right pt-2">Equipment</Label>
                <div className="col-span-3 flex flex-wrap gap-2">
                  {equipment.map(item => {
                    const checked = subjectForm.requiredEquipment.includes(item.id);
                    return (
                      <label key={item.id} className={cn("flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors", checked ? "border-accent bg-accent/10 text-accent" : "border-border text-muted-foreground hover:border-accent/50")}>
                        <input type="checkbox" className="hidden" checked={checked} onChange={() => setSubjectForm(f => ({ ...f, requiredEquipment: checked ? f.requiredEquipment.filter(id => id !== item.id) : [...f.requiredEquipment, item.id] }))} />
                        {item.name}
                      </label>
                    );
                  })}
                  {equipment.length === 0 && <span className="text-xs text-muted-foreground">No equipment defined yet.</span>}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSubjectDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveSubject}>Save</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Add/Edit Teacher ── */}
        <Dialog open={teacherDialogOpen} onOpenChange={setTeacherDialogOpen}>
          <DialogContent className="sm:max-w-[500px]">
            <DialogHeader>
              <DialogTitle>{editingTeacher ? "Edit Faculty" : "Add Faculty"}</DialogTitle>
              <DialogDescription>Set name, load cap, and subject expertise.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Name</Label>
                <Input className="col-span-3" value={teacherForm.name} onChange={e => setTeacherForm({ ...teacherForm, name: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Max Units</Label>
                <Input type="number" step="0.5" className="col-span-3" value={teacherForm.maxUnits} onChange={e => setTeacherForm({ ...teacherForm, maxUnits: parseFloat(e.target.value) })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Status</Label>
                <div className="col-span-3 flex items-center gap-2">
                  <Switch checked={teacherForm.isActive} onCheckedChange={v => setTeacherForm({ ...teacherForm, isActive: v })} />
                  <span className="text-sm text-muted-foreground">{teacherForm.isActive ? "Active — included in scheduling" : "Inactive — excluded from solver"}</span>
                </div>
              </div>
              <div className="grid grid-cols-4 items-start gap-4">
                <Label className="text-right pt-2">Expertise</Label>
                <div className="col-span-3 flex flex-wrap gap-2 max-h-48 overflow-y-auto pr-1">
                  {subjects.map(subject => {
                    const checked = teacherForm.expertiseIds.includes(subject.id);
                    return (
                      <label key={subject.id} className={cn("flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors", checked ? "border-accent bg-accent/10 text-accent" : "border-border text-muted-foreground hover:border-accent/50")}>
                        <input type="checkbox" className="hidden" checked={checked} onChange={() => setTeacherForm(f => ({ ...f, expertiseIds: checked ? f.expertiseIds.filter(id => id !== subject.id) : [...f.expertiseIds, subject.id] }))} />
                        <span className="font-mono font-semibold">{subject.code}</span>
                        <span className="text-muted-foreground">— {subject.name}</span>
                      </label>
                    );
                  })}
                  {subjects.length === 0 && <span className="text-xs text-muted-foreground">No subjects defined yet.</span>}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTeacherDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveTeacher}>Save</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Availability ── */}
        <Dialog open={availDialogOpen} onOpenChange={setAvailDialogOpen}>
          <DialogContent className="max-w-[700px] max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Availability — {availTeacher?.name}</DialogTitle>
              <DialogDescription>Click cells to toggle. Solver only schedules during available slots.</DialogDescription>
            </DialogHeader>
            <div className="mt-2">
              <div className="mb-3 flex items-center gap-2">
                <Button size="sm" variant="outline" className="text-xs h-7" onClick={selectAll}>Select All</Button>
                <Button size="sm" variant="outline" className="text-xs h-7" onClick={clearAll}>Clear All</Button>
                <span className="ml-auto text-[11px] text-muted-foreground">{availSlots.size} slots selected</span>
              </div>
              {(() => {
                const days    = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
                const periods = Array.from(new Set(allTimeslots.map(s => s.period))).sort((a, b) => a - b);
                const slotMap = new Map(allTimeslots.map(s => [`${s.day}-${s.period}`, s]));
                return (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          <th className="w-16 px-2 py-1.5 text-left text-[10px] text-muted-foreground font-medium">Time</th>
                          {days.map((day, idx) => {
                            const dayNum   = idx + 1;
                            const daySlots = allTimeslots.filter(s => s.day === dayNum);
                            const allSel   = daySlots.length > 0 && daySlots.every(s => availSlots.has(s.timeslot_id));
                            return (
                              <th key={day} className="px-1 py-1.5 text-center font-medium">
                                <button className={cn("w-full rounded px-2 py-0.5 text-[10px] font-medium transition-colors", allSel ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted")} onClick={() => toggleDay(dayNum)}>
                                  {day}
                                </button>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {periods.map(period => (
                          <tr key={period} className="border-t border-border/40">
                            <td className="px-2 py-1 text-[10px] text-muted-foreground whitespace-nowrap">
                              {slotMap.get(`1-${period}`)?.start_time ?? ""}
                            </td>
                            {days.map((_, idx) => {
                              const dayNum  = idx + 1;
                              const slot    = slotMap.get(`${dayNum}-${period}`);
                              if (!slot) return <td key={dayNum} className="px-1 py-0.5" />;
                              const selected = availSlots.has(slot.timeslot_id);
                              return (
                                <td key={dayNum} className="px-1 py-0.5">
                                  <button
                                    className={cn("w-full h-7 rounded text-[10px] font-medium transition-colors border", selected ? "bg-accent border-accent text-accent-foreground" : "bg-muted/30 border-border/40 text-muted-foreground hover:bg-accent/10 hover:border-accent/40")}
                                    onClick={() => toggleSlot(slot.timeslot_id)}
                                  >
                                    {selected ? "✓" : ""}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>
            <DialogFooter className="mt-4">
              <Button variant="outline" onClick={() => setAvailDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveAvailability} disabled={savingAvail}>{savingAvail ? "Saving..." : "Save Availability"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Add/Edit Room ── */}
        <Dialog open={roomDialogOpen} onOpenChange={setRoomDialogOpen}>
          <DialogContent className="sm:max-w-[500px]">
            <DialogHeader>
              <DialogTitle>{editingRoom ? "Edit Room" : "Add Room"}</DialogTitle>
              <DialogDescription>Set room details and installed equipment.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Name</Label>
                <Input className="col-span-3" value={roomForm.name} onChange={e => setRoomForm({ ...roomForm, name: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Capacity</Label>
                <Input type="number" min={1} className="col-span-3" value={roomForm.capacity} onChange={e => setRoomForm({ ...roomForm, capacity: parseInt(e.target.value) })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Type</Label>
                <Select value={roomForm.type} onValueChange={v => setRoomForm({ ...roomForm, type: v as SubjectType })}>
                  <SelectTrigger className="col-span-3"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lecture">Lecture</SelectItem>
                    <SelectItem value="lab">Lab</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Building</Label>
                <Input className="col-span-3" value={roomForm.building} onChange={e => setRoomForm({ ...roomForm, building: e.target.value })} />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right">Floor</Label>
                <Input type="number" min={0} className="col-span-3" value={roomForm.floor} onChange={e => setRoomForm({ ...roomForm, floor: parseInt(e.target.value) })} />
              </div>
              <div className="grid grid-cols-4 items-start gap-4">
                <Label className="text-right pt-2">Equipment</Label>
                <div className="col-span-3 flex flex-wrap gap-2">
                  {equipment.map(item => {
                    const checked = roomForm.equipmentIds.includes(item.id);
                    return (
                      <label key={item.id} className={cn("flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors", checked ? "border-accent bg-accent/10 text-accent" : "border-border text-muted-foreground hover:border-accent/50")}>
                        <input type="checkbox" className="hidden" checked={checked} onChange={() => setRoomForm(f => ({ ...f, equipmentIds: checked ? f.equipmentIds.filter(id => id !== item.id) : [...f.equipmentIds, item.id] }))} />
                        {item.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRoomDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveRoom}>Save</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── DIALOG: Confirm Delete ── */}
        <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <DialogContent className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle>Confirm Delete</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete <span className="font-semibold text-foreground">"{deleteTarget?.name}"</span>? This cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
              <Button variant="destructive" onClick={handleConfirmDelete}>Delete</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PageContainer>
    </>
  );
}