import {
  formatApplicationCountdown,
  getScheduleProgress,
  renderMarkdown
} from "./utils.js";

const rulebookContent = document.getElementById("rulebook-content");
const rulebookTitle = document.getElementById("rulebook-title");
const rulebookRoundSelect = document.getElementById("rulebook-round");
const rulebookLinkStatus = document.getElementById("rulebook-link-status");
const hallChampionName = document.getElementById("hall-champion-name");
const hallChampionRibbon = document.querySelector("#hall-champion-ribbon span");
const hallChampionEmblem = document.getElementById("hall-champion-emblem");
const hallChampionRoster = document.getElementById("hall-champion-roster");
const hallHistoryGrid = document.getElementById("hall-history-grid");
const hallDataStatus = document.getElementById("hall-data-status");
const participantRoundSelect = document.getElementById("participant-round-select");
const participantRoundContent = document.getElementById("participant-round-content");
const viewLinks = document.querySelectorAll("[data-view-link]");
const pageViews = document.querySelectorAll("[data-view]");
const rulebooks = new Map();
let latestRulebookRound = 0;
let rulebooksDiscovered = false;
let hallOfFameLoaded = false;
let participantDataLoaded = false;
let participantTeams = [];
let participantLoadPromise = null;
let participantLiveStatuses = new Map();
let participantLiveStatusRequest = null;
let participantLiveStatusFetchState = "idle";
let participantLiveStatusLastAttempt = 0;
let lastHandledRoute = "";
let rulebookToastTimer = 0;

function showRulebookToast(message, isError = false) {
  window.clearTimeout(rulebookToastTimer);
  rulebookLinkStatus.textContent = message;
  rulebookLinkStatus.classList.toggle("is-error", isError);
  rulebookLinkStatus.classList.add("is-visible");
  rulebookToastTimer = window.setTimeout(() => {
    rulebookLinkStatus.textContent = "";
    rulebookLinkStatus.classList.remove("is-visible", "is-error");
  }, 3000);
}

function clearRulebookToast() {
  window.clearTimeout(rulebookToastTimer);
  rulebookLinkStatus.textContent = "";
  rulebookLinkStatus.classList.remove("is-visible", "is-error");
}

// 참가자 시트(gid=0)의 회차별 명단을 화면에 표시합니다.
const participantRounds = [
  { round: 3, title: "제3회 치킨게임", current: true },
  { round: 2, title: "제2회 치킨게임", current: false },
  { round: 1, title: "제1회 치킨게임", current: false }
];
const currentParticipantRound = participantRounds.find((round) => round.current)?.round || 3;
const participantLiveStatusSheetGid = "723424786";
const participantLiveStatusRefreshMs = 5 * 60 * 1000;
const participantLiveStatusMaxAgeMs = 15 * 60 * 1000;
const currentRoundPositions = [
  "감독",
  // "탱커",
  // "딜러A",
  // "딜러B",
  // "힐러A",
  // "힐러B",
];
const currentRoundParticipants = [
  {
    name: "투유",
    position: "감독",
    channelName: "투유toyou 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/ccb95b80ee7be27f845e4f86fd9e159f"
  },
  {
    name: "비글명수",
    position: "감독",
    channelName: "",
    channelUrl: ""
  },
  {
    name: "콩빈e",
    position: "감독",
    channelName: "콩빈e 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/b8b3e8c37bafc3a7019f1555ecff7a9c"
  },
  {
    name: "세티아",
    position: "감독",
    channelName: "세티아 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/66df6e4f80e556706da391ed59aefbf9"
  }
];
const currentRoundCoaches = [
  {
    name: "대진유",
    position: "탱커 코치",
    channelName: "대진유 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/5e5672f83c5250952fc750e068ef3c04"
  },
  {
    name: "신소칩",
    position: "딜러 코치",
    channelName: "신소칩 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/acbdf61e7c0b45219e9d2a97e451ce77"
  },
  {
    name: "카라스샘",
    position: "지원 코치",
    channelName: "카라스샘 채널 - CHZZK",
    channelUrl: ""
  }
];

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

function getHashRoute() {
  const route = location.hash.slice(1);
  try {
    return decodeURIComponent(route);
  } catch {
    return route;
  }
}

