"use strict";

const sections = [
  { title: "Спина", examTopic: "torso", ranges: [[1, 13]] },
  { title: "Грудь и диафрагма", examTopic: "torso", ranges: [[14, 33]] },
  { title: "Живот", examTopic: "abdomen", ranges: [[34, 60]] },
  { title: "Голова", examTopic: "head-neck", ranges: [[61, 71], [100, 100]] },
  { title: "Шея", examTopic: "head-neck", ranges: [[72, 99], [101, 101]] },
  { title: "Верхняя конечность", examTopic: "upper-limb", ranges: [[102, 153]] },
  { title: "Нижняя конечность", examTopic: "lower-limb", ranges: [[154, 188]] },
];

const examTopics = ["lower-limb", "upper-limb", "head-neck", "torso", "abdomen"];
const questionsPerTopic = 4;
const examTimeMs = 20 * 60 * 1000;
const byId = (id) => document.getElementById(id);
const sectionContains = (section, id) => section.ranges.some(([first, last]) => id >= first && id <= last);
const questionSection = new Map(QUESTIONS.map((question) => [
  question.id, sections.findIndex((section) => sectionContains(section, question.id)),
]));
const lastQuestion = QUESTIONS.at(-1).id;
const statsKey = "myology-trainer-progress-v1";
const settingsKey = "myology-trainer-settings-v1";
const plural = new Intl.PluralRules("ru");
const questionWord = (count) => ({ one: "вопрос", few: "вопроса", many: "вопросов" })[plural.select(count)];
const percent = (right, total) => total ? Math.round(right / total * 100) : null;
const formatPercent = (value) => value === null ? "—" : `${value}%`;
const reviewButtons = document.querySelectorAll("[data-review]");
let session;
let countdown;
let wrongInSession = [];

function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? {};
  } catch {
    return {};
  }
}

function saveStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    document.querySelector(".storage-note").textContent = "Браузер блокирует сохранение. Прогресс доступен до закрытия страницы.";
  }
}

const saved = readStorage(settingsKey);
const storedProgress = readStorage(statsKey);
const progress = {
  total: Number.isSafeInteger(storedProgress.total) ? storedProgress.total : 0,
  right: Number.isSafeInteger(storedProgress.right) ? storedProgress.right : 0,
  mistakes: new Set(Array.isArray(storedProgress.mistakes)
    ? storedProgress.mistakes.filter((id) => questionSection.has(id)) : []),
};

const sectionInputs = sections.map((section, index) => {
  const label = document.createElement("label");
  label.className = "topic";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = Array.isArray(saved.sections) ? saved.sections.includes(index) : true;
  const title = document.createElement("span");
  title.textContent = section.title;
  const numbers = document.createElement("small");
  numbers.textContent = "№ " + section.ranges.map(([first, last]) => first === last ? first : `${first}–${last}`).join(", ");
  title.append(numbers);
  label.append(input, title);
  byId("sections").append(label);
  return input;
});

for (const [id, fallback] of [["from", 1], ["to", lastQuestion]]) {
  byId(id).max = String(lastQuestion);
  byId(id).value = String(saved[id] ?? fallback);
}
for (const [id, fallback] of [["shuffle-questions", false], ["shuffle-options", true], ["show-hint", false]]) {
  byId(id).checked = saved[id] ?? fallback;
}
byId("bank-size").textContent = `${QUESTIONS.length} ${questionWord(QUESTIONS.length)}`;

function preferences() {
  return {
    from: byId("from").valueAsNumber,
    to: byId("to").valueAsNumber,
    sections: sectionInputs.flatMap((input, index) => input.checked ? [index] : []),
    "shuffle-questions": byId("shuffle-questions").checked,
    "shuffle-options": byId("shuffle-options").checked,
    "show-hint": byId("show-hint").checked,
  };
}

function validRange({ from, to }) {
  return Number.isInteger(from) && Number.isInteger(to) && from >= 1 && from <= to && to <= lastQuestion;
}

function selectedQuestions(settings) {
  if (!validRange(settings)) return [];
  return QUESTIONS.filter(({ id }) =>
    id >= settings.from && id <= settings.to && settings.sections.includes(questionSection.get(id)));
}

