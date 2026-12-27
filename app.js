const gradeSelect = document.querySelector("#grade");
const skillList = document.querySelector("#skill-list");
const setupForm = document.querySelector("#setup-form");
const assessmentForm = document.querySelector("#assessment-form");
const errorMessage = document.querySelector("#form-error");
const aiMode = document.querySelector("#ai-mode");
const buildButton = document.querySelector("#build-button");
const assessmentSection = document.querySelector("#assessment");
const resultsSection = document.querySelector("#results");
const studentForm = document.querySelector("#student-form");
const studentNameInput = document.querySelector("#student-name");
const studentRoster = document.querySelector("#student-roster");
const assessmentStudentSelect = document.querySelector("#assessment-student");
const trackerGradeSelect = document.querySelector("#tracker-grade");
const trackerSkills = document.querySelector("#tracker-skills");
const trackerContent = document.querySelector("#tracker-content");
const trackerEmpty = document.querySelector("#tracker-empty");
const showMasteredCheckbox = document.querySelector("#show-mastered");
const rosterError = document.querySelector("#roster-error");
const printDocument = document.querySelector("#print-document");
const studentLabelInput = document.querySelector("#student-label");
const trackerStorageKey = "beam.student-progress.v1";
const progressStatuses = [
  { value: "not started", label: "Not started", className: "not-started" },
  { value: "needs work", label: "Needs work", className: "needs-work" },
  { value: "mastered", label: "Mastered", className: "mastered" },
];
let standardsDocument;
let activeAssessment = [];
let studentData = { students: [], selectedStudentId: null };
let studentStorageAvailable = true;
let assessmentStudentId = null;
let assessmentStudentChoiceMade = false;

function addText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function currentGrade() {
  return standardsDocument.grades.find((grade) => grade.id === gradeSelect.value);
}

function selectedSkills() {
  const grade = currentGrade();
  const ids = new Set(
    [...skillList.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value),
  );
  return grade.skills.filter((skill) => ids.has(skill.id));
}

function updateSelectionCount() {
  const count = skillList.querySelectorAll('input[type="checkbox"]:checked').length;
  const available = skillList.querySelectorAll('input[type="checkbox"]').length;
  document.querySelector("#selection-count").textContent =
    `${count} selected · ${available} available · ${count} question${count === 1 ? "" : "s"}`;
}

function populateGrade(grade) {
  gradeSelect.replaceChildren();
  standardsDocument.grades.forEach((entry) => {
    const option = document.createElement("option");
    option.value = entry.id;
    option.textContent = entry.label;
    gradeSelect.append(option);
  });
  gradeSelect.value = grade ? grade.id : standardsDocument.grades[0].id;
  renderSkills();
}

function renderSkills() {
  const grade = currentGrade();
  skillList.replaceChildren();
  if (!grade) return;

  const student = selectedAssessmentStudent();
  const availableSkills = student
    ? grade.skills.filter((skill) => (student.progress[skill.id] || "not started") !== "mastered")
    : grade.skills;
  const filterNote = document.querySelector("#assessment-filter-note");
  if (student) {
    const notStarted = availableSkills.filter(
      (skill) => (student.progress[skill.id] || "not started") === "not started",
    ).length;
    const needsWork = availableSkills.length - notStarted;
    filterNote.textContent =
      `Showing ${notStarted} Not started and ${needsWork} Needs work skills for ${student.name}. Mastered skills are excluded.`;
  } else {
    filterNote.textContent =
      "Choose a student above to filter out mastered skills. Without a student filter, all standards are available.";
  }

  if (!availableSkills.length) {
    addText(
      skillList,
      "p",
      "skill-filter-empty",
      `${student.name} has no skills marked Not started or Needs work for ${grade.label}. Update their progress in the tracker or clear the student filter.`,
    );
    document.querySelector("#grade-note").textContent = `${grade.skills.length} standards listed for this grade.`;
    updateSelectionCount();
    return;
  }

  availableSkills.forEach((skill) => {
    const card = document.createElement("article");
    card.className = "skill-option";
    const label = document.createElement("label");
    label.className = "skill-select-label";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = skill.id;
    checkbox.addEventListener("change", updateSelectionCount);
    const copy = document.createElement("div");
    copy.className = "skill-copy";
    addText(copy, "span", "skill-domain", skill.domain);
    addText(copy, "strong", "skill-name", skill.name);
    addText(copy, "span", "skill-code", skill.code);
    if (student) {
      const status = progressStatuses.find(
        (entry) => entry.value === (student.progress[skill.id] || "not started"),
      );
      addText(copy, "span", `skill-progress-status ${status.className}`, status.label);
    }
    label.append(checkbox, copy);
    card.append(label);
    appendStandardDetails(card, skill);
    skillList.append(card);
  });

  document.querySelector("#grade-note").textContent =
    grade.id === "HS"
      ? "High-school standards are grouped by conceptual category in the source."
      : `${grade.skills.length} standards listed for this grade.`;
  updateSelectionCount();
}