function showView(route) {
  const [view, round, anchorId] = route.split("/");
  const supportedViews = new Set(["home", "info", "records", "participants", "hall", "rules", "contact"]);
  const currentView = supportedViews.has(view) ? view : "home";
  pageViews.forEach((section) => {
    section.hidden = !section.dataset.view.split(/\s+/).includes(currentView);
  });
  window.requestAnimationFrame(updateParticipantTeamNameMarquees);
  viewLinks.forEach((link) => {
    const active = link.dataset.viewLink === currentView;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (currentView === "rules") loadRulebook(round, anchorId);
  if (currentView === "hall") loadHallOfFame();
  if (currentView === "records") window.requestAnimationFrame(refreshRecordLayout);
  if (currentView === "participants" && Number(participantRoundSelect.value) === currentParticipantRound) {
    loadParticipantLiveStatuses();
  }
  window.scrollTo(0, 0);
}

function renderParticipantRound(roundNumber) {
  const selected = participantRounds.find((round) => round.round === roundNumber) || participantRounds[0];
  participantRoundSelect.value = String(selected.round);
  if (selected.current) {
    const panel = document.createElement("section");
    panel.className = "participant-round-panel";
    panel.innerHTML = '<div class="participant-round-heading"><div class="participant-ribbon"></div><div class="participant-live-summary"><span class="participant-live-legend"><i></i>LIVE <i class="is-off"></i>OFFLINE</span><span class="participant-multiview-note">팀 멀티뷰는 LIVE 선수만 포함</span><span class="participant-live-updated" data-live-status-updated>방송 상태 확인 중...</span></div></div><h3 class="participant-subheading">현재 회차 참가자</h3>';
    panel.querySelector(".participant-ribbon").textContent = selected.title;
    const confirmedNote = document.createElement("p");
    confirmedNote.className = "participant-confirmed-note";
    // confirmedNote.textContent = "아래 참가자는 현재까지 확정 인원입니다.";
    const roster = document.createElement("div");
    roster.className = "participant-team-list";
    roster.append(...currentRoundPositions.map((position) => {
      const players = currentRoundParticipants.filter((participant) => participant.position === position);
      return renderParticipantPositionGroup(position, players, selected.round);
    }), renderParticipantTeam({ name: "코치진", players: currentRoundCoaches }));
    const emptyState = document.createElement("div");
    emptyState.className = "participant-empty-state is-full-row";
    emptyState.innerHTML = '<span class="participant-empty-icon" aria-hidden="true">👥</span><p>현재 회차 참가자 정보는 준비 중입니다.</p>';
    roster.append(emptyState);
    panel.append(confirmedNote, roster);
    participantRoundContent.replaceChildren(panel);
    loadParticipantLiveStatuses();
    loadParticipantData().then(() => {
      if (participantRoundSelect.value === String(selected.round)) {
        const teams = participantTeams
          .filter((team) => team.round === selected.round)
          .map((team) => ({ ...team, players: team.players.filter((player) => player.position !== "코치") }))
          .filter((team) => team.players.length);
        if (teams.length) {
          roster.replaceChildren(
            ...teams.map(renderParticipantTeam),
            renderParticipantTeam({ name: "코치진", players: currentRoundCoaches })
          );
          updateParticipantLiveStatusUI();
        }
      }
    }).catch((error) => console.error("참가자 방송 링크를 불러오지 못했습니다.", error));
    return;
  }

  if (!participantDataLoaded) {
    participantRoundContent.innerHTML = '<p class="participant-data-status">참가자 정보를 불러오는 중입니다...</p>';
    loadParticipantData().then(() => renderParticipantRound(Number(participantRoundSelect.value))).catch((error) => {
      participantRoundContent.innerHTML = '<p class="participant-data-status is-error">참가자 정보를 불러오지 못했습니다. 공개 스프레드시트 설정을 확인해 주세요.</p>';
      console.error(error);
    });
    return;
  }

  const teams = participantTeams.filter((team) => team.round === selected.round);
  if (!teams.length) {
    participantRoundContent.innerHTML = '<p class="participant-data-status">이 회차에 등록된 팀 정보가 없습니다.</p>';
    return;
  }
  const roundPanel = document.createElement("section");
  roundPanel.className = "participant-round-panel";
  const heading = document.createElement("div");
  heading.className = "participant-round-heading";
  const ribbon = document.createElement("div");
  ribbon.className = "participant-ribbon";
  ribbon.textContent = selected.title;
  heading.append(ribbon);
  const title = document.createElement("h3");
  title.className = "participant-subheading";
  title.textContent = `${selected.title} 참가자`;
  const teamList = document.createElement("div");
  teamList.className = "participant-team-list";
  teamList.append(...teams.map(renderParticipantTeam));
  roundPanel.append(heading, title, teamList);
  participantRoundContent.replaceChildren(roundPanel);
}

function parseParticipantTable(table) {
  let headers = table.cols.map((column) => (column.label || "").trim());
  const rows = table.rows.map((row) => (row.c || []).map((cell) => String(cell?.f ?? cell?.v ?? "").trim()));
  if (table.parsedNumHeaders === 0 || !headers.some(Boolean)) headers = rows.shift() || [];
  const required = ["회차", "선수명", "팀명", "포지션", "방송국 주소", "방송국 URL"];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`참가자 시트에 필요한 열이 없습니다: ${missing.join(", ")}`);
  const value = (row, key) => row[headers.indexOf(key)] || "";
  let activeRound = 0;
  const grouped = new Map();
  rows.forEach((row) => {
    const roundValue = value(row, "회차");
    if (roundValue) activeRound = Number((roundValue.match(/\d+/) || [])[0]);
    const teamName = value(row, "팀명");
    const playerName = value(row, "선수명");
    if (!activeRound || !teamName || !playerName) return;
    const key = `${activeRound}:${teamName}`;
    if (!grouped.has(key)) grouped.set(key, { round: activeRound, name: teamName, players: [] });
    grouped.get(key).players.push({
      name: playerName,
      position: value(row, "포지션"),
      channelName: value(row, "방송국 주소"),
      channelUrl: value(row, "방송국 URL")
    });
  });
  return [...grouped.values()].sort((a, b) => b.round - a.round);
}

function fetchParticipantTable() {
  return new Promise((resolve, reject) => {
    const callbackName = `participantSheet_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const timeout = window.setTimeout(() => finish(new Error("참가자 시트 응답 시간이 초과되었습니다.")), 15000);
    function finish(error, response) {
      window.clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
      if (error) reject(error);
      else if (response?.status !== "ok") reject(new Error(response?.errors?.[0]?.detailed_message || "참가자 시트를 읽지 못했습니다."));
      else resolve(response.table);
    }
    window[callbackName] = (response) => finish(null, response);
    script.onerror = () => finish(new Error("공개 참가자 스프레드시트를 불러오지 못했습니다."));
    const url = new URL("https://docs.google.com/spreadsheets/d/1kbc5i49Y-tj1-1cL_cwMF7-9PMnGCzVnVS78P4X_Qww/gviz/tq");
    url.searchParams.set("gid", "0");
    url.searchParams.set("tqx", `out:json;responseHandler:${callbackName}`);
    script.src = url.href;
    document.head.append(script);
  });
}

function loadParticipantData() {
  if (!participantLoadPromise) {
    participantLoadPromise = fetchParticipantTable().then((table) => {
      participantTeams = parseParticipantTable(table);
      participantDataLoaded = true;
    }).catch((error) => {
      participantLoadPromise = null;
      throw error;
    });
  }
  return participantLoadPromise;
}

function fetchParticipantLiveStatusTable() {
  return new Promise((resolve, reject) => {
    const callbackName = `participantLiveStatus_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    let finished = false;
    const timeout = window.setTimeout(() => finish(new Error("라이브 상태 시트 응답 시간이 초과되었습니다.")), 15000);

    function finish(error, response) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
      if (error) reject(error);
      else if (response?.status !== "ok") reject(new Error(response?.errors?.[0]?.detailed_message || "라이브 상태 시트를 읽지 못했습니다."));
      else resolve(response.table);
    }

    window[callbackName] = (response) => finish(null, response);
    script.onerror = () => finish(new Error("공개 라이브 상태 스프레드시트를 불러오지 못했습니다."));
    const url = new URL("https://docs.google.com/spreadsheets/d/1kbc5i49Y-tj1-1cL_cwMF7-9PMnGCzVnVS78P4X_Qww/gviz/tq");
    url.searchParams.set("gid", participantLiveStatusSheetGid);
    url.searchParams.set("tqx", `out:json;responseHandler:${callbackName}`);
    script.src = url.href;
    document.head.append(script);
  });
}

