import { fetchGoogleSheetTable } from "./sheets.js";

const participantRoundSelect = document.getElementById("participant-round-select");
const participantRoundContent = document.getElementById("participant-round-content");

let participantRounds;
let currentParticipantRound;
let participantLiveStatusSheetGid;
let participantLiveStatusRefreshMs;
let participantLiveStatusMaxAgeMs;
let currentRoundPositions;
let currentRoundParticipants;
let currentRoundCoaches;
let participantDataLoaded = false;
let participantTeams = [];
let participantLoadPromise = null;
let participantLiveStatuses = new Map();
let participantLiveStatusRequest = null;
let participantLiveStatusFetchState = "idle";
let participantLiveStatusLastAttempt = 0;
const roundThreeParticipantSpreadsheetId = "1_2v7vdPAqViODvo0jXX2S3H_EV9aV9L_B6Eg0d3IcH0";
const roundThreeParticipantSheetGid = "2068171495";
const participantTeamNameObservedHeadings = new Set();
const participantTeamNameResizeObserver = typeof ResizeObserver === "undefined"
  ? null
  : new ResizeObserver(updateParticipantTeamNameMarquees);
const recordPlayerPositions = ["탱커", "딜러1", "딜러2", "힐러1", "힐러2"];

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

function normalizePlayerName(name) {
  return String(name || "").normalize("NFC").replace(/\s+/g, "").toLocaleLowerCase("ko-KR");
}

function createParticipantChannelMap(teams) {
  const channels = new Map();
  teams.forEach((team) => {
    team.players.forEach((player) => {
      const key = normalizePlayerName(player.name);
      if (!key) return;
      const existing = channels.get(key);
      if (!existing || (!existing.channelUrl && player.channelUrl)) {
        channels.set(key, {
          channelName: player.channelName,
          channelUrl: player.channelUrl
        });
      }
    });
  });
  return channels;
}

function parseRoundThreeParticipantTable(table, channelsByPlayerName) {
  if (!table?.rows?.length) {
    throw new Error("제3회 참가자 시트에 팀 데이터가 없습니다.");
  }

  const rows = table.rows.map((row) => (row.c || []).map((cell) => String(cell?.f ?? cell?.v ?? "").trim()));
  const teamNameRowIndex = rows.findIndex((row) => row[0] === "팀명");
  if (teamNameRowIndex < 0) {
    throw new Error("제3회 참가자 시트에서 '팀명' 행을 찾을 수 없습니다.");
  }

  const teams = rows[teamNameRowIndex]
    .map((name, columnIndex) => ({ name, columnIndex }))
    .filter(({ name, columnIndex }) => columnIndex > 0 && name);
  if (!teams.length) {
    throw new Error("제3회 참가자 시트에서 팀 이름을 찾을 수 없습니다.");
  }

  const groupedTeams = teams.map(({ name }) => ({
    round: currentParticipantRound,
    name,
    players: []
  }));

  rows.forEach((row, rowIndex) => {
    if (rowIndex === teamNameRowIndex) return;
    const position = row[0] || "";
    if (!position || position === "가팀명") return;

    teams.forEach(({ columnIndex }, teamIndex) => {
      const name = row[columnIndex] || "";
      if (!name) return;
      const channel = channelsByPlayerName.get(normalizePlayerName(name));
      groupedTeams[teamIndex].players.push({
        name,
        position,
        channelName: channel?.channelName || "",
        channelUrl: channel?.channelUrl || ""
      });
    });
  });

  return groupedTeams;
}

function fetchParticipantTable() {
  return fetchGoogleSheetTable("0", {
    callbackPrefix: "participantSheet",
    timeoutMessage: "참가자 시트 응답 시간이 초과되었습니다.",
    responseErrorMessage: "참가자 시트를 읽지 못했습니다.",
    loadErrorMessage: "공개 참가자 스프레드시트를 불러오지 못했습니다."
  });
}

function fetchRoundThreeParticipantTable() {
  return fetchGoogleSheetTable(roundThreeParticipantSheetGid, {
    callbackPrefix: "round3",
    timeoutMessage: "제3회 참가자 시트 응답 시간이 초과되었습니다.",
    responseErrorMessage: "제3회 참가자 시트를 읽지 못했습니다.",
    loadErrorMessage: "공개 제3회 참가자 스프레드시트를 불러오지 못했습니다.",
    spreadsheetId: roundThreeParticipantSpreadsheetId
  });
}

