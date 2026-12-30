import { fetchGoogleSheetTable } from "./sheets.js";
import { createParticipantAvatar, getRecordParticipantTeams } from "./participants.js";

const spreadsheetId = "1_2v7vdPAqViODvo0jXX2S3H_EV9aV9L_B6Eg0d3IcH0";
const recordSheets = {
  scrims: "1728702087",
  qualifier: "262907706",
  finals: "828019608"
};
const groupNames = ["A", "B", "C", "D", "E"];
const heroImageNameAliases = new Map([
  ["솔저", "솔져"],
  ["솔져", "솔져"],
  ["벤처", "벤쳐"],
  ["벤쳐", "벤쳐"]
]);
let recordDataReady = false;
let recordPlayerTooltipId = 0;

function updateRecordTeamNames() {
  document.querySelectorAll(".record-team-name").forEach((name) => {
    const text = name.querySelector("span");
    if (!text) return;
    const styles = getComputedStyle(name);
    const contentWidth = name.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    name.classList.toggle("is-long", text.scrollWidth > contentWidth);
  });
}

function getRecordTeamName(match, side) {
  const names = match.querySelectorAll(".record-team-name span");
  return names[side]?.textContent.trim() || "TBD";
}

function matchIndex(match) {
  return [...document.querySelectorAll(".record-match")].indexOf(match) + 1;
}

function updateRecordTeamColors() {
  document.querySelectorAll(".record-team").forEach((team) => {
    const name = team.querySelector(".record-team-name span")?.textContent.trim();
    team.dataset.team = name || "TBD";
  });
}

function readSheet(table) {
  if (!table?.cols?.length || !table?.rows?.length) {
    throw new Error("대진표 스프레드시트에 데이터가 없습니다.");
  }

  const headers = table.cols.map((column) => (column.label || "").trim());
  const rows = table.rows.map((row) => (row.c || []).map((cell) => String(cell?.f ?? cell?.v ?? "").trim()));
  const columnHeaders = table.parsedNumHeaders === 0 || !headers.some(Boolean) ? rows.shift() || [] : headers;
  const labelColumn = columnHeaders.findIndex((header) => header.includes("매치 이름"));
  if (labelColumn < 0) throw new Error("대진표에서 매치 이름 열을 찾을 수 없습니다.");

  const matchColumns = new Map();
  columnHeaders.forEach((header, index) => {
    const matchNumber = Number((header.match(/MATCH\s*(\d+)/i) || [])[1]);
    if (matchNumber) matchColumns.set(matchNumber, index);
  });
  if (!matchColumns.size) throw new Error("대진표에서 MATCH 열을 찾을 수 없습니다.");

  const valuesByLabel = new Map();
  rows.forEach((row) => {
    const label = (row[labelColumn] || "").trim();
    if (label) valuesByLabel.set(label, row);
  });
  const matchNameLabel = [...valuesByLabel.keys()].find((label) => /경기\s*명.*A\s*vs\s*B/i.test(label));
  if (!matchNameLabel) throw new Error("대진표에서 경기 명 (A vs B) 행을 찾을 수 없습니다.");

  return { matchColumns, valuesByLabel, matchNameLabel };
}

function valueAt(sheet, label, matchNumber) {
  const column = sheet.matchColumns.get(matchNumber);
  const row = sheet.valuesByLabel.get(label);
  return column === undefined ? "" : row?.[column]?.trim() || "";
}

function hasSetData(sheet, setNumber, matchNumber) {
  const prefix = `${setNumber}세트`;
  return [...sheet.valuesByLabel.keys()].some((label) => {
    return label.startsWith(prefix) && Boolean(valueAt(sheet, label, matchNumber));
  });
}

function getSheetMatchNumber(match) {
  const label = match.querySelector(".record-match-meta strong")?.textContent || "";
  return Number((label.match(/MATCH\s*(\d+)/i) || [])[1]) || 0;
}

