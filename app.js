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
const newStudentGradeSelect = document.querySelector("#new-student-grade");
const selectedStudentGradeSelect = document.querySelector("#selected-student-grade");
const trackerSkills = document.querySelector("#tracker-skills");
const trackerContent = setupForm;
const trackerEmpty = document.querySelector("#tracker-empty");
const showMasteredCheckbox = document.querySelector("#show-mastered");
const rosterError = document.querySelector("#roster-error");
const printDocument = document.querySelector("#print-document");
const studentLabelInput = document.querySelector("#student-label");
const selectionCount = document.querySelector("#selection-count");
const assessmentScopeNote = document.querySelector("#assessment-scope-note");
const standardsNotice = document.querySelector("#standards-notice");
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
let renderedStudentId = null;
let assessmentBuilding = false;
let activeAssessmentGrade = null;
let activeAssessmentStudentName = "";
let activeSpeechPlayback = null;
const assessmentSelection = new Set();

function addText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function currentGrade() {
  const student = selectedStudent();
  if (!standardsDocument || !student || !student.gradeId) return null;
  return standardsDocument.grades.find((grade) => grade.id === student.gradeId) || null;
}

function selectedSkills() {
  const grade = currentGrade();
  const student = selectedStudent();
  if (!grade || !student) return [];
  return grade.skills.filter(
    (skill) =>
      assessmentSelection.has(skill.id) &&
      (student.progress[skill.id] || "not started") !== "mastered",
  );
}