function appendStandardDetails(parent, skill) {
  if (!skill.statement) return;
  const details = document.createElement("details");
  details.className = "standard-details";
  addText(details, "summary", "", "View full standard text");
  addText(details, "p", "standard-statement", skill.statement);
  if (skill.sourcePage) {
    addText(details, "span", "standard-source", `2019 Kentucky standards PDF · page ${skill.sourcePage}`);
  }
  parent.append(details);
}

function showRosterError(message) {
  rosterError.textContent = message;
  rosterError.hidden = false;
}

function disableStudentControls() {
  studentForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = true;
  });
  trackerGradeSelect.disabled = true;
  trackerSkills.querySelectorAll("button").forEach((button) => {
    button.disabled = true;
  });
}

function readStudentData() {
  try {
    const saved = localStorage.getItem(trackerStorageKey);
    if (!saved) return;
    const parsed = JSON.parse(saved);
    const validStatuses = new Set(progressStatuses.map((status) => status.value));
    const studentsValid =
      parsed &&
      Array.isArray(parsed.students) &&
      parsed.students.every((student) =>
        student &&
        typeof student.id === "string" &&
        student.id.length > 0 &&
        typeof student.name === "string" &&
        student.name.trim().length > 0 &&
        student.name.length <= 80 &&
        student.progress &&
        typeof student.progress === "object" &&
        !Array.isArray(student.progress) &&
        Object.values(student.progress).every((status) => validStatuses.has(status)),
      );
    const selectedExists =
      parsed.selectedStudentId === null ||
      (typeof parsed.selectedStudentId === "string" &&
        parsed.students.some((student) => student.id === parsed.selectedStudentId));
    if (!studentsValid || !selectedExists) {
      throw new Error("Saved student data is invalid.");
    }
    studentData = parsed;
  } catch {
    studentStorageAvailable = false;
    showRosterError(
      "Student storage could not be read. Tracker edits are disabled to protect saved data.",
    );
    disableStudentControls();
  }
}

function saveStudentData(nextData) {
  if (!studentStorageAvailable) return false;
  try {
    localStorage.setItem(trackerStorageKey, JSON.stringify(nextData));
    studentData = nextData;
    return true;
  } catch {
    studentStorageAvailable = false;
    showRosterError(
      "Student data could not be saved in this browser. Tracker edits are now disabled.",
    );
    disableStudentControls();
    return false;
  }
}

function selectedStudent() {
  return studentData.students.find((student) => student.id === studentData.selectedStudentId);
}

function selectedAssessmentStudent() {
  return studentData.students.find((student) => student.id === assessmentStudentId);
}

function renderAssessmentStudentOptions() {
  const preferredId = assessmentStudentChoiceMade
    ? assessmentStudentId
    : studentData.selectedStudentId;
  assessmentStudentId = studentData.students.some((student) => student.id === preferredId)
    ? preferredId
    : null;

  assessmentStudentSelect.replaceChildren();
  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "All standards (no student filter)";
  assessmentStudentSelect.append(allOption);
  studentData.students.forEach((student) => {
    const option = document.createElement("option");
    option.value = student.id;
    option.textContent = student.name;
    assessmentStudentSelect.append(option);
  });
  assessmentStudentSelect.value = assessmentStudentId || "";
}

function renderStudentRoster() {
  studentRoster.replaceChildren();
  if (!studentData.students.length) {
    addText(studentRoster, "li", "roster-empty", "No students added yet.");
    return;
  }
  studentData.students.forEach((student) => {
    const listItem = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = student.name;
    button.dataset.studentId = student.id;
    button.setAttribute("aria-pressed", String(student.id === studentData.selectedStudentId));
    button.disabled = !studentStorageAvailable;
    listItem.append(button);
    studentRoster.append(listItem);
  });
}