function getSheetForMatch(match) {
  if (match.closest(".record-stage-qualifier")) return "qualifier";
  if (match.closest(".record-stage-finals")) return "finals";
  return "scrims";
}

function updateMatchStatusStyle(status) {
  if (status.textContent.trim() === "경기 전") status.dataset.status = "before";
  else status.removeAttribute("data-status");
}

function setTeamName(team, name, side) {
  const teamName = name || "TBD";
  const nameElement = team.querySelector(".record-team-name");
  const text = nameElement?.querySelector("span");
  if (!nameElement || !text) return;
  text.textContent = teamName;
  nameElement.title = teamName;
  team.dataset.team = teamName;
  team.dataset.teamSide = side;
}

function applyMatchTeams(match, sheet, matchNumber) {
  const matchup = valueAt(sheet, sheet.matchNameLabel, matchNumber);
  const names = matchup.split(/\s+vs\s+/i);
  const teams = match.querySelectorAll(".record-team");
  if (teams.length !== 2) return;
  setTeamName(teams[0], names[0]?.trim(), "A");
  setTeamName(teams[1], names[1]?.trim(), "B");
}

function applyMatchResult(match, sheet, matchNumber) {
  const result = valueAt(sheet, "결과", matchNumber).match(/^\s*(\d+)\s*[:：]\s*(\d+)\s*$/);
  if (!result) return;

  const scoreA = Number(result[1]);
  const scoreB = Number(result[2]);
  const score = match.querySelector(".record-score");
  if (score) score.textContent = `${scoreA} : ${scoreB}`;
  if (scoreA === 0 && scoreB === 0) return;

  const setsToWin = Math.ceil((Number(match.dataset.setCount) || 3) / 2);
  const status = match.querySelector(".record-match-meta em");
  if (status) {
    status.textContent = Math.max(scoreA, scoreB) >= setsToWin ? "경기 완료" : "경기 중";
    updateMatchStatusStyle(status);
  }
}

