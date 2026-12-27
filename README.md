# Intervention · Kentucky math skill checks

Intervention is a local teacher-guided assessment prototype based on the 2019 Kentucky Academic Standards for Mathematics. It includes all 231 listed K–8 standards and statements from the supplied PDF. High school remains a representative subset organized by conceptual category. In assessment setup, a teacher can filter the standards by a selected student's progress, then choose 1–8 skills for a check. Mastered skills are excluded for a selected student; without a student filter, all standards are available.

The student tracker lets a teacher add students and record each listed skill as **Not started**, **Needs work**, or **Mastered**. Names and skill statuses are saved in the current browser's local storage and do not sync to another browser or device. Assessment setup uses those statuses locally to filter skills; assessment generation sends only the selected grade and standards to the AI provider.

Mastered skills are hidden from the tracker by default; turn on **Show mastered skills** to review or change them. Use **Print student report** to print the selected student's progress for the currently selected grade filter, including a status chart and skill-by-skill summary. The report action remains visible even before a student is selected. After generating an assessment, select **Print assessment** (shown above and below the questions) to print the student worksheet with answer space. It uses the setup name or the selected tracker student's name, and shows a blank line if neither is available. In the browser print dialog, choose a printer or **Save as PDF**.

The **Lesson planner** page lets a teacher select a student and one skill marked **Not started** or **Needs work**, choose a lesson length, and generate an AI lesson plan with timed teaching steps, practice, a check for understanding, and support/extension ideas. After generating a plan, use its temporary AI chat to ask follow-up questions about adapting the lesson, explaining the skill, or planning examples. The chat resets when a new lesson is generated or the page is reloaded.

Each standard entry includes its code, source page and full statement. Built-in sample questions are available for two targets per grade; use AI generation to create questions for other standards. Check the supplied PDF before using the items to make instructional decisions. This quick check is not a formal evaluation or diagnosis. Answers are scored by normalized exact-match comparison and should be reviewed by a teacher.

## Run locally

Use Python 3.10 or newer. From this folder, run:

```powershell
python server.py
```

Open <http://127.0.0.1:8000>. Built-in sample questions work without an AI service for the targets that include them; other standards require AI-generated questions to build an assessment.

## Generate original questions with AI

The optional AI endpoint uses an OpenAI-compatible Chat Completions API. The API key remains on the server. In PowerShell, set it in the same terminal before starting the server:

```powershell
$env:OPENAI_API_KEY = "your-provider-key"
$env:OPENAI_MODEL = "your-model-name"
python server.py
```

`OPENAI_BASE_URL` defaults to `https://api.openai.com/v1`. To use a local OpenAI-compatible service such as Ollama, set its local URL; a key is not required for localhost:

```powershell
$env:OPENAI_BASE_URL = "http://127.0.0.1:11434/v1"
$env:OPENAI_MODEL = "qwen3:1.7b"
python server.py
```

Use a model tag exactly as shown by `ollama list`. Local model requests can take up to three minutes.

For assessment generation, the selected grade and standards (codes, domains, and learning-target names) are sent to the configured provider. For lesson plans and chat, the selected grade, standard text, progress status, lesson duration, generated lesson details, and chat messages are sent. Student names and assessment answers are not sent. Avoid including identifying information in chat. Use the built-in sample questions if you do not want to configure a provider.

## Tests

Run the unit tests with:

```powershell
python -m unittest
```