function renderSettings() {
  const settings = preferences();
  const valid = validRange(settings);
  const error = byId("range-error");
  error.hidden = valid;
  error.textContent = valid ? "" : `Укажи диапазон от 1 до ${lastQuestion}, где «От» не больше «До».`;
  const count = selectedQuestions(settings).length;
  byId("start").disabled = count === 0;
  byId("available").textContent = count ? `В тесте ${count} ${questionWord(count)}` : "В выборке нет вопросов";
  byId("toggle-sections").textContent = sectionInputs.every((input) => input.checked) ? "Снять выбор" : "Выбрать все";
  if (valid) saveStorage(settingsKey, settings);
}

function renderProgress() {
  const accuracy = percent(progress.right, progress.total);
  byId("global-accuracy").textContent = formatPercent(accuracy);
  byId("global-meter").style.width = `${accuracy ?? 0}%`;
  byId("total-attempts").textContent = progress.total;
  byId("right-attempts").textContent = progress.right;
  byId("mistakes-total").textContent = progress.mistakes.size;
  byId("nav-count").textContent = progress.mistakes.size;
  for (const button of reviewButtons) button.disabled = progress.mistakes.size === 0;
}

function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function startExam() {
  const questions = examTopics.flatMap((topic) => {
    const pool = QUESTIONS.filter(({ id }) => sections[questionSection.get(id)]?.examTopic === topic);
    return shuffled(pool).slice(0, questionsPerTopic);
  });
  start(questions, "Пробный вариант", examTimeMs);
}

function show(view) {
  if (view !== "quiz") clearInterval(countdown);
  for (const id of ["setup", "quiz", "results"]) byId(id).hidden = id !== view;
  window.scrollTo(0, 0);
}

function start(questions, mode, timeLimitMs = 0) {
  if (!questions.length) return;
  clearInterval(countdown);
  const settings = preferences();
  const ordered = settings["shuffle-questions"] ? shuffled(questions) : questions;
  session = {
    entries: ordered.map((question) => {
      const options = question.options.map((text, index) => ({ text, index }));
      return { question, options: settings["shuffle-options"] ? shuffled(options) : options };
    }),
    hint: settings["show-hint"], index: 0, answers: [],
    deadline: timeLimitMs ? Date.now() + timeLimitMs : null,
  };
  byId("mode").textContent = mode;
  byId("quiz-timer").hidden = !session.deadline;
  if (session.deadline) {
    updateTimer();
    countdown = setInterval(updateTimer, 250);
  }
  show("quiz");
  renderQuestion();
}

function timeExpired() {
  if (session.deadline === null || Date.now() < session.deadline) return false;
  showResults(true);
  return true;
}

function updateTimer() {
  if (timeExpired()) return;
  const seconds = Math.ceil((session.deadline - Date.now()) / 1000);
  const minutes = Math.floor(seconds / 60);
  const remaining = String(seconds % 60).padStart(2, "0");
  const timer = byId("quiz-timer");
  timer.textContent = `${minutes}:${remaining}`;
  timer.classList.toggle("timer-low", seconds <= 60);
}

function renderQuizProgress() {
  const total = session.entries.length;
  const checked = session.answers.length;
  const right = session.answers.filter((answer) => answer.correct).length;
  byId("position").textContent = `Вопрос ${session.index + 1} из ${total}`;
  byId("quiz-accuracy").textContent = `Точность ${formatPercent(percent(right, checked))}`;
  byId("quiz-meter").style.width = `${checked / total * 100}%`;
}

function renderQuestion() {
  const { question, options } = session.entries[session.index];
  renderQuizProgress();
  byId("question-meta").textContent = `${sections[questionSection.get(question.id)].title} · № ${question.id}`;
  // The PDF sometimes spells out the answer count in the prompt itself.
  byId("question").textContent = session.hint
    ? question.prompt
    : question.prompt.replace(/^Выберите (?:одну|две|два|три|четыре|пять) /i, "Выберите ");
  byId("hint").hidden = !session.hint;
  byId("hint").textContent = `Правильных вариантов: ${question.correct.length}`;
  byId("answers").replaceChildren(...options.map(({ text, index }) => {
    const label = document.createElement("label");
    label.className = "answer";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = String(index);
    const content = document.createElement("span");
    content.textContent = text;
    label.append(input, content);
    return label;
  }));
  byId("feedback").hidden = true;
  byId("feedback").textContent = "";
  byId("next").hidden = true;
  byId("check").hidden = false;
  byId("check").disabled = true;
  byId("question").focus();
}