function getSetCount(sheet) {
  return Math.max(2, ...[...sheet.valuesByLabel.keys()].map((label) => {
    return Number((label.match(/^(\d+)세트/) || [])[1]) || 0;
  }));
}

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeVideoControl(value) {
  const videoUrl = value.trim();
  if (!videoUrl) {
    const button = makeElement("button", "record-video-link", "경기 영상 링크 TBD");
    button.type = "button";
    button.disabled = true;
    return button;
  }

  let url;
  try {
    url = new URL(videoUrl);
  } catch {
    url = null;
  }

  if (!url || !["http:", "https:"].includes(url.protocol)) {
    const button = makeElement("button", "record-video-link", "영상 링크 확인 필요");
    button.type = "button";
    button.disabled = true;
    button.title = "스프레드시트의 영상 URL이 올바르지 않습니다.";
    return button;
  }

  const link = makeElement("a", "record-video-link", "경기 영상 바로가기 ↗");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function makeHeroImage(heroName, showName = false) {
  const item = makeElement("span", showName ? "record-hero record-hero-named" : "record-hero");
  const image = document.createElement("img");
  const imageName = heroImageNameAliases.get(heroName) || heroName;
  const imagePath = `assets/img/heroes/${encodeURIComponent(imageName)}`;
  image.src = `${imagePath}.png`;
  image.alt = "";
  image.title = heroName;
  image.addEventListener("error", () => {
    if (image.dataset.webpFallback !== "true") {
      image.dataset.webpFallback = "true";
      image.src = `${imagePath}.webp`;
      return;
    }
    image.remove();
    item.append(makeElement("span", "record-hero-fallback", heroName));
  });
  item.append(image);
  if (showName) item.append(makeElement("span", "", heroName));
  return item;
}

function splitHeroNames(value) {
  return value.split(/[\s,，、\/|+]+/).map((name) => name.trim()).filter(Boolean);
}

function renderHeroList(container, heroes, showNames = false) {
  container.replaceChildren();
  if (!heroes.length) {
    container.textContent = "TBD";
    return;
  }
  heroes.forEach((hero, index) => {
    if (index > 0) container.append(makeElement("span", "record-hero-separator", "/"));
    container.append(makeHeroImage(hero, showNames));
  });
}

function parseComposition(value) {
  const lines = value.split(/\r?\n/).map((line) => line.trim());
  const groups = lines.map((line) => line.replace(/^(?:탱(?:커)?|딜(?:러)?|힐(?:러)?)(?:\s*[:：]\s*|\s*$)/i, ""));
  return groupNames.map((_, index) => splitHeroNames(groups[index] || ""));
}

function makePickTeam(teamName, side) {
  const section = makeElement("section", "record-pick-team");
  section.dataset.teamSide = side;

  const heading = makeElement("strong");
  heading.dataset.teamName = "";
  heading.append(makeElement("span", "record-pick-team-name"));
  const winStamp = document.createElement("img");
  winStamp.className = "record-win-stamp";
  winStamp.src = "assets/img/records/win_stamp.png";
  winStamp.alt = "세트 승리";
  winStamp.hidden = true;
  heading.append(winStamp);
  section.append(heading);

  const rows = makeElement("div", "record-pick-rows");
  groupNames.forEach((groupName, index) => {
    const row = makeElement("div", "record-pick-row");
    row.dataset.groupIndex = String(index);
    const group = makeElement("span", "record-pick-group");
    const groupLabel = makeElement("button", "record-pick-group-label", `${groupName}그룹`);
    groupLabel.type = "button";
    const tooltip = makeElement("span", "record-player-tooltip");
    tooltip.id = `record-player-tooltip-${++recordPlayerTooltipId}`;
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    group.append(groupLabel, tooltip);
    row.append(group, makeElement("span", "record-pick-heroes", "TBD"));
    rows.append(row);
  });
  section.append(rows);
  updatePickTeamName(section, teamName);
  return section;
}

function updatePickTeamName(section, teamName) {
  const name = teamName || "TBD";
  const heading = section.querySelector("[data-team-name]");
  if (!heading) return;
  heading.querySelector(".record-pick-team-name").textContent = name;
  heading.title = name;
}

function initializeRecordMatchDetails(match, setCount) {
  if (match.querySelector(".record-match-details")) return;

  const teamA = getRecordTeamName(match, 0);
  const teamB = getRecordTeamName(match, 1);
  const numberOfSets = Math.min(5, Math.max(2, Number(setCount) || 3));
  const details = makeElement("details", "record-match-details");
  const summary = makeElement("summary", "", "매치 세부사항");
  const content = makeElement("div", "record-match-detail-content");
  const toolbar = makeElement("div", "record-set-toolbar");
  const setTabs = makeElement("div", "record-set-tabs");
  setTabs.setAttribute("role", "tablist");
  setTabs.setAttribute("aria-label", "세트 선택");
  const setPanels = makeElement("div", "record-set-panels");
  const matchId = matchIndex(match);

  for (let setIndex = 1; setIndex <= numberOfSets; setIndex += 1) {
    const tabId = `record-set-tab-${matchId}-${setIndex}`;
    const panelId = `record-set-panel-${matchId}-${setIndex}`;
    const tab = makeElement("button", "record-set-tab", `${setIndex}세트`);
    tab.type = "button";
    tab.id = tabId;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panelId);
    tab.setAttribute("aria-selected", setIndex === 1 ? "true" : "false");

    const panel = makeElement("section", "record-set-panel");
    panel.id = panelId;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tabId);
    panel.hidden = setIndex !== 1;

    tab.addEventListener("click", () => {
      if (tab.disabled) return;
      setTabs.querySelectorAll(".record-set-tab").forEach((item) => item.setAttribute("aria-selected", "false"));
      setPanels.querySelectorAll(".record-set-panel").forEach((item) => item.hidden = true);
      tab.setAttribute("aria-selected", "true");
      panel.hidden = false;
    });

    const map = makeElement("div", "record-match-map");
    map.append(makeElement("strong", "", "선택 맵"), makeElement("span", "record-map-value", "TBD"));
    const bans = makeElement("div", "record-match-bans");
    bans.append(makeElement("strong", "", "영웅 밴"), makeElement("span", "record-ban-heroes", "TBD"));
    const pickList = makeElement("div", "record-pick-list");
    pickList.append(makePickTeam(teamA, "A"), makePickTeam(teamB, "B"));
    panel.append(map, bans, pickList);
    setTabs.append(tab);
    setPanels.append(panel);
  }

  toolbar.append(setTabs, makeVideoControl(match.dataset.videoUrl || ""));

  content.append(toolbar, setPanels);
  details.append(summary, content);
  match.append(details);
}