function updateSelectionCount() {
  const count = assessmentSelection.size;
  const grade = currentGrade();
  selectionCount.textContent = `${count} selected · ${8 - count} remaining`;
  assessmentScopeNote.textContent = !selectedStudent()
    ? "Select a student to choose assessment skills from their progress."
    : grade
      ? `Choose up to 8 ${grade.label} skills marked Not started or Needs work. Mastered skills cannot be selected.`
      : "Assign a grade to this student to show skills and build an assessment.";

  buildButton.disabled =
    assessmentBuilding ||
    !standardsDocument ||
    !selectedStudent() ||
    !grade ||
    count < 1 ||
    count > 8;
  studentNameInput.disabled = assessmentBuilding || !studentStorageAvailable;
  studentForm.querySelector('button[type="submit"]').disabled =
    assessmentBuilding || !standardsDocument || !studentStorageAvailable;
  newStudentGradeSelect.disabled = assessmentBuilding || !standardsDocument || !studentStorageAvailable;
  selectedStudentGradeSelect.disabled =
    assessmentBuilding || !selectedStudent() || !studentStorageAvailable;
  showMasteredCheckbox.disabled = assessmentBuilding;
  aiMode.disabled = assessmentBuilding;
  studentLabelInput.disabled = assessmentBuilding;
  studentRoster.querySelectorAll("button[data-student-id]").forEach((button) => {
    button.disabled = assessmentBuilding || !studentStorageAvailable;
  });
  trackerSkills.querySelectorAll("input[data-assessment-skill-id]").forEach((input) => {
    input.disabled = assessmentBuilding || input.dataset.assessmentDisabled === "true";
  });
  trackerSkills.querySelectorAll("button[data-status]").forEach((button) => {
    button.disabled = assessmentBuilding || !studentStorageAvailable;
  });
  buildButton.setAttribute("aria-busy", String(assessmentBuilding));
  if (!assessmentBuilding) {
    buildButton.querySelector("span").textContent =
      aiMode.checked ? "Generate AI check" : "Build sample check";
  }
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
  newStudentGradeSelect.disabled = true;
  selectedStudentGradeSelect.disabled = true;
  trackerSkills.querySelectorAll("button, input").forEach((button) => {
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
        (student.gradeId === undefined ||
          student.gradeId === null ||
          (typeof student.gradeId === "string" &&
            student.gradeId.length > 0 &&
            student.gradeId.length <= 20)) &&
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
  const grade = standardsDocument.grades.find((entry) => entry.id === student.gradeId);
  if (!grade) {
    addText(overview, "span", "progress-count", "Assign a grade to view skill counts");
    return;
  }
  const skills = grade.skills;
  const counts = progressStatuses.map((status) => ({
    ...status,
    count: skills.filter((skill) => (student.progress[skill.id] || "not started") === status.value).length,
  }));
  counts.forEach(({ label, className, count }) => {
    addText(overview, "span", `progress-count ${className}`, `${label}: ${count}`);
  });
}

function trackerReportSkills(student) {
  const grade = standardsDocument.grades.find((entry) => entry.id === student.gradeId);
  return grade
    ? grade.skills.map((skill) => ({
        ...skill,
        gradeLabel: grade.label,
        status: student.progress[skill.id] || "not started",
      }))
    : [];
}

function renderTrackerSkills() {
  const student = selectedStudent();
  trackerSkills.replaceChildren();
  if (!student || !standardsDocument) return;

  const grade = currentGrade();
  if (!grade) {
    addText(
      trackerSkills,
      "p",
      "tracker-skills-empty",
      "Assign a grade / level above to show this student's skills.",
    );
    updateSelectionCount();
    return;
  }

  let visibleSkillCount = 0;
  grade.skills.forEach((skill) => {
    const currentStatus = student.progress[skill.id] || "not started";
    if (currentStatus === "mastered" && !showMasteredCheckbox.checked) return;
    visibleSkillCount += 1;
    const card = document.createElement("article");
    card.className = "tracker-skill";
    const main = document.createElement("div");
    main.className = "tracker-skill-main";
    const assessmentChoice = document.createElement("label");
    assessmentChoice.className = "assessment-skill-choice";
    const assessmentCheckbox = document.createElement("input");
    assessmentCheckbox.type = "checkbox";
    assessmentCheckbox.checked = assessmentSelection.has(skill.id);
    assessmentCheckbox.dataset.assessmentSkillId = skill.id;
    assessmentCheckbox.dataset.assessmentDisabled = String(
      currentStatus === "mastered" || !studentStorageAvailable,
    );
    assessmentCheckbox.disabled =
      assessmentBuilding || assessmentCheckbox.dataset.assessmentDisabled === "true";
    assessmentCheckbox.setAttribute(
      "aria-label",
      `Include ${skill.code} ${skill.name} in the assessment`,
    );
    addText(assessmentChoice, "span", "", "Assess");
    assessmentChoice.prepend(assessmentCheckbox);
    const copy = document.createElement("div");
    copy.className = "tracker-skill-copy";
    addText(copy, "span", "tracker-skill-domain", `${grade.label} · ${skill.domain}`);
    addText(copy, "strong", "tracker-skill-name", skill.name);
    addText(copy, "span", "tracker-skill-code", skill.code);
    appendStandardDetails(copy, skill);
    main.append(assessmentChoice, copy);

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
    card.append(main, options);
    trackerSkills.append(card);
  });
  if (!visibleSkillCount) {
    addText(
      trackerSkills,
      "p",
      "tracker-skills-empty",
      "All skills in this view are mastered. Turn on “Show mastered skills” to review them.",
    );
  }
  updateSelectionCount();
}

function renderStudentTracker() {
  const student = selectedStudent();
  const currentStudentId = student ? student.id : null;
  if (currentStudentId !== renderedStudentId) assessmentSelection.clear();
  renderedStudentId = currentStudentId;
  renderStudentRoster();
  const canShowTracker = Boolean(student && standardsDocument);
  trackerEmpty.hidden = canShowTracker;
  trackerContent.hidden = !canShowTracker;
  if (!canShowTracker) {
    updateSelectionCount();
    return;
  }

  document.querySelector("#selected-student-name").textContent = student.name;
  selectedStudentGradeSelect.value = standardsDocument.grades.some(
    (grade) => grade.id === student.gradeId,
  )
    ? student.gradeId
    : "";
  renderProgressOverview(student);
  renderTrackerSkills();
}

function populateStudentGradeSelects() {
  [newStudentGradeSelect, selectedStudentGradeSelect].forEach((select) => {
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = select === newStudentGradeSelect
      ? "Choose a grade"
      : "Assign a grade";
    select.append(placeholder);
  });
  standardsDocument.grades.forEach((grade) => {
    [newStudentGradeSelect, selectedStudentGradeSelect].forEach((select) => {
      const option = document.createElement("option");
      option.value = grade.id;
      option.textContent = grade.label;
      select.append(option);
    });
  });
  newStudentGradeSelect.disabled = !studentStorageAvailable;
  selectedStudentGradeSelect.disabled = !studentStorageAvailable;
  studentForm.querySelector('button[type="submit"]').disabled = !studentStorageAvailable;
}

studentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  rosterError.hidden = true;
  const name = studentNameInput.value.trim();
  if (!name) {
    showRosterError("Enter a student name.");
    return;
  }
  const gradeId = newStudentGradeSelect.value;
  if (!standardsDocument?.grades.some((grade) => grade.id === gradeId)) {
    showRosterError("Choose a grade / level for this student.");
    newStudentGradeSelect.focus();
    return;
  }
  const id = window.crypto && typeof window.crypto.randomUUID === "function"
    ? window.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const nextData = {
    students: [...studentData.students, { id, name, gradeId, progress: {} }],
    selectedStudentId: id,
  };
  if (saveStudentData(nextData)) {
    studentNameInput.value = "";
    newStudentGradeSelect.value = "";
    renderStudentTracker();
  }
});