function parseParticipantLiveStatuses(table) {
  if (!table?.cols?.length) throw new Error("라이브 상태 시트에 열이 없습니다.");
  const headers = table.cols.map((column) => (column.label || "").trim());
  const columnIndex = (name) => {
    const index = headers.indexOf(name);
    if (index < 0) throw new Error(`라이브 상태 시트에서 '${name}' 열을 찾을 수 없습니다.`);
    return index;
  };
  const roundIndex = columnIndex("회차");
  const nameIndex = columnIndex("선수명");
  const channelIdIndex = headers.includes("채널 ID")
    ? columnIndex("채널 ID")
    : columnIndex("방송국 URL");
  const statusIndex = columnIndex("라이브 상태");
  const checkedAtIndex = columnIndex("마지막 확인 시각");
  const statuses = new Map();

  table.rows.forEach((row) => {
    const cells = row.c || [];
    const value = (index) => String(cells[index]?.f ?? cells[index]?.v ?? "").trim();
    const round = Number(value(roundIndex));
    const channelId = value(channelIdIndex).toLowerCase();
    if (round !== currentParticipantRound || !/^[a-f0-9]{32}$/.test(channelId)) return;

    const rawStatus = value(statusIndex).toUpperCase();
    const status = ["LIVE", "OFFLINE", "UNKNOWN"].includes(rawStatus) ? rawStatus : "UNKNOWN";
    const checkedAtCell = cells[checkedAtIndex];
    const checkedAtLabel = String(checkedAtCell?.f ?? "").trim();
    statuses.set(channelId, {
      name: value(nameIndex),
      status,
      checkedAt: parseParticipantStatusDate(checkedAtCell),
      checkedAtLabel
    });
  });

  if (!statuses.size) throw new Error("현재 회차의 라이브 상태 데이터가 없습니다.");
  return statuses;
}