function checkAnswer(event) {
  event.preventDefault();
  if (timeExpired() || session.answers.length !== session.index) return;
  const choices = [...byId("answers").querySelectorAll("input")];
  const selected = choices.filter((input) => input.checked).map((input) => Number(input.value));
  if (!selected.length) return;
  const { question } = session.entries[session.index];
  const key = new Set(question.correct);
  const correct = selected.length === key.size && selected.every((option) => key.has(option));
  session.answers.push({ id: question.id, correct });
  progress.total++;
  if (correct) {
    progress.right++;
    progress.mistakes.delete(question.id);
  } else {
    progress.mistakes.add(question.id);
  }
  saveStorage(statsKey, { ...progress, mistakes: [...progress.mistakes] });
  renderProgress();
  renderQuizProgress();

  for (const input of choices) {
    input.disabled = true;
    const right = key.has(Number(input.value));
    if (!right && !input.checked) continue;
    input.parentElement.classList.add(right ? "answer-right" : "answer-wrong");
    const note = document.createElement("small");
    note.textContent = right ? "Верный вариант" : "Лишний вариант";
    input.nextElementSibling.append(document.createElement("br"), note);
  }
  const feedback = byId("feedback");
  feedback.dataset.correct = String(correct);
  feedback.hidden = false;
  feedback.textContent = correct ? "Верно!" : "Ошибка. Верные варианты выделены.";
  byId("check").hidden = true;
  const next = byId("next");
  next.hidden = false;
  next.textContent = session.index + 1 === session.entries.length ? "Посмотреть результат" : "Следующий вопрос →";
  next.focus({ preventScroll: true });
}

function showResults(expired = false) {
  const answered = session.answers.length;
  wrongInSession = session.answers.filter((answer) => !answer.correct).map((answer) => answer.id);
  const right = answered - wrongInSession.length;
  const total = session.entries.length;
  const isExam = session.deadline !== null;
  byId("results-title").textContent = expired ? "Время вышло" : "Тест завершён";
  byId("session-accuracy").textContent = formatPercent(percent(right, isExam ? total : answered));
  if (isExam) {
    byId("session-detail").textContent = `Верно: ${right} из ${total}. Ошибок: ${wrongInSession.length}. Без ответа: ${total - answered}.`;
  } else {
    byId("session-detail").textContent = answered
      ? `Верно: ${right} из ${answered}. Ошибок: ${wrongInSession.length}.` +
        (answered < total ? ` Проверено ${answered} из ${total} вопросов теста.` : "")
      : "В этой попытке ещё не было проверенных ответов.";
  }
  byId("review-session").hidden = wrongInSession.length === 0;
  byId("retry-exam").hidden = !isExam;
  show("results");
  byId("results-title").focus();
}

function returnToSetup() {
  show("setup");
  byId("main-title").setAttribute("tabindex", "-1");
  byId("main-title").focus({ preventScroll: true });
}

byId("settings").addEventListener("input", renderSettings);
byId("settings").addEventListener("submit", (event) => {
  event.preventDefault();
  start(selectedQuestions(preferences()), "Тренировка");
});
byId("start-exam").addEventListener("click", startExam);
byId("retry-exam").addEventListener("click", startExam);
byId("toggle-sections").addEventListener("click", () => {
  const select = !sectionInputs.every((input) => input.checked);
  for (const input of sectionInputs) input.checked = select;
  renderSettings();
});
byId("reset-range").addEventListener("click", () => {
  byId("from").value = "1";
  byId("to").value = String(lastQuestion);
  renderSettings();
});
byId("answers").addEventListener("change", () => {
  byId("check").disabled = !byId("answers").querySelector(":checked");
});
byId("question-form").addEventListener("submit", checkAnswer);
byId("next").addEventListener("click", () => {
  if (timeExpired()) return;
  session.index++;
  if (session.index === session.entries.length) showResults();
  else renderQuestion();
});
byId("end-quiz").addEventListener("click", () => {
  if (!timeExpired()) showResults();
});
byId("return-setup").addEventListener("click", returnToSetup);
document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  returnToSetup();
});

function review(ids) {
  start(QUESTIONS.filter(({ id }) => ids.has(id)), "Работа над ошибками");
}

for (const button of reviewButtons) button.addEventListener("click", () => review(progress.mistakes));
byId("review-session").addEventListener("click", () => review(new Set(wrongInSession)));
renderSettings();
renderProgress();