function allStandards() {
  return standardsDocument
    ? standardsDocument.grades.flatMap((grade) => grade.skills)
    : [];
}

function renderProgressOverview(student) {
  const overview = document.querySelector("#progress-overview");
  overview.replaceChildren();
  const skills = allStandards();
  const counts = progressStatuses.map((status) => ({
    ...status,
    count: skills.filter((skill) => (student.progress[skill.id] || "not started") === status.value).length,
  }));
  counts.forEach(({ label, className, count }) => {
    addText(overview, "span", `progress-count ${className}`, `${label}: ${count}`);
  });
}

function trackerReportSkills(student) {
  const selectedGrade = trackerGradeSelect.value;
  return standardsDocument.grades
    .filter((grade) => selectedGrade === "all" || grade.id === selectedGrade)
    .flatMap((grade) =>
      grade.skills.map((skill) => ({
        ...skill,
        gradeLabel: grade.label,
        status: student.progress[skill.id] || "not started",
      })),
    );
}

function renderTrackerSkills() {
  const student = selectedStudent();
  trackerSkills.replaceChildren();
  if (!student || !standardsDocument) return;

  const gradeId = trackerGradeSelect.value;
  const grades = standardsDocument.grades.filter((grade) => gradeId === "all" || grade.id === gradeId);
  let visibleSkillCount = 0;
  grades.forEach((grade) => {
    grade.skills.forEach((skill) => {
      const currentStatus = student.progress[skill.id] || "not started";
      if (currentStatus === "mastered" && !showMasteredCheckbox.checked) return;
      visibleSkillCount += 1;
      const card = document.createElement("article");
      card.className = "tracker-skill";
      const copy = document.createElement("div");
      copy.className = "tracker-skill-copy";
      addText(copy, "span", "tracker-skill-domain", `${grade.label} · ${skill.domain}`);
      addText(copy, "strong", "tracker-skill-name", skill.name);
      addText(copy, "span", "tracker-skill-code", skill.code);
      appendStandardDetails(copy, skill);

      const options = document.createElement("div");
      options.className = "status-options";
      options.setAttribute("role", "group");
      options.setAttribute("aria-label", `Progress for ${skill.code}`);
      progressStatuses.forEach((status) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `status-choice ${status.className}`;
        button.textContent = status.label;
        button.dataset.skillId = skill.id;
        button.dataset.status = status.value;
        button.setAttribute("aria-pressed", String(status.value === currentStatus));
        button.disabled = !studentStorageAvailable;
        options.append(button);
      });
      card.append(copy, options);
      trackerSkills.append(card);
    });
  });
  if (!visibleSkillCount) {
    addText(
      trackerSkills,
      "p",
      "tracker-skills-empty",
      "All skills in this view are mastered. Turn on “Show mastered skills” to review them.",
    );
  }
}

function renderStudentTracker() {
  renderStudentRoster();
  renderAssessmentStudentOptions();
  if (standardsDocument) renderSkills();
  const student = selectedStudent();
  const canShowTracker = Boolean(student && standardsDocument);
  trackerEmpty.hidden = canShowTracker;
  trackerContent.hidden = !canShowTracker;
  if (!canShowTracker) return;

  document.querySelector("#selected-student-name").textContent = student.name;
  renderProgressOverview(student);
  renderTrackerSkills();
}

function populateTrackerGrades() {
  trackerGradeSelect.replaceChildren();
  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "All grades";
  trackerGradeSelect.append(allOption);
  standardsDocument.grades.forEach((grade) => {
    const option = document.createElement("option");
    option.value = grade.id;
    option.textContent = grade.label;
    trackerGradeSelect.append(option);
  });
  trackerGradeSelect.value = standardsDocument.grades[0].id;
}

studentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  rosterError.hidden = true;
  const name = studentNameInput.value.trim();
  if (!name) {
    showRosterError("Enter a student name.");
    return;
  }
  const id = window.crypto && typeof window.crypto.randomUUID === "function"
    ? window.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const nextData = {
    students: [...studentData.students, { id, name, progress: {} }],
    selectedStudentId: id,
  };
  if (saveStudentData(nextData)) {
    studentNameInput.value = "";
    renderStudentTracker();
  }
});

studentRoster.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-student-id]");
  if (!button || !studentStorageAvailable) return;
  const nextData = { ...studentData, selectedStudentId: button.dataset.studentId };
  if (saveStudentData(nextData)) renderStudentTracker();
});

