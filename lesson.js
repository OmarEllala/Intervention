const studentSelect = document.querySelector("#lesson-student");
const skillSelect = document.querySelector("#lesson-skill");
const durationSelect = document.querySelector("#lesson-duration");
const lessonForm = document.querySelector("#lesson-form");
const lessonEmpty = document.querySelector("#lesson-empty");
const lessonContext = document.querySelector("#lesson-context");
const lessonError = document.querySelector("#lesson-error");
const generateButton = document.querySelector("#lesson-generate");
const lessonResult = document.querySelector("#lesson-result");
const lessonChat = document.querySelector("#lesson-chat");
const lessonChatMessages = document.querySelector("#lesson-chat-messages");
const lessonChatEmpty = document.querySelector("#lesson-chat-empty");
const lessonChatError = document.querySelector("#lesson-chat-error");
const lessonChatForm = document.querySelector("#lesson-chat-form");
const lessonChatInput = document.querySelector("#lesson-chat-input");
const lessonChatSend = document.querySelector("#lesson-chat-send");
const studentStorageKey = "beam.student-progress.v1";
const eligibleStatuses = new Set(["not started", "needs work"]);
const knownStatuses = new Set(["not started", "needs work", "mastered"]);
const maxChatHistoryMessages = 9;
const maxVisibleChatMessages = 20;
const statusLabels = {
  "not started": "Not started",
  "needs work": "Needs work",
};
let standardsDocument;
let studentData;
let eligibleSkills = [];
let currentLessonPlan;
let lessonChatHistory = [];

function addText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function showLessonError(message) {
  lessonError.textContent = message;
  lessonError.hidden = false;
}

function readStudentData() {
  const saved = localStorage.getItem(studentStorageKey);
  if (!saved) return { students: [], selectedStudentId: null };

  const parsed = JSON.parse(saved);
  const validStudents =
    parsed &&
    Array.isArray(parsed.students) &&
    parsed.students.every((student) =>
      student &&
      typeof student.id === "string" &&
      typeof student.name === "string" &&
      student.name.trim().length > 0 &&
      (student.gradeId === undefined ||
        student.gradeId === null ||
        (typeof student.gradeId === "string" &&
          student.gradeId.length > 0 &&
          student.gradeId.length <= 20)) &&
      student.progress &&
      typeof student.progress === "object" &&
      !Array.isArray(student.progress) &&
      Object.values(student.progress).every((status) => knownStatuses.has(status)),
    );
  const selectedStudentExists =
    parsed.selectedStudentId === null ||
    (typeof parsed.selectedStudentId === "string" &&
      parsed.students.some((student) => student.id === parsed.selectedStudentId));
  if (!validStudents || !selectedStudentExists) {
    throw new Error("Saved student data is invalid. Open the student tracker to review it.");
  }
  return parsed;
}

function selectedStudent() {
  return studentData.students.find((student) => student.id === studentSelect.value);
}

function setEmptyMessage(message, includeTrackerLink) {
  lessonEmpty.replaceChildren();
  addText(lessonEmpty, "span", "", message);
  if (includeTrackerLink) {
    const link = document.createElement("a");
    link.href = "index.html#students";
    link.textContent = "Open the student tracker";
    lessonEmpty.append(" ", link);
  }
  lessonEmpty.hidden = false;
}

function selectedSkill() {
  return eligibleSkills.find((skill) => skill.id === skillSelect.value);
}

function renderSkillContext() {
  const skill = selectedSkill();
  lessonContext.hidden = !skill;
  generateButton.disabled = !skill;
  if (!skill) return;

  document.querySelector("#lesson-standard-code").textContent = `${skill.gradeLabel} · ${skill.code}`;
  const statusElement = document.querySelector("#lesson-status");
  statusElement.textContent = statusLabels[skill.status];
  statusElement.className = `lesson-status-badge ${skill.status === "needs work" ? "needs-work" : "not-started"}`;
  document.querySelector("#lesson-skill-name").textContent = skill.name;
  document.querySelector("#lesson-standard-statement").textContent = skill.statement || skill.name;
}