function updateMatchVideoLink(match, sheet, matchNumber) {
  const videoUrl = valueAt(sheet, "영상 URL", matchNumber);
  match.dataset.videoUrl = videoUrl;
  const currentControl = match.querySelector(".record-video-link");
  if (currentControl) currentControl.replaceWith(makeVideoControl(videoUrl));
}

function updateSetTabAvailability(match, sheet, matchNumber) {
  match.querySelectorAll(".record-set-panel").forEach((panel, index) => {
    const setNumber = index + 1;
    const tab = match.querySelector(`#${panel.getAttribute("aria-labelledby")}`);
    const hasData = setNumber === 1 || hasSetData(sheet, setNumber, matchNumber);
    if (!tab) return;
    tab.disabled = !hasData;
    if (hasData) tab.removeAttribute("title");
    else tab.title = "해당 세트 기록이 없습니다.";
  });
}

function updatePickRowPlayer(row, player) {
  const groupLabel = row.querySelector(".record-pick-group-label");
  const tooltip = row.querySelector(".record-player-tooltip");
  if (!groupLabel || !tooltip) return;
  if (!player) {
    tooltip.replaceChildren();
    tooltip.hidden = true;
    groupLabel.removeAttribute("aria-describedby");
    return;
  }

  const profile = createParticipantAvatar(player, "record-player-profile");
  profile.alt = `${player.name} 프로필`;
  tooltip.replaceChildren(profile, makeElement("span", "record-player-name", player.name));
  tooltip.hidden = false;
  groupLabel.setAttribute("aria-describedby", tooltip.id);
}

function normalizeTeamName(name) {
  return String(name || "").normalize("NFC").replace(/\s+/g, "");
}

function updateMatchDetails(match, sheet, matchNumber, participantTeams) {
  const teamNames = [...match.querySelectorAll(".record-team-name span")].map((name) => name.textContent.trim() || "TBD");
  updateMatchVideoLink(match, sheet, matchNumber);
  updateSetTabAvailability(match, sheet, matchNumber);
  match.querySelectorAll(".record-set-panel").forEach((panel, index) => {
    const setNumber = index + 1;
    const map = valueAt(sheet, `${setNumber}세트 맵`, matchNumber);
    const winnerTeam = valueAt(sheet, `${setNumber}세트 승리팀`, matchNumber);
    const pickTeams = panel.querySelectorAll(".record-pick-team");
    pickTeams.forEach((team, teamIndex) => {
      const teamName = teamNames[teamIndex];
      updatePickTeamName(team, teamName);
      team.querySelector(".record-win-stamp").hidden = !winnerTeam || winnerTeam !== teamName || teamName === "TBD";
      const participantTeam = participantTeams.find((item) => normalizeTeamName(item.name) === normalizeTeamName(teamName));
      team.querySelectorAll(".record-pick-row").forEach((row, groupIndex) => {
        updatePickRowPlayer(row, participantTeam?.players[groupIndex]);
      });
    });
    panel.querySelector(".record-map-value").textContent = map || "TBD";
    renderHeroList(
      panel.querySelector(".record-ban-heroes"),
      splitHeroNames(valueAt(sheet, `${setNumber}세트 밴 (A / B)`, matchNumber)),
      true
    );

    ["A", "B"].forEach((side, teamIndex) => {
      const label = `${setNumber}세트 ${side}팀 조합 (포지션 별 사용 영웅 표기)`;
      const composition = parseComposition(valueAt(sheet, label, matchNumber));
      const team = pickTeams[teamIndex];
      team.querySelectorAll(".record-pick-row").forEach((row) => {
        const groupIndex = Number(row.dataset.groupIndex);
        renderHeroList(row.querySelector(".record-pick-heroes"), composition[groupIndex]);
      });
    });
  });
}