trackerGradeSelect.addEventListener("change", renderTrackerSkills);
showMasteredCheckbox.addEventListener("change", renderTrackerSkills);
assessmentStudentSelect.addEventListener("change", () => {
  assessmentStudentId = assessmentStudentSelect.value || null;
  assessmentStudentChoiceMade = true;
  if (assessmentStudentId && studentData.selectedStudentId !== assessmentStudentId) {
    const nextData = { ...studentData, selectedStudentId: assessmentStudentId };
    if (saveStudentData(nextData)) {
      renderStudentTracker();
      return;
    }
  }
  renderSkills();
});

trackerSkills.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-skill-id][data-status]");
  const student = selectedStudent();
  if (!button || !student || !studentStorageAvailable) return;
  const status = progressStatuses.find((entry) => entry.value === button.dataset.status);
  if (!status || !allStandards().some((skill) => skill.id === button.dataset.skillId)) return;

  const nextStudent = {
    ...student,
    progress: { ...student.progress, [button.dataset.skillId]: status.value },
  };
  const nextData = {
    ...studentData,
    students: studentData.students.map((entry) =>
      entry.id === student.id ? nextStudent : entry,
    ),
  };
  if (!saveStudentData(nextData)) return;

  renderProgressOverview(nextStudent);
  renderTrackerSkills();
  renderSkills();
});

function addPrintHeader(title, subtitle) {
  const header = document.createElement("header");
  header.className = "print-header";
  addText(header, "span", "print-brand", "INTERVENTION · KENTUCKY MATH");
  addText(header, "h1", "", title);
  addText(header, "p", "print-subtitle", subtitle);
  printDocument.append(header);
}

function openPrintDocument() {
  printDocument.hidden = false;
  window.print();
  printDocument.hidden = true;
}

document.querySelector("#print-student-report").addEventListener("click", () => {
  const student = selectedStudent();
  if (!standardsDocument) {
    showRosterError("Student standards are still loading. Please wait and try again.");
    return;
  }
  if (!student) {
    showRosterError("Add a student and select them before printing a progress report.");
    studentNameInput.focus();
    return;
  }
  rosterError.hidden = true;

  printDocument.replaceChildren();
  const skills = trackerReportSkills(student);
  const counts = progressStatuses.map((status) => ({
    ...status,
    count: skills.filter((skill) => skill.status === status.value).length,
  }));
  const scope = trackerGradeSelect.value === "all"
    ? "All grades"
    : standardsDocument.grades.find((grade) => grade.id === trackerGradeSelect.value).label;
  const date = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date());
  addPrintHeader(`${student.name} · Skill progress`, `${scope} · ${date}`);

  const overview = document.createElement("section");
  overview.className = "print-overview";
  addText(overview, "h2", "", "Progress at a glance");
  const bar = document.createElement("div");
  bar.className = "print-progress-bar";
  bar.setAttribute("aria-label", "Proportion of skills by progress status");
  counts.forEach(({ label, className, count }) => {
    const segment = document.createElement("span");
    segment.className = `print-progress-segment ${className}`;
    segment.style.width = `${skills.length ? (count / skills.length) * 100 : 0}%`;
    segment.setAttribute("aria-label", `${label}: ${count}`);
    bar.append(segment);
  });
  overview.append(bar);
  const stats = document.createElement("div");
  stats.className = "print-stat-grid";
  counts.forEach(({ label, className, count }) => {
    const stat = document.createElement("div");
    stat.className = `print-stat ${className}`;
    addText(stat, "strong", "", String(count));
    addText(stat, "span", "", label);
    stats.append(stat);
  });
  overview.append(stats);
  printDocument.append(overview);

  const list = document.createElement("section");
  list.className = "print-skill-list";
  addText(list, "h2", "", "Skill-by-skill progress");
  skills.forEach((skill) => {
    const status = progressStatuses.find((entry) => entry.value === skill.status);
    const row = document.createElement("article");
    row.className = "print-skill-row";
    const copy = document.createElement("div");
    addText(copy, "span", "print-skill-meta", `${skill.gradeLabel} · ${skill.code} · ${skill.domain}`);
    addText(copy, "strong", "", skill.name);
    addText(row, "span", `print-status ${status.className}`, status.label);
    row.prepend(copy);
    list.append(row);
  });
  printDocument.append(list);
  openPrintDocument();
});

