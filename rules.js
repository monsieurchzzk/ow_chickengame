import { renderMarkdown } from "./utils.js";

const rulebookContent = document.getElementById("rulebook-content");
const rulebookTitle = document.getElementById("rulebook-title");
const rulebookRoundSelect = document.getElementById("rulebook-round");
const rulebookLinkStatus = document.getElementById("rulebook-link-status");
const rulebooks = new Map();
let latestRulebookRound = 0;
let rulebooksDiscovered = false;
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

export async function loadRulebook(requestedRound, anchorId) {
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

export function initializeRules() {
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
}