function showRecordError(error) {
  const status = document.getElementById("record-data-status");
  if (status) {
    status.hidden = false;
    status.textContent = "대진표 데이터를 불러오지 못했습니다. 공개 스프레드시트 연결을 확인해 주세요.";
  }
  console.error(error);
}

export function refreshRecordLayout() {
  updateRecordTeamColors();
  document.querySelectorAll(".record-match-meta em").forEach(updateMatchStatusStyle);
  if (recordDataReady) {
    document.querySelectorAll(".record-match").forEach((match) => {
      initializeRecordMatchDetails(match, match.dataset.setCount);
    });
  }
  updateRecordTeamNames();
}

async function loadRecordData() {
  const status = document.getElementById("record-data-status");
  if (status) {
    status.hidden = false;
    status.textContent = "대진표 데이터를 불러오는 중입니다...";
  }

  try {
    const [scrims, qualifier, finals] = await Promise.all(
      Object.entries(recordSheets).map(async ([stage, gid]) => [
        stage,
        readSheet(await fetchGoogleSheetTable(gid, {
          callbackPrefix: "chickenGameRecords",
          timeoutMessage: "대진표 시트 응답 시간이 초과되었습니다.",
          responseErrorMessage: "대진표 시트 응답을 읽지 못했습니다.",
          loadErrorMessage: "공개 대진표 시트를 불러오지 못했습니다.",
          spreadsheetId
        }))
      ])
    );
    const sheets = Object.fromEntries([scrims, qualifier, finals]);

    document.querySelectorAll(".record-match").forEach((match) => {
      const sheet = sheets[getSheetForMatch(match)];
      const matchNumber = getSheetMatchNumber(match);
      if (!matchNumber) return;
      applyMatchTeams(match, sheet, matchNumber);
      match.dataset.setCount = String(getSetCount(sheet));
      applyMatchResult(match, sheet, matchNumber);
      initializeRecordMatchDetails(match, match.dataset.setCount);
      updateSetTabAvailability(match, sheet, matchNumber);
    });

    recordDataReady = true;
    refreshRecordLayout();
    let participantTeams = [];
    try {
      participantTeams = await getRecordParticipantTeams();
    } catch (error) {
      console.error("경기 선수 프로필 정보를 불러오지 못했습니다.", error);
    }
    document.querySelectorAll(".record-match").forEach((match) => {
      updateMatchDetails(match, sheets[getSheetForMatch(match)], getSheetMatchNumber(match), participantTeams);
    });
    if (status) status.hidden = true;
  } catch (error) {
    recordDataReady = true;
    refreshRecordLayout();
    showRecordError(error);
  }
}

export function initializeRecords() {
  const select = document.getElementById("record-round-select");
  const content = document.getElementById("record-content");
  const empty = document.getElementById("record-data-empty");
  if (select && content && empty) {
    select.addEventListener("change", () => {
      const hasData = select.value === "3";
      content.hidden = !hasData;
      empty.hidden = hasData;
    });
  }

  window.addEventListener("resize", refreshRecordLayout);
  refreshRecordLayout();
  loadRecordData();
}
