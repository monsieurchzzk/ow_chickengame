import {
  formatApplicationCountdown,
  getScheduleProgress,
  renderMarkdown
} from "./utils.js";

const rulebookContent = document.getElementById("rulebook-content");
const rulebookTitle = document.getElementById("rulebook-title");
const rulebookRoundSelect = document.getElementById("rulebook-round");
const hallChampionName = document.getElementById("hall-champion-name");
const hallChampionRibbon = document.querySelector("#hall-champion-ribbon span");
const hallChampionEmblem = document.getElementById("hall-champion-emblem");
const hallChampionRoster = document.getElementById("hall-champion-roster");
const hallHistoryGrid = document.getElementById("hall-history-grid");
const hallDataStatus = document.getElementById("hall-data-status");
const viewLinks = document.querySelectorAll("[data-view-link]");
const pageViews = document.querySelectorAll("[data-view]");
const rulebooks = new Map();
let latestRulebookRound = 0;
let rulebooksDiscovered = false;
let hallOfFameLoaded = false;

// TEST ONLY
// const TEST_NOW = new Date("2026-12-14T20:00:00+09:00");

function getReferenceTime() {
  return typeof TEST_NOW === "undefined" ? new Date() : TEST_NOW;
}

function updateScheduleCards(now) {
  const { current, pastIds } = getScheduleProgress(now);
  document.querySelectorAll("[data-schedule-stage]").forEach((card) => {
    const stageId = card.dataset.scheduleStage;
    const active = stageId === current?.id;
    const past = pastIds.includes(stageId);
    card.classList.toggle("schedule-highlight", active);
    card.classList.toggle("schedule-past", past);

    if (active) card.setAttribute("aria-current", "true");
    else card.removeAttribute("aria-current");

    card.querySelector(".schedule-current-label, .schedule-past-label")?.remove();
    if (past) {
      addStatusLabel(card, "schedule-past-label", "완료");
    } else if (active) {
      const label = current.upcoming
        ? "다음 일정"
        : current.id === "application" ? "모집 진행" : "현재 일정";
      addStatusLabel(card, "schedule-current-label", label);
    }
  });
}

function addStatusLabel(card, className, text) {
  const label = document.createElement("span");
  label.className = className;
  label.textContent = text;
  card.append(label);
}

function updateApplicationCountdown(now) {
  const countdown = document.getElementById("application-countdown");
  const { text, isClosed } = formatApplicationCountdown(now);
  countdown.textContent = text;
  countdown.classList.toggle("is-closed", isClosed);
}

function updateSchedule() {
  const now = getReferenceTime();
  updateScheduleCards(now);
  updateApplicationCountdown(now);
}