function parseParticipantStatusDate(cell) {
  const formatted = String(cell?.f ?? "").trim();
  const formattedMatch = formatted.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (formattedMatch) {
    const [, year, month, day, hour, minute, second] = formattedMatch;
    return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  }

  const rawMatch = String(cell?.v ?? "").match(/^Date\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)$/);
  if (rawMatch) {
    const [, year, month, day, hour, minute, second] = rawMatch;
    return new Date(Number(year), Number(month), Number(day), Number(hour), Number(minute), Number(second));
  }
  return null;
}

function loadParticipantLiveStatuses(force = false) {
  if (participantLiveStatusRequest) return participantLiveStatusRequest;
  if (!force && participantLiveStatusLastAttempt && Date.now() - participantLiveStatusLastAttempt < participantLiveStatusRefreshMs) {
    return Promise.resolve();
  }

  participantLiveStatusLastAttempt = Date.now();
  participantLiveStatusFetchState = "loading";
  updateParticipantLiveStatusUI();
  participantLiveStatusRequest = fetchParticipantLiveStatusTable()
    .then(parseParticipantLiveStatuses)
    .then((statuses) => {
      participantLiveStatuses = statuses;
      participantLiveStatusFetchState = "loaded";
      updateParticipantLiveStatusUI();
    })
    .catch((error) => {
      participantLiveStatusFetchState = "error";
      console.error("참가자 라이브 상태를 불러오지 못했습니다.", error);
      updateParticipantLiveStatusUI();
    })
    .finally(() => {
      participantLiveStatusRequest = null;
    });
  return participantLiveStatusRequest;
}

