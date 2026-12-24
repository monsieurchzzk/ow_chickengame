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

export function refreshRecordLayout() {
  updateRecordTeamColors();
  initializeRecordMatchDetails();
  updateRecordTeamNames();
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
}
