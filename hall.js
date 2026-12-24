import { fetchGoogleSheetTable } from "./sheets.js";

const hallChampionName = document.getElementById("hall-champion-name");
const hallChampionRibbon = document.querySelector("#hall-champion-ribbon span");
const hallChampionEmblem = document.getElementById("hall-champion-emblem");
const hallChampionRoster = document.getElementById("hall-champion-roster");
const hallHistoryGrid = document.getElementById("hall-history-grid");
const hallDataStatus = document.getElementById("hall-data-status");
let hallOfFameLoaded = false;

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
  return fetchGoogleSheetTable("1527025241", {
    callbackPrefix: "chickenGameSheet",
    timeoutMessage: "시트 응답 시간이 초과되었습니다.",
    responseErrorMessage: "시트 응답을 읽지 못했습니다.",
    loadErrorMessage: "공개 스프레드시트를 불러오지 못했습니다."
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
  frame.src = "assets/img/honor_hall/honor_team_logo_panel.png";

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
  image.src = "assets/img/honor_hall/ribbon_banner.png";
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

export async function loadHallOfFame() {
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