function showView(view) {
  const supportedViews = new Set(["home", "info", "records", "participants", "hall", "rules"]);
  const currentView = supportedViews.has(view) ? view : "home";
  pageViews.forEach((section) => {
    section.hidden = !section.dataset.view.split(/\s+/).includes(currentView);
  });
  viewLinks.forEach((link) => {
    const active = link.dataset.viewLink === currentView;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (currentView === "rules") loadRulebook();
  if (currentView === "hall") loadHallOfFame();
  window.scrollTo(0, 0);
}

function makeTeamRecords(table) {
  if (!table?.cols?.length || !table?.rows?.length) {
    throw new Error("스프레드시트에 우승팀 데이터가 없습니다.");
  }

  let headers = table.cols.map((column) => (column.label || "").trim());
  const rows = table.rows.map((row) => (row.c || []).map((cell) => String(cell?.f ?? cell?.v ?? "").trim()));
  if (table.parsedNumHeaders === 0 || !headers.some(Boolean)) {
    headers = rows.shift() || [];
  }
  if (!rows.length) throw new Error("스프레드시트에 우승팀 데이터가 없습니다.");

  const column = (row, name) => {
    const index = headers.indexOf(name);
    return index < 0 ? "" : (row[index] || "").trim();
  };
  const requiredHeaders = ["회차", "팀 이름", "탱커", "딜러1", "딜러2", "힐러1", "힐러2", "감독/코치"];
  const missing = requiredHeaders.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`필요한 열을 찾을 수 없습니다: ${missing.join(", ")}`);

  return rows.map((row) => {
    const round = Number((column(row, "회차").match(/\d+/) || [])[0]);
    return {
      round,
      name: column(row, "팀 이름"),
      coach: column(row, "감독/코치"),
      players: ["탱커", "딜러1", "딜러2", "힐러1", "힐러2"].map((key) => column(row, key)).filter(Boolean)
    };
  }).filter((team) => Number.isFinite(team.round) && team.round > 0 && team.name)
    .sort((a, b) => b.round - a.round);
}

function fetchHallOfFameTable() {
  return new Promise((resolve, reject) => {
    const callbackName = `chickenGameSheet_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const timeout = window.setTimeout(() => finish(new Error("시트 응답 시간이 초과되었습니다.")), 15000);

    function finish(error, response) {
      window.clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
      if (error) reject(error);
      else if (response?.status !== "ok") reject(new Error(response?.errors?.[0]?.detailed_message || "시트 응답을 읽지 못했습니다."));
      else resolve(response.table);
    }

    window[callbackName] = (response) => finish(null, response);
    script.onerror = () => finish(new Error("공개 스프레드시트를 불러오지 못했습니다."));

    const sheetUrl = new URL("https://docs.google.com/spreadsheets/d/1kbc5i49Y-tj1-1cL_cwMF7-9PMnGCzVnVS78P4X_Qww/gviz/tq");
    sheetUrl.searchParams.set("gid", "1527025241");
    sheetUrl.searchParams.set("tqx", `out:json;responseHandler:${callbackName}`);
    script.src = sheetUrl.href;
    document.head.append(script);
  });
}

function renderTeamRoster(list, team, current = false) {
  list.replaceChildren();
  list.classList.toggle("hall-roster-current", current);
  const entries = [
    ["♟ 감독", team.coach],
    ["♟ 선수", team.players.join(" | ")]
  ];

  entries.forEach(([label, text]) => {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = text || "정보 없음";
    row.append(term, description);
    list.append(row);
  });
}

function setTeamEmblem(container, team) {
  container.replaceChildren();
  container.style.aspectRatio = "1 / 1";

  const frame = document.createElement("img");
  frame.className = "hall-team-logo-frame";
  frame.alt = "";
  frame.addEventListener("load", () => {
    if (frame.naturalWidth && frame.naturalHeight) {
      container.style.aspectRatio = `${frame.naturalWidth} / ${frame.naturalHeight}`;
    }
  }, { once: true });
  frame.src = "assets/img/honor_team_logo_panel.png";

  const logo = document.createElement("img");
  logo.className = "hall-team-logo";
  logo.alt = "";
  logo.addEventListener("error", () => {
    logo.remove();
    const fallback = document.createElement("span");
    fallback.className = "hall-team-logo-fallback";
    fallback.textContent = "🐔";
    container.append(fallback);
  }, { once: true });
  logo.src = `assets/team/honor_team_${team.round}.png`;

  container.append(frame, logo);
}

function makeRoundRibbon(className, round) {
  const ribbon = document.createElement("div");
  ribbon.className = `hall-ribbon ${className}`;
  ribbon.setAttribute("aria-label", `제${round}회 치킨게임`);
  const image = document.createElement("img");
  image.src = "assets/img/ribbon_banner.png";
  image.alt = "";
  const label = document.createElement("span");
  label.append(`제 ${round}회`, document.createElement("br"), "치킨게임");
  ribbon.append(image, label);
  return ribbon;
}

function renderHistoryCard(team) {
  const card = document.createElement("article");
  card.className = "hall-history-card";
  card.append(makeRoundRibbon("hall-history-ribbon", team.round));

  const teamBlock = document.createElement("div");
  teamBlock.className = "hall-history-team";
  const emblem = document.createElement("div");
  emblem.className = "hall-history-emblem";
  emblem.setAttribute("aria-hidden", "true");
  setTeamEmblem(emblem, team);

  const nameBlock = document.createElement("div");
  nameBlock.className = "hall-history-name";
  const name = document.createElement("h3");
  name.textContent = team.name;
  nameBlock.append(name);
  teamBlock.append(emblem, nameBlock);

  const roster = document.createElement("dl");
  roster.className = "hall-roster";
  renderTeamRoster(roster, team);
  card.append(teamBlock, roster);
  return card;
}

async function loadHallOfFame() {
  if (hallOfFameLoaded) return;
  hallDataStatus.textContent = "우승팀 정보를 불러오는 중입니다...";

  try {
    const teams = makeTeamRecords(await fetchHallOfFameTable());
    if (!teams.length) throw new Error("표시할 우승팀 정보가 없습니다.");
    const [champion, ...history] = teams;
    hallChampionRibbon.replaceChildren(`제 ${champion.round}회`, document.createElement("br"), "치킨게임");
    hallChampionRibbon.parentElement.setAttribute("aria-label", `제${champion.round}회 치킨게임`);
    hallChampionName.textContent = champion.name;
    setTeamEmblem(hallChampionEmblem, champion);
    renderTeamRoster(hallChampionRoster, champion, true);
    hallHistoryGrid.replaceChildren(...history.map(renderHistoryCard));
    hallHistoryGrid.classList.toggle("hall-history-grid-single", history.length === 1);
    hallDataStatus.textContent = "";
    hallOfFameLoaded = true;
  } catch (error) {
    hallChampionName.textContent = "우승팀 정보를 불러오지 못했습니다.";
    hallDataStatus.textContent = "공개 스프레드시트 연결을 확인한 뒤 다시 시도해 주세요.";
    console.error(error);
  }
}

async function discoverRulebooks() {
  if (rulebooksDiscovered) return;

  for (let round = 3; round <= 100; round += 1) {
    const fileName = `${round}회치킨게임_규정집.md`;
    const rulesUrl = new URL(`./${encodeURIComponent(fileName)}`, import.meta.url);
    const response = await fetch(rulesUrl);
    if (!response.ok) break;

    const markdown = await response.text();
    if (/^\s*<!doctype html/i.test(markdown)) break;
    rulebooks.set(round, markdown);
    latestRulebookRound = round;
  }

  rulebooksDiscovered = true;
  rulebookRoundSelect.replaceChildren();
  for (let round = 1; round <= Math.max(2, latestRulebookRound); round += 1) {
    const option = document.createElement("option");
    option.value = String(round);
    option.textContent = `${round}회차`;
    rulebookRoundSelect.append(option);
  }
  rulebookRoundSelect.disabled = false;
}

function renderSelectedRulebook(round) {
  rulebookRoundSelect.value = String(round);
  if (round <= 2) {
    rulebookTitle.textContent = `제${round}회 치킨게임 규정집`;
    rulebookContent.classList.remove("rulebook-loaded");
    rulebookContent.innerHTML = '<p class="rulebook-notice">명확한 규정이 생기기 전 회차임으로 규정집이 존재하지 않습니다.</p>';
    return;
  }

  const markdown = rulebooks.get(round);
  if (!markdown) return;
  rulebookTitle.textContent = `제${round}회 치킨게임 규정집`;
  rulebookContent.innerHTML = renderMarkdown(markdown);
  rulebookContent.classList.add("rulebook-loaded");
}

async function loadRulebook() {
  rulebookContent.innerHTML = '<p class="rulebook-loading">규정집을 불러오는 중입니다...</p>';
  rulebookRoundSelect.disabled = true;

  try {
    await discoverRulebooks();
    if (!latestRulebookRound) throw new Error("규정집 파일이 없습니다.");
    renderSelectedRulebook(latestRulebookRound);
  } catch {
    rulebookContent.innerHTML = '<p class="rulebook-error">규정집을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>';
    rulebookRoundSelect.disabled = false;
  }
}

rulebookRoundSelect.addEventListener("change", () => {
  renderSelectedRulebook(Number(rulebookRoundSelect.value));
});

viewLinks.forEach((link) => link.addEventListener("click", (event) => {
  event.preventDefault();
  const view = link.dataset.viewLink;
  history.pushState(null, "", `#${view}`);
  showView(view);
}));
window.addEventListener("popstate", () => showView(location.hash.slice(1)));

updateSchedule();
window.setInterval(updateSchedule, 60 * 1000);
showView(location.hash.slice(1));