function renderEligibleSkills() {
  const student = selectedStudent();
  skillSelect.replaceChildren();
  eligibleSkills = [];

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = student ? "Choose a skill" : "Choose a student first";
  skillSelect.append(placeholder);

  if (!student || !standardsDocument) {
    skillSelect.disabled = true;
    setEmptyMessage("Choose a student with skills marked Not started or Needs work.", !student);
    renderSkillContext();
    return;
  }

  const grade = standardsDocument.grades.find((entry) => entry.id === student.gradeId);
  if (!grade) {
    skillSelect.disabled = true;
    setEmptyMessage(
      `${student.name} needs an assigned grade before lesson skills can be shown.`,
      true,
    );
    renderSkillContext();
    return;
  }

  eligibleSkills = grade.skills
    .map((skill) => ({
      ...skill,
      gradeId: grade.id,
      gradeLabel: grade.label,
      status: student.progress[skill.id] || "not started",
    }))
    .filter((skill) => eligibleStatuses.has(skill.status));

  if (!eligibleSkills.length) {
    skillSelect.disabled = true;
    setEmptyMessage(
      `${student.name} has no skills marked Not started or Needs work. Update skill progress in the student tracker to plan a lesson.`,
      true,
    );
    renderSkillContext();
    return;
  }

  eligibleSkills.forEach((skill) => {
    const option = document.createElement("option");
    option.value = skill.id;
    option.textContent =
      `${skill.gradeLabel} · ${skill.code} · ${skill.name} · ${statusLabels[skill.status]}`;
    skillSelect.append(option);
  });
  skillSelect.disabled = false;
  lessonEmpty.hidden = true;
  renderSkillContext();
}

function renderStudents() {
  studentSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Choose a student";
  studentSelect.append(placeholder);
  studentData.students.forEach((student) => {
    const option = document.createElement("option");
    option.value = student.id;
    option.textContent = student.name;
    studentSelect.append(option);
  });

  const savedSelection = studentData.students.some(
    (student) => student.id === studentData.selectedStudentId,
  )
    ? studentData.selectedStudentId
    : studentData.students[0]?.id;
  studentSelect.value = savedSelection || "";
  studentSelect.disabled = !studentData.students.length;
  renderEligibleSkills();
}

function resetLessonChat() {
  lessonChatHistory = [];
  lessonChatMessages.replaceChildren(lessonChatEmpty);
  lessonChatError.hidden = true;
  lessonChatInput.value = "";
}

function appendLessonChatMessage(role, content) {
  lessonChatEmpty.remove();
  const message = document.createElement("article");
  message.className = `lesson-chat-message ${role}`;
  addText(message, "span", "lesson-chat-speaker", role === "user" ? "You" : "AI assistant");
  addText(message, "p", "", content);
  lessonChatMessages.append(message);
  while (lessonChatMessages.querySelectorAll(".lesson-chat-message").length > maxVisibleChatMessages) {
    lessonChatMessages.querySelector(".lesson-chat-message").remove();
  }
  lessonChatMessages.scrollTop = lessonChatMessages.scrollHeight;
  return message;
}

function showLessonChatError(message) {
  lessonChatError.textContent = message;
  lessonChatError.hidden = false;
}

