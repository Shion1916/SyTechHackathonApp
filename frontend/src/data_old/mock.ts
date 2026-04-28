export const courses: Course[] = [
  { id: 1, code: "BSIT", name: "Bachelor of Science in Information Technology", yearLevel: 3, sections: 6 },
  { id: 2, code: "BSCS", name: "Bachelor of Science in Computer Science", yearLevel: 3, sections: 4 },
  { id: 3, code: "BSCE", name: "Bachelor of Science in Civil Engineering", yearLevel: 2, sections: 5 },
  { id: 4, code: "BSBA", name: "Bachelor of Science in Business Administration", yearLevel: 1, sections: 8 },
  { id: 5, code: "BSED", name: "Bachelor of Secondary Education", yearLevel: 4, sections: 3 },
];

export const subjects: Subject[] = [
  { id: 1, code: "ARTAPP", name: "Art Appreciation", units: 3, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40 },
  { id: 2, code: "SYSARCH2L", name: "System Integration & Architecture 2 LEC", units: 2, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40, group: "SYSARCH2" },
  { id: 3, code: "SYSARCH2LB", name: "System Integration & Architecture 2 LAB", units: 1, type: "lab", modality: "F2F", courseId: 1, enrollment: 40, group: "SYSARCH2" },
  { id: 4, code: "BASCMOBL", name: "Basic Mobile Computing LEC", units: 2, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40, group: "BASCMOB" },
  { id: 5, code: "BASCMOBLB", name: "Basic Mobile Computing LAB", units: 1, type: "lab", modality: "F2F", courseId: 1, enrollment: 40, group: "BASCMOB" },
  { id: 6, code: "NET2L", name: "Networking 2 LEC", units: 2, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40, group: "NET2" },
  { id: 7, code: "NET2LB", name: "Networking 2 LAB", units: 1, type: "lab", modality: "F2F", courseId: 1, enrollment: 40, group: "NET2" },
  { id: 8, code: "DMATH", name: "Discrete Mathematics", units: 3, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40 },
  { id: 9, code: "INFOMGTL", name: "Information Management LEC", units: 2, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40, group: "INFOMGT" },
  { id: 10, code: "INFOMGTLB", name: "Information Management LAB", units: 1, type: "lab", modality: "F2F", courseId: 1, enrollment: 40, group: "INFOMGT" },
  { id: 11, code: "IPTECH2L", name: "Integrative Programming 2 LEC", units: 2, type: "lecture", modality: "Asynchronous", courseId: 1, enrollment: 40, group: "IPTECH2" },
  { id: 12, code: "IPTECH2LB", name: "Integrative Programming 2 LAB", units: 1, type: "lab", modality: "F2F", courseId: 1, enrollment: 40, group: "IPTECH2" },
  { id: 13, code: "LEAD5", name: "Values Formation 5", units: 1.5, type: "lecture", modality: "F2F", courseId: 1, enrollment: 40 },
];

export const teachers: Teacher[] = [
  { id: 1, name: "Dr. Anya Sharma", maxUnits: 24, assignedUnits: 21, expertise: ["SYSARCH2", "IPTECH2"] },
  { id: 2, name: "Prof. Kenji Tanaka", maxUnits: 24, assignedUnits: 24, expertise: ["NET2", "INFOMGT"] },
  { id: 3, name: "Dr. Evelyn Reed", maxUnits: 18, assignedUnits: 12, expertise: ["BASCMOB", "DMATH"] },
  { id: 4, name: "Prof. Samuel Lee", maxUnits: 24, assignedUnits: 17, expertise: ["LEAD5", "ARTAPP"] },
  { id: 5, name: "Dr. Fatima Khan", maxUnits: 21, assignedUnits: 9, expertise: ["INFOMGT", "DMATH"] },
  { id: 6, name: "Prof. Marco Reyes", maxUnits: 24, assignedUnits: 22, expertise: ["IPTECH2", "SYSARCH2"] },
  { id: 7, name: "Dr. Hannah Cho", maxUnits: 18, assignedUnits: 25, expertise: ["NET2", "BASCMOB"] },
];

export const rooms: Room[] = [
  { id: 1, name: "Lab 301", capacity: 45, type: "lab", building: "Tech Bldg", floor: 3, equipment: ["PC", "Projector", "AC"] },
  { id: 2, name: "Lab 302", capacity: 40, type: "lab", building: "Tech Bldg", floor: 3, equipment: ["PC", "Projector"] },
  { id: 3, name: "Lab 401", capacity: 30, type: "lab", building: "Tech Bldg", floor: 4, equipment: ["PC", "Mac", "Projector"] },
  { id: 4, name: "Room 105", capacity: 50, type: "lecture", building: "Main Hall", floor: 1, equipment: ["Projector", "Whiteboard"] },
  { id: 5, name: "Room 210", capacity: 60, type: "lecture", building: "Main Hall", floor: 2, equipment: ["Projector", "AC"] },
  { id: 6, name: "Room 402", capacity: 45, type: "lecture", building: "Main Hall", floor: 4, equipment: ["Smartboard"] },
];

