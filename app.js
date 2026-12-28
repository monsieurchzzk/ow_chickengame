import {
  formatApplicationCountdown,
  getScheduleProgress
} from "./utils.js";
import { initializeParticipants, onParticipantsView, refreshParticipantTeamNameMarquees } from "./participants.js";
import { loadHallOfFame } from "./hall.js";
import { initializeRules, loadRulebook } from "./rules.js";
import { initializeRecords, refreshRecordLayout } from "./records.js";
import {
  currentParticipantRound,
  currentRoundCoaches,
  currentRoundParticipants,
  currentRoundPositions,
  participantLiveStatusMaxAgeMs,
  participantLiveStatusRefreshMs,
  participantLiveStatusSheetGid,
  participantRounds
} from "./content-settings.js";

const viewLinks = document.querySelectorAll("[data-view-link]");
const pageViews = document.querySelectorAll("[data-view]");
let lastHandledRoute = "";

// TEST ONLY
// const TEST_NOW = new Date("2026-12-14T20:00:00+09:00");

function getReferenceTime() {
  return typeof TEST_NOW === "undefined" ? new Date() : TEST_NOW;
}

function updateScheduleCards({ current, pastIds }) {
  document.querySelectorAll("[data-schedule-stage]").forEach((card) => {
    const stageId = card.dataset.scheduleStage;
    const active = stageId === current?.id;
    const past = pastIds.includes(stageId);
    card.classList.toggle("schedule-highlight", active);
    card.classList.toggle("schedule-past", past);

    if (active) card.setAttribute("aria-current", "true");
    else card.removeAttribute("aria-current");

    card.querySelector(".schedule-current-label, .schedule-past-label")?.remove();
    if (past && stageId !== "scrim") {
      addStatusLabel(card, "schedule-past-label", "완료");
    } else if (active) {
      const label = current.upcoming
        ? "다음 일정"
        : current.id === "application" ? "모집 진행" : "현재 일정";
      addStatusLabel(card, "schedule-current-label", label);
    }

    if (stageId === "scrim") {
      const link = card.querySelector(".schedule-scrim-link");
      if (link) {
        const arrow = document.createElement("span");
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "→";
        link.replaceChildren(document.createTextNode(past ? "결과 바로가기 " : "대진표 바로가기 "), arrow);
      }
    }
  });
}

function updateApplicationButton(current) {
  const isOpen = current?.id === "application" && !current.upcoming;
  document.querySelector(".application-button-link").hidden = !isOpen;
  document.querySelector(".application-button-closed").hidden = isOpen;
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
  const progress = getScheduleProgress(now);
  updateScheduleCards(progress);
  updateApplicationCountdown(now);
  updateApplicationButton(progress.current);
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
  window.requestAnimationFrame(refreshParticipantTeamNameMarquees);
  viewLinks.forEach((link) => {
    const active = link.dataset.viewLink === currentView;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (currentView === "rules") loadRulebook(round, anchorId);
  if (currentView === "hall") loadHallOfFame();
  if (currentView === "records") window.requestAnimationFrame(refreshRecordLayout);
  if (currentView === "participants") onParticipantsView();
  window.scrollTo(0, 0);
}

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

window.addEventListener("popstate", handleRouteChange);
window.addEventListener("hashchange", handleRouteChange);

updateSchedule();
initializeParticipants({
  participantRounds,
  currentParticipantRound,
  participantLiveStatusSheetGid,
  participantLiveStatusRefreshMs,
  participantLiveStatusMaxAgeMs,
  currentRoundPositions,
  currentRoundParticipants,
  currentRoundCoaches
});
initializeRules();
initializeRecords();
window.setInterval(updateSchedule, 60 * 1000);
lastHandledRoute = getHashRoute();
showView(lastHandledRoute);