function renderLessonPlan(plan, studentName) {
  if (
    !plan ||
    !Array.isArray(plan.materials) ||
    !Array.isArray(plan.lessonSteps) ||
    !plan.checkForUnderstanding
  ) {
    throw new Error("The lesson planner returned an incomplete plan. Please try again.");
  }

  document.querySelector("#plan-title").textContent = plan.title;
  document.querySelector("#plan-subtitle").textContent =
    `${studentName} · ${plan.grade} · ${plan.standardCode} · ${statusLabels[plan.status]} · ${plan.durationMinutes} minutes`;
  document.querySelector("#plan-objective").textContent = plan.objective;

  const materialsList = document.querySelector("#plan-materials");
  materialsList.replaceChildren();
  plan.materials.forEach((material) => addText(materialsList, "li", "", material));

  const stepsList = document.querySelector("#plan-steps");
  stepsList.replaceChildren();
  plan.lessonSteps.forEach((step, index) => {
    const card = document.createElement("article");
    card.className = "lesson-step";
    const heading = document.createElement("div");
    heading.className = "lesson-step-heading";
    addText(heading, "span", "lesson-step-number", `0${index + 1}`);
    addText(heading, "h3", "", step.phase);
    addText(heading, "span", "lesson-step-time", `${step.minutes} min`);
    card.append(heading);
    const actions = document.createElement("div");
    actions.className = "lesson-step-actions";
    const teacher = document.createElement("div");
    addText(teacher, "h4", "", "Teacher moves");
    addText(teacher, "p", "", step.teacherActions);
    const student = document.createElement("div");
    addText(student, "h4", "", "Student practice");
    addText(student, "p", "", step.studentActions);
    actions.append(teacher, student);
    card.append(actions);
    stepsList.append(card);
  });

  document.querySelector("#plan-check-prompt").textContent =
    plan.checkForUnderstanding.prompt;
  document.querySelector("#plan-check-evidence").textContent =
    plan.checkForUnderstanding.expectedEvidence;
  document.querySelector("#plan-check-next").textContent =
    plan.checkForUnderstanding.ifNotYet;
  document.querySelector("#plan-support").textContent = plan.support;
  document.querySelector("#plan-extension").textContent = plan.extension;
  currentLessonPlan = plan;
  resetLessonChat();
  lessonChat.hidden = false;
  lessonResult.hidden = false;
  lessonResult.scrollIntoView({ behavior: "smooth", block: "start" });
}

studentSelect.addEventListener("change", () => {
  lessonError.hidden = true;
  lessonResult.hidden = true;
  currentLessonPlan = null;
  resetLessonChat();
  renderEligibleSkills();
});
skillSelect.addEventListener("change", () => {
  lessonError.hidden = true;
  lessonResult.hidden = true;
  currentLessonPlan = null;
  resetLessonChat();
  renderSkillContext();
});
durationSelect.addEventListener("change", () => {
  lessonResult.hidden = true;
  currentLessonPlan = null;
  resetLessonChat();
});

lessonForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  lessonError.hidden = true;
  const student = selectedStudent();
  const skill = selectedSkill();
  if (!student || !skill) {
    showLessonError("Choose a student and an eligible skill before generating a lesson plan.");
    return;
  }

  generateButton.disabled = true;
  generateButton.setAttribute("aria-busy", "true");
  generateButton.querySelector("span").textContent = "Generating lesson plan…";
  studentSelect.disabled = true;
  skillSelect.disabled = true;
  durationSelect.disabled = true;
  lessonResult.hidden = true;
  lessonChat.hidden = true;
  currentLessonPlan = null;
  resetLessonChat();
  try {
    let response;
    try {
      response = await fetch("/api/lesson-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gradeId: skill.gradeId,
          standardId: skill.id,
          status: skill.status,
          durationMinutes: Number(durationSelect.value),
        }),
      });
    } catch {
      throw new Error("Could not reach the lesson-planning server. Check that server.py is running.");
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("The lesson-planning server returned an unreadable response.");
    }
    if (!response.ok) {
      throw new Error(payload.error || `Lesson plan generation failed (HTTP ${response.status}).`);
    }
    renderLessonPlan(payload.lessonPlan, student.name);
  } catch (error) {
    showLessonError(error.message);
    lessonError.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } finally {
    studentSelect.disabled = !studentData.students.length;
    skillSelect.disabled = !eligibleSkills.length;
    durationSelect.disabled = false;
    generateButton.disabled = !selectedSkill();
    generateButton.removeAttribute("aria-busy");
    generateButton.querySelector("span").textContent = "Generate lesson plan with AI";
  }
});

lessonChatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  lessonChatError.hidden = true;
  const skill = selectedSkill();
  const plan = currentLessonPlan;
  const question = lessonChatInput.value.trim();
  if (!skill || !plan || !question) {
    showLessonChatError("Generate a lesson and enter a question before chatting.");
    return;
  }

  const recentHistory = lessonChatHistory.slice(-8);
  if (recentHistory[0]?.role === "assistant") recentHistory.shift();
  const messages = [...recentHistory, { role: "user", content: question }];
  const questionBubble = appendLessonChatMessage("user", question);
  lessonChatInput.disabled = true;
  lessonChatSend.disabled = true;
  studentSelect.disabled = true;
  skillSelect.disabled = true;
  durationSelect.disabled = true;
  generateButton.disabled = true;
  lessonChatSend.setAttribute("aria-busy", "true");
  lessonChatSend.querySelector("span").textContent = "Thinking…";

  try {
    let response;
    try {
      response = await fetch("/api/lesson-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gradeId: skill.gradeId,
          standardId: skill.id,
          status: skill.status,
          durationMinutes: plan.durationMinutes,
          lessonContext: {
            title: plan.title,
            objective: plan.objective,
            lessonSteps: plan.lessonSteps,
          },
          messages,
        }),
      });
    } catch {
      throw new Error("Could not reach the lesson-planning server. Check that server.py is running.");
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("The lesson-planning server returned an unreadable chat reply.");
    }
    if (!response.ok) {
      throw new Error(payload.error || `Chat request failed (HTTP ${response.status}).`);
    }
    if (typeof payload.reply !== "string" || !payload.reply.trim()) {
      throw new Error("The AI returned an empty chat reply. Please try again.");
    }

    const reply = payload.reply.trim();
    appendLessonChatMessage("assistant", reply);
    lessonChatHistory = [...messages, { role: "assistant", content: reply }].slice(
      -maxChatHistoryMessages,
    );
    if (lessonChatHistory[0]?.role === "assistant") lessonChatHistory.shift();
    lessonChatInput.value = "";
  } catch (error) {
    questionBubble.remove();
    if (!lessonChatMessages.querySelector(".lesson-chat-message")) {
      lessonChatMessages.replaceChildren(lessonChatEmpty);
    }
    lessonChatInput.value = question;
    showLessonChatError(error.message);
  } finally {
    lessonChatInput.disabled = false;
    lessonChatSend.disabled = false;
    studentSelect.disabled = !studentData.students.length;
    skillSelect.disabled = !eligibleSkills.length;
    durationSelect.disabled = false;
    generateButton.disabled = !selectedSkill();
    lessonChatSend.removeAttribute("aria-busy");
    lessonChatSend.querySelector("span").textContent = "Ask AI";
    lessonChatInput.focus();
  }
});

async function loadLessonPlanner() {
  try {
    const response = await fetch("/standards.json");
    if (!response.ok) throw new Error(`Could not load Kentucky standards (HTTP ${response.status}).`);
    standardsDocument = await response.json();
    studentData = readStudentData();
    renderStudents();
  } catch (error) {
    studentSelect.disabled = true;
    skillSelect.disabled = true;
    generateButton.disabled = true;
    setEmptyMessage(error.message, false);
  }
}

window.addEventListener("storage", (event) => {
  if (event.key !== studentStorageKey && event.key !== null) return;
  try {
    studentData = readStudentData();
    renderStudents();
    lessonResult.hidden = true;
    lessonChat.hidden = true;
    currentLessonPlan = null;
    resetLessonChat();
  } catch (error) {
    studentSelect.disabled = true;
    skillSelect.disabled = true;
    generateButton.disabled = true;
    setEmptyMessage(error.message, false);
  }
});

loadLessonPlanner();