export const equipment = ["PC", "Mac", "Projector", "Smartboard", "Whiteboard", "AC"];

// Mocked solver output for BSIT 3rd Year — Section 1
export const schedule: ScheduledClass[] = [
  { id: 1, subjectCode: "SYSARCH2LB", subjectName: "Sys Arch 2 LAB", sectionLabel: "BSIT 3-1", teacher: "Dr. Anya Sharma", room: "Lab 301", day: 1, startHour: 8, duration: 3, colorIndex: 1, type: "lab" },
  { id: 2, subjectCode: "BASCMOBLB", subjectName: "Mobile Comp LAB", sectionLabel: "BSIT 3-1", teacher: "Dr. Evelyn Reed", room: "Lab 302", day: 1, startHour: 13, duration: 3, colorIndex: 2, type: "lab" },
  { id: 3, subjectCode: "NET2LB", subjectName: "Networking 2 LAB", sectionLabel: "BSIT 3-1", teacher: "Prof. Kenji Tanaka", room: "Lab 401", day: 2, startHour: 9, duration: 3, colorIndex: 3, type: "lab" },
  { id: 4, subjectCode: "INFOMGTLB", subjectName: "Info Mgmt LAB", sectionLabel: "BSIT 3-1", teacher: "Prof. Kenji Tanaka", room: "Lab 302", day: 2, startHour: 14, duration: 3, colorIndex: 4, type: "lab" },
  { id: 5, subjectCode: "IPTECH2LB", subjectName: "Integ. Prog 2 LAB", sectionLabel: "BSIT 3-1", teacher: "Prof. Marco Reyes", room: "Lab 301", day: 3, startHour: 10, duration: 3, colorIndex: 5, type: "lab" },
  { id: 6, subjectCode: "LEAD5", subjectName: "Values Formation 5", sectionLabel: "BSIT 3-1", teacher: "Prof. Samuel Lee", room: "Room 402", day: 4, startHour: 8, duration: 2, colorIndex: 6, type: "lecture" },

  // Section 2
  { id: 7, subjectCode: "SYSARCH2LB", subjectName: "Sys Arch 2 LAB", sectionLabel: "BSIT 3-2", teacher: "Prof. Marco Reyes", room: "Lab 302", day: 1, startHour: 9, duration: 3, colorIndex: 1, type: "lab" },
  { id: 8, subjectCode: "BASCMOBLB", subjectName: "Mobile Comp LAB", sectionLabel: "BSIT 3-2", teacher: "Dr. Hannah Cho", room: "Lab 301", day: 2, startHour: 13, duration: 3, colorIndex: 2, type: "lab" },
  { id: 9, subjectCode: "NET2LB", subjectName: "Networking 2 LAB", sectionLabel: "BSIT 3-2", teacher: "Dr. Hannah Cho", room: "Lab 302", day: 3, startHour: 8, duration: 3, colorIndex: 3, type: "lab" },
  { id: 10, subjectCode: "INFOMGTLB", subjectName: "Info Mgmt LAB", sectionLabel: "BSIT 3-2", teacher: "Dr. Fatima Khan", room: "Lab 401", day: 3, startHour: 14, duration: 3, colorIndex: 4, type: "lab" },
  { id: 11, subjectCode: "IPTECH2LB", subjectName: "Integ. Prog 2 LAB", sectionLabel: "BSIT 3-2", teacher: "Dr. Anya Sharma", room: "Lab 401", day: 4, startHour: 10, duration: 3, colorIndex: 5, type: "lab" },

  // A few floating PHY/MATH-style entries to fill the grid
  { id: 12, subjectCode: "DMATH", subjectName: "Discrete Math", sectionLabel: "BSCS 2-1", teacher: "Dr. Evelyn Reed", room: "Room 105", day: 5, startHour: 9, duration: 2, colorIndex: 7, type: "lecture" },
  { id: 13, subjectCode: "ARTAPP", subjectName: "Art Appreciation", sectionLabel: "BSED 1-2", teacher: "Prof. Samuel Lee", room: "Room 210", day: 5, startHour: 13, duration: 3, colorIndex: 6, type: "lecture" },
  { id: 14, subjectCode: "INFOMGTLB", subjectName: "Info Mgmt LAB", sectionLabel: "BSIT 3-3", teacher: "Dr. Fatima Khan", room: "Lab 301", day: 6, startHour: 9, duration: 3, colorIndex: 4, type: "lab" },
];