function printAssessment() {
  const studentName =
    studentLabelInput.value.trim() ||
    selectedAssessmentStudent()?.name ||
    "________________________";
  printDocument.replaceChildren();
  addPrintHeader("Math skill check", `${currentGrade().label} · ${activeAssessment.length} questions`);
  addText(printDocument, "p", "print-student-name", `Student: ${studentName}`);
  activeAssessment.forEach((item, index) => {
    const question = document.createElement("article");
    question.className = "print-question";
    addText(question, "span", "print-skill-meta", `QUESTION ${index + 1} · ${item.standardCode}`);
    addText(question, "h2", "", item.skillName);
    addText(question, "p", "print-question-prompt", item.prompt);
    addText(question, "span", "print-work-label", "Show your work and answer");
    const workLines = document.createElement("div");
    workLines.className = "print-work-lines";
    question.append(workLines);
    printDocument.append(question);
  });
  openPrintDocument();
}

document.querySelectorAll(".print-assessment-button").forEach((button) => {
  button.addEventListener("click", printAssessment);
});

function showSetupError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  errorMessage.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function setBuilding(isBuilding) {
  buildButton.disabled = isBuilding;
  buildButton.setAttribute("aria-busy", String(isBuilding));
  buildButton.querySelector("span").textContent = isBuilding
    ? (aiMode.checked ? "Generating…" : "Building…")
    : (aiMode.checked ? "Generate AI check" : "Build sample check");
}

function sampleAssessment(skills) {
  const missingSamples = skills.filter((skill) => !skill.sample);
  if (missingSamples.length) {
    const codes = missingSamples.map((skill) => skill.code).join(", ");
    throw new Error(
      `Built-in questions are not available for ${codes}. Enable AI generation to create questions for these standards.`,
    );
  }
  return skills.map((skill) => ({
    standardId: skill.id,
    standardCode: skill.code,
    skillName: skill.name,
    domain: skill.domain,
    prompt: skill.sample.prompt,
    answer: skill.sample.answer,
    steps: skill.sample.steps,
    practice: skill.practice,
  }));
}

async function requestAssessment(skills) {
  let response;
  try {
    response = await fetch("/api/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gradeId: currentGrade().id,
        standardIds: skills.map((skill) => skill.id),
      }),
    });
  } catch {
    throw new Error("Could not reach the assessment server. Check that server.py is running and try again.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The assessment server returned an unreadable response. Please try again.");
  }
  if (!response.ok) {
    throw new Error(payload.error || `Assessment generation failed (HTTP ${response.status}).`);
  }
  if (!Array.isArray(payload.items) || payload.items.length !== skills.length) {
    throw new Error("The generated assessment did not include one question for every selected skill.");
  }
  return payload.items;
}

function renderAssessment(items) {
  const questionList = document.querySelector("#question-list");
  questionList.replaceChildren();
  items.forEach((item, index) => {
    const card = document.createElement("article");
    card.className = "problem-card";
    const top = document.createElement("div");
    top.className = "problem-top";
    addText(top, "span", "problem-tag", `${item.standardCode} · ${item.domain}`);
    addText(top, "span", "difficulty", `Question ${index + 1}`);
    card.append(top);
    addText(card, "h3", "question-skill", item.skillName);
    addText(card, "p", "problem-prompt", item.prompt);
    const answerLabel = document.createElement("label");
    answerLabel.className = "field answer-field";
    const answerInputId = `answer-${index}`;
    const answerLabelText = document.createElement("span");
    answerLabelText.className = "field-label";
    answerLabelText.textContent = "Your answer";
    const answerInput = document.createElement("input");
    answerInput.id = answerInputId;
    answerInput.name = `answer-${index}`;
    answerInput.type = "text";
    answerInput.maxLength = 500;
    answerInput.autocomplete = "off";
    answerInput.placeholder = "Show your answer";
    answerLabel.append(answerLabelText, answerInput);
    card.append(answerLabel);
    questionList.append(card);
  });
  document.querySelector("#assessment-title").textContent = "Show what you know";
  document.querySelector("#assessment-subtitle").textContent =
    `${currentGrade().label} · ${items.length} questions · one per selected standard`;
}

setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  if (!standardsDocument) {
    showSetupError("Standards are still loading. Please wait a moment and try again.");
    return;
  }
  const skills = selectedSkills();
  if (skills.length < 1 || skills.length > 8) {
    showSetupError("Select between 1 and 8 standards before building the check.");
    return;
  }

  setBuilding(true);
  try {
    activeAssessment = aiMode.checked
      ? await requestAssessment(skills)
      : sampleAssessment(skills);
    renderAssessment(activeAssessment);
    document.querySelector("#results").hidden = true;
    assessmentSection.hidden = false;
    assessmentSection.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showSetupError(error.message);
  } finally {
    setBuilding(false);
  }
});

aiMode.addEventListener("change", () => {
  buildButton.querySelector("span").textContent =
    aiMode.checked ? "Generate AI check" : "Build sample check";
});

gradeSelect.addEventListener("change", renderSkills);

function normalizeAnswer(value) {
  return value
    .toLocaleLowerCase()
    .replace(/[$,\s]/g, "")
    .replace(/[.!?;:]$/, "");
}

function renderResults() {
  const responses = activeAssessment.map((item, index) => {
    const value = document.querySelector(`#answer-${index}`).value.trim();
    return {
      item,
      response: value,
      correct: Boolean(value) && normalizeAnswer(value) === normalizeAnswer(item.answer),
    };
  });
  const summaryGrid = document.querySelector("#summary-grid");
  const detailList = document.querySelector("#result-details");
  summaryGrid.replaceChildren();
  detailList.replaceChildren();

  responses.forEach(({ item, response, correct }) => {
    const summary = document.createElement("article");
    summary.className = `summary-card ${correct ? "is-correct" : "needs-review"}`;
    addText(summary, "span", "summary-code", item.standardCode);
    addText(summary, "strong", "summary-skill", item.skillName);
    addText(summary, "span", "summary-status", correct ? "Correct on this check" : "Review this skill");
    summaryGrid.append(summary);

    const detail = document.createElement("article");
    detail.className = "detail-card";
    const heading = document.createElement("div");
    heading.className = "detail-heading";
    addText(heading, "span", "problem-tag", item.standardCode);
    addText(heading, "span", `answer-status ${correct ? "is-correct" : "needs-review"}`, correct ? "Correct" : "Needs review");
    detail.append(heading);
    addText(detail, "h3", "question-skill", item.skillName);
    addText(detail, "p", "detail-prompt", item.prompt);
    addText(detail, "span", "field-label", "Student response");
    addText(detail, "p", "student-response", response || "No response");
    addText(detail, "span", "field-label", "Answer key");
    addText(detail, "p", "answer-key", item.answer);

    const solution = document.createElement("details");
    solution.className = "solution-details";
    addText(solution, "summary", "", "View worked solution");
    const steps = document.createElement("ol");
    item.steps.forEach((step) => addText(steps, "li", "", step));
    solution.append(steps);
    detail.append(solution);
    addText(detail, "div", correct ? "next-step on-track" : "next-step", correct
      ? "Next step: try a new problem that applies this skill in a different context."
      : `Practice suggestion: ${item.practice}`);
    detailList.append(detail);
  });

  const label = studentLabelInput.value.trim() || selectedAssessmentStudent()?.name;
  document.querySelector("#results-title").textContent = label
    ? `Results · ${label}`
    : "Skill check results";
  document.querySelector("#results-subtitle").textContent =
    `${currentGrade().label} · ${responses.filter((entry) => entry.correct).length} of ${responses.length} answers matched the key`;
  resultsSection.hidden = false;
  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

assessmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  renderResults();
});

document.querySelector("#edit-setup").addEventListener("click", () => {
  assessmentSection.hidden = true;
  resultsSection.hidden = true;
  document.querySelector("#setup").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelector("#new-check").addEventListener("click", () => {
  assessmentSection.hidden = true;
  resultsSection.hidden = true;
  document.querySelector("#setup").scrollIntoView({ behavior: "smooth", block: "start" });
});

async function loadStandards() {
  try {
    const response = await fetch("/standards.json");
    if (!response.ok) throw new Error(`Could not load standards (HTTP ${response.status}).`);
    standardsDocument = await response.json();
    document.querySelector("#standards-notice").textContent =
      `${standardsDocument.framework}. ${standardsDocument.notice}`;
    populateGrade();
    populateTrackerGrades();
    renderStudentTracker();
  } catch (error) {
    skillList.replaceChildren();
    addText(skillList, "p", "form-error", error.message);
    showSetupError("The standards list could not be loaded. Restart server.py and refresh this page.");
  }
}

readStudentData();
renderStudentTracker();
loadStandards();