function getChzzkChannelId(channelUrl) {
  const value = String(channelUrl || "");
  if (!/chzzk\.naver\.com/i.test(value)) return "";
  return value.match(/\/([a-f0-9]{32})(?:[/?#]|$)/i)?.[1]?.toLowerCase() || "";
}

function getParticipantLiveStatus(channelId) {
  const record = participantLiveStatuses.get(channelId);
  if (!record) return participantLiveStatusFetchState === "idle" || participantLiveStatusFetchState === "loading"
    ? "CHECKING"
    : "UNKNOWN";
  if (!record.checkedAt || Date.now() - record.checkedAt.getTime() > participantLiveStatusMaxAgeMs) return "STALE";
  return record.status;
}

function updateParticipantTeamNameMarquees() {
  const isMobile = window.matchMedia("(max-width: 640px)").matches;
  const headings = [...participantRoundContent.querySelectorAll(".participant-team-name-heading")];
  if (participantTeamNameResizeObserver) {
    const currentHeadings = new Set(headings);
    participantTeamNameObservedHeadings.forEach((heading) => {
      if (currentHeadings.has(heading)) return;
      participantTeamNameResizeObserver.unobserve(heading);
      participantTeamNameObservedHeadings.delete(heading);
    });
    headings.forEach((heading) => {
      if (participantTeamNameObservedHeadings.has(heading)) return;
      participantTeamNameResizeObserver.observe(heading);
      participantTeamNameObservedHeadings.add(heading);
    });
  }
  headings.forEach((heading) => {
    const text = heading.querySelector(".participant-team-name-text");
    const isOverflowing = isMobile && heading.clientWidth > 0 && text.getBoundingClientRect().width > heading.clientWidth;
    heading.classList.toggle("is-overflowing", isOverflowing);
  });
}

const participantTeamNameResizeObserver = typeof ResizeObserver === "undefined"
  ? null
  : new ResizeObserver(updateParticipantTeamNameMarquees);
const participantTeamNameObservedHeadings = new Set();

window.addEventListener("resize", updateParticipantTeamNameMarquees);
document.fonts?.ready.then(updateParticipantTeamNameMarquees);

function updateParticipantLiveStatusUI() {
  participantRoundContent.querySelectorAll(".participant-live-status[data-channel-id]").forEach((badge) => {
    const status = getParticipantLiveStatus(badge.dataset.channelId);
    const labels = {
      LIVE: "LIVE",
      OFFLINE: "OFFLINE",
      UNKNOWN: "확인 불가",
      STALE: "갱신 지연",
      CHECKING: "확인 중"
    };
    badge.className = `participant-live-status is-${status.toLowerCase()}`;
    badge.textContent = labels[status];
  });

  participantRoundContent.querySelectorAll(".participant-team").forEach((team) => {
    const multiviewLink = team.querySelector(".participant-multiview-link");
    if (!multiviewLink) return;

    const channelIds = [...new Set(
      [...team.querySelectorAll(".participant-card[data-channel-id]")]
        .map((card) => card.dataset.channelId)
        .filter((channelId) => getParticipantLiveStatus(channelId) === "LIVE")
    )];
    if (!channelIds.length) {
      multiviewLink.hidden = true;
      multiviewLink.removeAttribute("href");
      return;
    }

    const teamName = team.querySelector(".participant-team-heading h4").dataset.teamName;
    multiviewLink.href = `https://mul.live/${channelIds.join("/")}`;
    multiviewLink.textContent = `멀티뷰 보기 (${channelIds.length}) ↗`;
    multiviewLink.setAttribute("aria-label", `${teamName} 팀 LIVE 방송 ${channelIds.length}개 멀티뷰로 보기`);
    multiviewLink.hidden = false;
  });

  window.requestAnimationFrame(updateParticipantTeamNameMarquees);
  const updatedLabel = participantRoundContent.querySelector("[data-live-status-updated]");
  if (!updatedLabel) return;
  const latestRecord = [...participantLiveStatuses.values()]
    .filter((record) => record.checkedAt)
    .sort((a, b) => b.checkedAt - a.checkedAt)[0];
  if (latestRecord) {
    const failed = participantLiveStatusFetchState === "error" ? " · 새로고침 실패" : "";
    updatedLabel.textContent = `마지막 확인: ${latestRecord.checkedAtLabel || "시간 정보 없음"}${failed}`;
  } else if (participantLiveStatusFetchState === "error") {
    updatedLabel.textContent = "방송 상태를 불러오지 못했습니다.";
  } else {
    updatedLabel.textContent = "방송 상태 확인 중...";
  }
}

function renderParticipantTeam(team) {
  const section = document.createElement("section");
  section.className = "participant-team";
  const heading = document.createElement("div");
  heading.className = "participant-team-heading";
  const identity = document.createElement("div");
  identity.className = "participant-team-identity";
  const isSexyMaugaTeam = team.name.includes("비글명수") || team.name.includes("섹시마우가울끈불끈");
  const teamLogoSrc = "assets/3rd/team_logo/섹시마우가울끈불끈.png";
  if (isSexyMaugaTeam) {
    identity.classList.add("has-team-logo");
    const logo = document.createElement("img");
    logo.className = "participant-team-heading-logo";
    logo.src = teamLogoSrc;
    logo.alt = "";
    logo.setAttribute("aria-hidden", "true");
    identity.append(logo);
  }
  const name = document.createElement("h4");
  const teamName = isSexyMaugaTeam ? "섹시마우가울끈불끈" : team.name;
  name.dataset.teamName = teamName;
  if (isSexyMaugaTeam) {
    name.classList.add("participant-team-name-heading");
    name.setAttribute("aria-label", teamName);
    const track = document.createElement("span");
    track.className = "participant-team-name-track";
    const segment = document.createElement("span");
    segment.className = "participant-team-name-segment";
    const text = document.createElement("span");
    text.className = "participant-team-name-text";
    text.textContent = teamName;
    segment.append(text);
    const copy = document.createElement("span");
    copy.className = "participant-team-name-segment participant-team-name-copy";
    copy.setAttribute("aria-hidden", "true");
    const copyText = document.createElement("span");
    copyText.textContent = teamName;
    copy.append(copyText);
    track.append(segment, copy);
    name.append(track);
  } else {
    name.textContent = teamName;
  }
  identity.append(name);
  heading.append(identity);

  const body = document.createElement("div");
  body.className = "participant-team-body";
  if (isSexyMaugaTeam) {
    body.classList.add("has-team-logo");
    const logo = document.createElement("img");
    logo.className = "participant-team-logo-watermark";
    logo.src = teamLogoSrc;
    logo.alt = "";
    logo.setAttribute("aria-hidden", "true");
    body.append(logo);
  }
  const roster = document.createElement("div");
  roster.className = "participant-roster-grid";
  roster.append(...team.players.map((player) => renderParticipantCard(player, team.round)));
  body.append(roster);
  if (Number(team.round) === currentParticipantRound) {
    const multiviewLink = document.createElement("a");
    multiviewLink.className = "participant-multiview-link";
    multiviewLink.target = "_blank";
    multiviewLink.rel = "noopener noreferrer";
    multiviewLink.hidden = true;
    heading.append(multiviewLink);
  }
  section.append(heading, body);
  window.requestAnimationFrame(updateParticipantTeamNameMarquees);
  return section;
}

function renderParticipantPositionGroup(position, players, round) {
  const section = document.createElement("section");
  section.className = "participant-position-group";
  const heading = document.createElement("div");
  heading.className = "participant-team-heading";
  const name = document.createElement("h4");
  name.textContent = position;
  heading.append(name);
  const roster = document.createElement("div");
  roster.className = "participant-roster-grid";
  roster.append(...players.map((player) => renderParticipantCard(player, round)));
  section.append(heading, roster);
  return section;
}

function renderParticipantCard(player, round) {
  const card = document.createElement("article");
  card.className = "participant-card";
  const image = document.createElement("img");
  image.className = "participant-avatar";
  image.alt = `${player.name} 이미지`;
  const imagePaths = [
    ...["png", "jpg", "jpeg", "webp"].map((extension) => `assets/members/${encodeURIComponent(player.name)}.${extension}`),
    "assets/img/home/(deprecated)logo_banner.png"
  ];
  let imageIndex = 0;
  const tryNextImage = () => {
    if (imageIndex >= imagePaths.length) {
      const fallback = document.createElement("span");
      fallback.className = "participant-avatar is-missing";
      fallback.setAttribute("aria-label", `${player.name} 이미지 없음`);
      fallback.textContent = player.name.slice(0, 1);
      image.replaceWith(fallback);
      return;
    }
    if (imageIndex === imagePaths.length - 1) image.alt = player.name;
    image.src = imagePaths[imageIndex++];
  };
  image.addEventListener("error", tryNextImage);
  tryNextImage();
  const details = document.createElement("div");
  details.className = "participant-card-details";
  const name = document.createElement("h5");
  name.textContent = player.name;
  const position = document.createElement("span");
  position.className = `participant-position${player.position === "감독" || player.position.endsWith("코치") ? " is-coach" : ""}`;
  position.textContent = player.position;
  const channel = document.createElement("div");
  channel.className = "participant-channel";
  let channelUrl;
  try {
    channelUrl = player.channelUrl ? new URL(player.channelUrl) : null;
  } catch {
    channelUrl = null;
  }
  if (channelUrl && ["http:", "https:"].includes(channelUrl.protocol)) {
    const link = document.createElement("a");
    link.href = channelUrl.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "방송 채널 ↗";
    link.setAttribute("aria-label", `${player.name} 방송 채널 새 창에서 열기`);
    channel.append(link);
  } else {
    const label = document.createElement("span");
    label.className = "participant-non-streamer";
    label.textContent = "비방송인";
    channel.append(label);
  }
  details.append(name, position, channel);
  const channelId = getChzzkChannelId(player.channelUrl);
  if (Number(round) === currentParticipantRound && !player.position.endsWith("코치") && channelId) {
    card.dataset.channelId = channelId;
    const liveStatus = document.createElement("span");
    liveStatus.className = "participant-live-status";
    liveStatus.dataset.channelId = channelId;
    const status = getParticipantLiveStatus(channelId);
    const labels = {
      LIVE: "LIVE",
      OFFLINE: "OFFLINE",
      UNKNOWN: "확인 불가",
      STALE: "갱신 지연",
      CHECKING: "확인 중"
    };
    liveStatus.classList.add(`is-${status.toLowerCase()}`);
    liveStatus.textContent = labels[status];
    card.classList.add("has-live-status");
    card.append(image, details, liveStatus);
  } else {
    card.append(image, details);
  }
  return card;
}

function initializeParticipantRounds() {
  participantRoundSelect.replaceChildren(...participantRounds.map(({ round, title }) => {
    const option = document.createElement("option");
    option.value = String(round);
    option.textContent = title;
    return option;
  }));
  participantRoundSelect.addEventListener("change", () => renderParticipantRound(Number(participantRoundSelect.value)));
  renderParticipantRound(participantRounds[0].round);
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
    const rulesUrl = new URL(`./assets/rules/round-${round}.md`, import.meta.url);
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

async function loadRulebook(requestedRound, anchorId) {
  rulebookContent.innerHTML = '<p class="rulebook-loading">규정집을 불러오는 중입니다...</p>';
  rulebookRoundSelect.disabled = true;

  try {
    await discoverRulebooks();
    if (!latestRulebookRound) throw new Error("규정집 파일이 없습니다.");
    const requestedRoundNumber = Number(requestedRound);
    const selectedRound = Number.isInteger(requestedRoundNumber)
      && requestedRoundNumber >= 1
      && requestedRoundNumber <= latestRulebookRound
      ? requestedRoundNumber
      : latestRulebookRound;
    renderSelectedRulebook(selectedRound);
    clearRulebookToast();
    if (anchorId) {
      const target = document.getElementById(anchorId);
      if (target) {
        target.scrollIntoView({ block: "start" });
      } else {
        showRulebookToast("요청한 규정 위치를 찾을 수 없습니다.", true);
      }
    }
  } catch {
    rulebookContent.innerHTML = '<p class="rulebook-error">규정집을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>';
    rulebookRoundSelect.disabled = false;
  }
}

rulebookRoundSelect.addEventListener("change", () => {
  renderSelectedRulebook(Number(rulebookRoundSelect.value));
});

rulebookContent.addEventListener("click", async (event) => {
  const button = event.target instanceof Element
    ? event.target.closest("[data-rulebook-anchor]")
    : null;
  if (!button) return;

  const url = new URL(window.location.href);
  url.hash = `rules/${rulebookRoundSelect.value}/${button.dataset.rulebookAnchor}`;
  try {
    await navigator.clipboard.writeText(url.toString());
    showRulebookToast("링크가 복사되었습니다.");
  } catch (error) {
    console.error("Failed to copy the rulebook link.", error);
    showRulebookToast("링크 복사에 실패했습니다. 브라우저의 클립보드 권한을 확인해 주세요.", true);
  }
});

viewLinks.forEach((link) => link.addEventListener("click", (event) => {
  event.preventDefault();
  const view = link.dataset.viewLink;
  history.pushState(null, "", `#${view}`);
  lastHandledRoute = view;
  showView(view);
}));
function handleRouteChange() {
  const route = getHashRoute();
  if (route === lastHandledRoute) return;
  lastHandledRoute = route;
  showView(route);
}

function updateRecordTeamNames() {
  document.querySelectorAll(".record-team-name").forEach((name) => {
    const text = name.querySelector("span");
    if (!text) return;
    name.classList.toggle("is-long", text.scrollWidth > name.clientWidth);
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

function initializeRecordMatchDetails() {
  document.querySelectorAll(".record-match").forEach((match) => {
    if (match.querySelector(".record-match-details")) return;

    const leftTeam = getRecordTeamName(match, 0);
    const rightTeam = getRecordTeamName(match, 1);
    const setCount = Math.min(5, Math.max(2, Number(match.dataset.setCount) || 3));
    const videoUrl = match.dataset.videoUrl || "";
    const details = document.createElement("details");
    details.className = "record-match-details";

    const summary = document.createElement("summary");
    summary.textContent = "매치 세부사항";

    const content = document.createElement("div");
    content.className = "record-match-detail-content";

    const toolbar = document.createElement("div");
    toolbar.className = "record-set-toolbar";

    const setTabs = document.createElement("div");
    setTabs.className = "record-set-tabs";
    setTabs.setAttribute("role", "tablist");
    setTabs.setAttribute("aria-label", "세트 선택");

    const setPanels = document.createElement("div");
    setPanels.className = "record-set-panels";

    for (let setIndex = 1; setIndex <= setCount; setIndex += 1) {
      const tabId = `record-set-tab-${matchIndex(match)}-${setIndex}`;
      const panelId = `record-set-panel-${matchIndex(match)}-${setIndex}`;
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "record-set-tab";
      tab.id = tabId;
      tab.textContent = `${setIndex}세트`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panelId);
      tab.setAttribute("aria-selected", setIndex === 1 ? "true" : "false");

      const panel = document.createElement("section");
      panel.className = "record-set-panel";
      panel.id = panelId;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tabId);
      panel.hidden = setIndex !== 1;

      tab.addEventListener("click", () => {
        setTabs.querySelectorAll(".record-set-tab").forEach((item) => item.setAttribute("aria-selected", "false"));
        setPanels.querySelectorAll(".record-set-panel").forEach((item) => item.hidden = true);
        tab.setAttribute("aria-selected", "true");
        panel.hidden = false;
      });

      const map = document.createElement("div");
      map.className = "record-match-map";
      map.innerHTML = "<strong>선택 맵</strong><span>TBD</span>";

      const bans = document.createElement("div");
      bans.className = "record-match-bans";
      bans.innerHTML = "<strong>영웅 밴</strong><span>TBD</span>";

      const pickList = document.createElement("div");
      pickList.className = "record-pick-list";
      pickList.innerHTML = [leftTeam, rightTeam].map((teamName) => `
        <section class="record-pick-team">
          <strong title="${teamName}">${teamName}</strong>
          <div class="record-pick-rows">
            ${["A", "B", "C", "D", "E"].map((group) => `
              <div class="record-pick-row"><b>${group}그룹</b><span>TBD</span></div>
            `).join("")}
          </div>
        </section>
      `).join("");

      panel.append(map, bans, pickList);
      setTabs.append(tab);
      setPanels.append(panel);
    }

    if (videoUrl) {
      const videoLink = document.createElement("a");
      videoLink.className = "record-video-link";
      videoLink.href = videoUrl;
      videoLink.target = "_blank";
      videoLink.rel = "noopener noreferrer";
      videoLink.textContent = "경기 영상 바로가기 ↗";
      toolbar.append(setTabs, videoLink);
    } else {
      const videoButton = document.createElement("button");
      videoButton.type = "button";
      videoButton.className = "record-video-link";
      videoButton.disabled = true;
      videoButton.textContent = "경기 영상 링크 TBD";
      toolbar.append(setTabs, videoButton);
    }

    content.append(toolbar, setPanels);
    details.append(summary, content);
    match.append(details);
  });
}

function refreshRecordLayout() {
  updateRecordTeamColors();
  initializeRecordMatchDetails();
  updateRecordTeamNames();
}

function initializeRecordRoundSelect() {
  const select = document.getElementById("record-round-select");
  const content = document.getElementById("record-content");
  const empty = document.getElementById("record-data-empty");
  if (!select || !content || !empty) return;

  select.addEventListener("change", () => {
    const hasData = select.value === "3";
    content.hidden = !hasData;
    empty.hidden = hasData;
  });
}

window.addEventListener("popstate", handleRouteChange);
window.addEventListener("hashchange", handleRouteChange);
window.addEventListener("resize", refreshRecordLayout);

updateSchedule();
initializeParticipantRounds();
initializeRecordRoundSelect();
refreshRecordLayout();
window.setInterval(updateSchedule, 60 * 1000);
window.setInterval(() => {
  const participantsView = document.getElementById("participants");
  if (!participantsView.hidden && Number(participantRoundSelect.value) === currentParticipantRound) {
    loadParticipantLiveStatuses(true);
  }
}, participantLiveStatusRefreshMs);
lastHandledRoute = getHashRoute();
showView(lastHandledRoute);