studentRoster.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-student-id]");
  if (!button || !studentStorageAvailable) return;
  const nextData = { ...studentData, selectedStudentId: button.dataset.studentId };
  if (saveStudentData(nextData)) renderStudentTracker();
});

selectedStudentGradeSelect.addEventListener("change", () => {
  const student = selectedStudent();
  if (!student || !studentStorageAvailable) return;
  const gradeId = selectedStudentGradeSelect.value || null;
  if (gradeId && !standardsDocument.grades.some((grade) => grade.id === gradeId)) {
    showRosterError("Choose a valid grade / level for this student.");
    return;
  }
  const nextStudent = { ...student, gradeId };
  const nextData = {
    ...studentData,
    students: studentData.students.map((entry) =>
      entry.id === student.id ? nextStudent : entry,
    ),
  };
  if (!saveStudentData(nextData)) return;
  assessmentSelection.clear();
  rosterError.hidden = true;
  errorMessage.hidden = true;
  renderStudentTracker();
});
showMasteredCheckbox.addEventListener("change", () => {
  renderTrackerSkills();
  updateSelectionCount();
});
trackerSkills.addEventListener("change", (event) => {
  const checkbox = event.target.closest("input[data-assessment-skill-id]");
  if (!checkbox || checkbox.disabled) return;
  if (checkbox.checked && assessmentSelection.size >= 8) {
    checkbox.checked = false;
    showSetupError("Choose no more than 8 skills for one check.");
    return;
  }
  if (checkbox.checked) {
    assessmentSelection.add(checkbox.dataset.assessmentSkillId);
  } else {
    assessmentSelection.delete(checkbox.dataset.assessmentSkillId);
  }
  errorMessage.hidden = true;
  updateSelectionCount();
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

  if (status.value === "mastered") assessmentSelection.delete(button.dataset.skillId);
  renderProgressOverview(nextStudent);
  renderTrackerSkills();
  updateSelectionCount();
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
  const grade = standardsDocument.grades.find((entry) => entry.id === student.gradeId);
  if (!grade) {
    showRosterError("Assign a grade / level before printing this student's progress report.");
    selectedStudentGradeSelect.focus();
    return;
  }
  rosterError.hidden = true;

  printDocument.replaceChildren();
  const skills = trackerReportSkills(student);
  const counts = progressStatuses.map((status) => ({
    ...status,
    count: skills.filter((skill) => skill.status === status.value).length,
  }));
  const date = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date());
  addPrintHeader(`${student.name} · Skill progress`, `${grade.label} · ${date}`);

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
    activeAssessmentStudentName ||
    "________________________";
  printDocument.replaceChildren();
  addPrintHeader("Math skill check", `${activeAssessmentGrade.label} · ${activeAssessment.length} questions`);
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
  assessmentBuilding = isBuilding;
  buildButton.querySelector("span").textContent = isBuilding
    ? (aiMode.checked ? "Generating…" : "Building…")
    : (aiMode.checked ? "Generate AI check" : "Build sample check");
  updateSelectionCount();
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

async function requestAssessment(skills, grade) {
  let response;
  try {
    response = await fetch("/api/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gradeId: grade.id,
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
  stopSpeechPlayback();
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
    const promptRow = document.createElement("div");
    promptRow.className = "problem-prompt-row";
    addText(promptRow, "p", "problem-prompt", item.prompt);
    const speakButton = document.createElement("button");
    speakButton.type = "button";
    speakButton.className = "speak-question-button";
    speakButton.textContent = "🔊 Listen";
    speakButton.setAttribute("aria-label", `Read question ${index + 1} aloud`);
    const speechStatus = document.createElement("p");
    speechStatus.className = "speech-status";
    speechStatus.setAttribute("role", "status");
    speechStatus.hidden = true;
    speakButton.addEventListener("click", () =>
      speakQuestion(speakButton, speechStatus, item.prompt, index + 1),
    );
    promptRow.append(speakButton);
    card.append(promptRow, speechStatus);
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
    `${activeAssessmentGrade.label} · ${items.length} questions · one per selected standard`;
}

function resetSpeechPlayback(playback, message = "") {
  if (playback.audio) {
    playback.audio.pause();
    playback.audio.removeAttribute("src");
    playback.audio.load();
  }
  if (playback.audioUrl) URL.revokeObjectURL(playback.audioUrl);
  playback.button.disabled = false;
  playback.button.textContent = "🔊 Listen";
  playback.button.setAttribute("aria-label", playback.ariaLabel);
  playback.status.textContent = message;
  playback.status.hidden = !message;
}

function stopSpeechPlayback(message = "") {
  const playback = activeSpeechPlayback;
  if (!playback) return;
  activeSpeechPlayback = null;
  playback.controller.abort();
  resetSpeechPlayback(playback, message);
}

function finishSpeechPlayback(playback, message = "") {
  if (activeSpeechPlayback !== playback) return;
  activeSpeechPlayback = null;
  resetSpeechPlayback(playback, message);
}

async function speakQuestion(button, status, text, questionNumber) {
  if (activeSpeechPlayback?.button === button) {
    stopSpeechPlayback();
    return;
  }
  stopSpeechPlayback();
  const playback = {
    button,
    status,
    ariaLabel: `Read question ${questionNumber} aloud`,
    controller: new AbortController(),
    audio: null,
    audioUrl: null,
  };
  activeSpeechPlayback = playback;
  button.textContent = "Cancel audio";
  button.setAttribute("aria-label", `Cancel audio for question ${questionNumber}`);
  status.hidden = true;

  try {
    const response = await fetch("/api/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: playback.controller.signal,
    });
    if (!response.ok) {
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error("The speech server returned an unreadable error response.");
      }
      throw new Error(payload.error || `Speech generation failed (HTTP ${response.status}).`);
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().startsWith("audio/")) {
      throw new Error("ElevenLabs did not return a playable audio file.");
    }
    const audioBlob = await response.blob();
    if (!audioBlob.size) throw new Error("ElevenLabs returned an empty audio file.");
    if (activeSpeechPlayback !== playback) return;

    playback.audioUrl = URL.createObjectURL(audioBlob);
    playback.audio = new Audio(playback.audioUrl);
    playback.audio.addEventListener("ended", () => finishSpeechPlayback(playback), { once: true });
    playback.audio.addEventListener(
      "error",
      () => finishSpeechPlayback(playback, "Audio playback failed. Check this browser’s audio settings."),
      { once: true },
    );
    button.textContent = "■ Stop";
    button.setAttribute("aria-label", `Stop reading question ${questionNumber}`);
    await playback.audio.play();
  } catch (error) {
    if (activeSpeechPlayback !== playback) return;
    const message =
      error instanceof Error && error.name === "TypeError"
        ? "Could not reach the speech server. Check that server.py is running and try again."
        : error instanceof Error
          ? error.message
          : "Could not generate or play the question audio.";
    finishSpeechPlayback(playback, message);
  }
}

window.addEventListener("pagehide", () => stopSpeechPlayback());

setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  if (!standardsDocument) {
    showSetupError("Standards are still loading. Please wait a moment and try again.");
    return;
  }
  const grade = currentGrade();
  if (!grade) {
    showSetupError("Choose one grade / level before building the check.");
    return;
  }
  const student = selectedStudent();
  if (!student) {
    showSetupError("Select a student before choosing assessment skills.");
    return;
  }
  const skills = selectedSkills();
  if (skills.length < 1 || skills.length > 8) {
    showSetupError("Check between 1 and 8 eligible skills before building the check.");
    return;
  }

  activeAssessmentGrade = grade;
  activeAssessmentStudentName = student.name;
  setBuilding(true);
  try {
    activeAssessment = aiMode.checked
      ? await requestAssessment(skills, grade)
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
  updateSelectionCount();
});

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

  const label = studentLabelInput.value.trim() || activeAssessmentStudentName;
  document.querySelector("#results-title").textContent = label
    ? `Results · ${label}`
    : "Skill check results";
  document.querySelector("#results-subtitle").textContent =
    `${activeAssessmentGrade.label} · ${responses.filter((entry) => entry.correct).length} of ${responses.length} answers matched the key`;
  resultsSection.hidden = false;
  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

assessmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  stopSpeechPlayback();
  renderResults();
});

document.querySelector("#edit-setup").addEventListener("click", () => {
  stopSpeechPlayback();
  assessmentSection.hidden = true;
  resultsSection.hidden = true;
  document.querySelector("#students").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelector("#new-check").addEventListener("click", () => {
  stopSpeechPlayback();
  assessmentSection.hidden = true;
  resultsSection.hidden = true;
  document.querySelector("#students").scrollIntoView({ behavior: "smooth", block: "start" });
});

async function loadStandards() {
  try {
    const response = await fetch("/standards.json");
    if (!response.ok) throw new Error(`Could not load standards (HTTP ${response.status}).`);
    standardsDocument = await response.json();
    standardsNotice.textContent =
      `${standardsDocument.framework}. ${standardsDocument.notice}`;
    populateStudentGradeSelects();
    renderStudentTracker();
  } catch (error) {
    trackerEmpty.textContent =
      "The Kentucky standards could not be loaded. Restart server.py and refresh this page.";
    trackerEmpty.hidden = false;
    trackerContent.hidden = true;
    standardsNotice.textContent = error.message;
    showRosterError("The standards list could not be loaded, so student grades cannot be assigned.");
    disableStudentControls();
  }
}

readStudentData();
renderStudentTracker();
loadStandards();