function loadParticipantData() {
  if (!participantLoadPromise) {
    participantLoadPromise = Promise.all([
      fetchRoundThreeParticipantTable(),
      fetchParticipantTable()
    ]).then(([roundThreeTable, channelTable]) => {
      const previousTeams = parseParticipantTable(channelTable);
      const channelsByPlayerName = createParticipantChannelMap(previousTeams);
      const roundThreeTeams = parseRoundThreeParticipantTable(roundThreeTable, channelsByPlayerName);
      participantTeams = [
        ...roundThreeTeams,
        ...previousTeams.filter((team) => team.round !== currentParticipantRound)
      ].sort((first, second) => second.round - first.round);
      participantDataLoaded = true;
    }).catch((error) => {
      participantLoadPromise = null;
      throw error;
    });
  }
  return participantLoadPromise;
}

export async function getRecordParticipantTeams() {
  await loadParticipantData();
  return participantTeams
    .filter((team) => team.round === currentParticipantRound)
    .map((team) => ({
      name: team.name,
      players: recordPlayerPositions
        .map((position) => team.players.find((player) => player.position.startsWith(`${position}(`)))
        .filter(Boolean)
    }));
}

function fetchParticipantLiveStatusTable() {
  return fetchGoogleSheetTable(participantLiveStatusSheetGid, {
    callbackPrefix: "participantLiveStatus",
    timeoutMessage: "라이브 상태 시트 응답 시간이 초과되었습니다.",
    responseErrorMessage: "라이브 상태 시트를 읽지 못했습니다.",
    loadErrorMessage: "공개 라이브 상태 스프레드시트를 불러오지 못했습니다."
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
  const name = document.createElement("h4");
  name.dataset.teamName = team.name;
  name.textContent = team.name;
  identity.append(name);
  heading.append(identity);

  const body = document.createElement("div");
  body.className = "participant-team-body";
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
  if (Number(team.round) > 0) {
    applyParticipantTeamLogo(section, identity, body, name, team.name);
  }
  window.requestAnimationFrame(updateParticipantTeamNameMarquees);
  return section;
}

function applyParticipantTeamLogo(section, identity, body, name, teamName) {
  const logoSrc = `assets/3rd/team_logo/${encodeURIComponent(teamName)}.png`;
  const logoLoader = new Image();
  logoLoader.onload = () => {
    if (!section.isConnected) return;

    identity.classList.add("has-team-logo");
    const headingLogo = document.createElement("img");
    headingLogo.className = "participant-team-heading-logo";
    headingLogo.src = logoSrc;
    headingLogo.alt = "";
    headingLogo.setAttribute("aria-hidden", "true");
    identity.prepend(headingLogo);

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
    copy.textContent = teamName;
    track.append(segment, copy);
    name.replaceChildren(track);

    body.classList.add("has-team-logo");
    const watermark = document.createElement("img");
    watermark.className = "participant-team-logo-watermark";
    watermark.src = logoSrc;
    watermark.alt = "";
    watermark.setAttribute("aria-hidden", "true");
    body.prepend(watermark);
    window.requestAnimationFrame(updateParticipantTeamNameMarquees);
  };
  logoLoader.src = logoSrc;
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

export function createParticipantAvatar(player, className = "participant-avatar") {
  const image = document.createElement("img");
  image.className = className;
  image.alt = `${player.name} 이미지`;
  const imagePaths = [
    ...["png", "jpg", "jpeg", "webp"].map((extension) => `assets/members/${encodeURIComponent(player.name)}.${extension}`),
    "assets/img/home/(deprecated)logo_banner.png"
  ];
  let imageIndex = 0;
  const tryNextImage = () => {
    if (imageIndex >= imagePaths.length) {
      const fallback = document.createElement("span");
      fallback.className = `${className} is-missing`;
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
  return image;
}

function renderParticipantCard(player, round) {
  const card = document.createElement("article");
  card.className = "participant-card";
  const image = createParticipantAvatar(player);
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

export function initializeParticipants(settings) {
  ({
    participantRounds,
    currentParticipantRound,
    participantLiveStatusSheetGid,
    participantLiveStatusRefreshMs,
    participantLiveStatusMaxAgeMs,
    currentRoundPositions,
    currentRoundParticipants,
    currentRoundCoaches
  } = settings);
  initializeParticipantRounds();
  window.addEventListener("resize", updateParticipantTeamNameMarquees);
  document.fonts?.ready.then(updateParticipantTeamNameMarquees);
  window.setInterval(() => {
    const participantsView = document.getElementById("participants");
    if (!participantsView.hidden && Number(participantRoundSelect.value) === currentParticipantRound) {
      loadParticipantLiveStatuses(true);
    }
  }, participantLiveStatusRefreshMs);
}

export function refreshParticipantTeamNameMarquees() {
  updateParticipantTeamNameMarquees();
}

export function onParticipantsView() {
  if (Number(participantRoundSelect.value) === currentParticipantRound) {
    loadParticipantLiveStatuses();
  }
}
