/** HTML에 안전하게 표시할 수 있도록 문자열의 특수 문자를 변환합니다. */
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\.{1,2}\/|\/|#)[^)\s]*)\)/g, '<a href="$2">$1</a>');
}

/** 규정집에 사용하는 기본 Markdown 문법을 HTML로 변환합니다. */
export function renderMarkdown(markdown) {
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, "").replace(/\r/g, "").split("\n");
  const output = [];
  let paragraph = [];
  let listType = null;
  let currentArticleNumber = null;
  let articleItemAnchorCounts = new Map();

  const copyLinkButton = (id, label) =>
    `<button class="rulebook-copy-link" type="button" data-rulebook-anchor="${id}" aria-label="${label} 링크 복사" title="${label} 링크 복사">↗</button>`;
  const createArticleItemId = (number) => {
    const baseId = `rulebook-article-${currentArticleNumber}-item-${number.replace(/\./g, "-")}`;
    const count = (articleItemAnchorCounts.get(baseId) || 0) + 1;
    articleItemAnchorCounts.set(baseId, count);
    return count === 1 ? baseId : `${baseId}-${count}`;
  };

  const flushParagraph = () => {
    if (paragraph.length) {
      output.push(`<p>${paragraph.map(inlineMarkdown).join("<br>")}</p>`);
      paragraph = [];
    }
  };
  const closeList = () => {
    if (listType) {
      output.push(`</${listType}>`);
      listType = null;
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (!trimmed) {
      flushParagraph();
      const nextLine = lines[index + 1]?.trim() || "";
      const nextIsListItem = /^([-*]|\d+\.)\s+/.test(nextLine);
      if (!nextIsListItem) closeList();
      continue;
    }

    if (/^\|.*\|$/.test(trimmed)) {
      flushParagraph();
      closeList();
      const rows = [];
      while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index])) {
        const cells = lines[index].trim().slice(1, -1).split("|").map((cell) => cell.trim());
        if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) rows.push(cells);
        index += 1;
      }
      index -= 1;
      if (rows.length) {
        const [headers, ...body] = rows;
        output.push(`<div class="rulebook-table-wrap"><table><thead><tr>${headers.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("")}</tr></thead><tbody>${body.map((row) => `<tr>${headers.map((_, cellIndex) => `<td>${inlineMarkdown(row[cellIndex] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      }
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = heading[1].length;
      const chapter = heading[2].match(/^제(\d+)장(?:[.\s]|$)/);
      const article = heading[2].match(/^제(\d+)조(?:[.\s]|$)/);
      const headingId = chapter
        ? `rulebook-chapter-${chapter[1]}`
        : article
          ? `rulebook-article-${article[1]}`
          : null;
      if (chapter) currentArticleNumber = null;
      if (article) {
        currentArticleNumber = article[1];
        articleItemAnchorCounts = new Map();
      }
      const headingLink = headingId
        ? copyLinkButton(headingId, chapter ? `제${chapter[1]}장` : `제${article[1]}조`)
        : "";
      output.push(`<h${level}${headingId ? ` id="${headingId}"` : ""}>${inlineMarkdown(heading[2])}${headingLink}</h${level}>`);
      continue;
    }
    if (/^(---+|\*\*\*+|___+)$/.test(trimmed)) {
      flushParagraph();
      closeList();
      output.push("<hr>");
      continue;
    }
    const listItem = trimmed.match(/^((\d+)\.|[-*])\s+(.+)$/);
    if (listItem) {
      flushParagraph();
      const nextType = /^\d/.test(listItem[1]) ? "ol" : "ul";
      if (listType !== nextType) {
        closeList();
        if (nextType === "ol") {
          const start = listItem[2] ? ` start="${Number(listItem[2])}"` : "";
          output.push(`<ol${start}>`);
        } else {
          output.push("<ul>");
        }
        listType = nextType;
      }
      const nestedRules = [];
      let nestedIndex = index + 1;
      while (currentArticleNumber && nextType === "ol" && nestedIndex < lines.length) {
        const nestedRule = lines[nestedIndex].match(/^\s{2,}(\d+)\.(\d+)\.\s+(.+)$/);
        if (!nestedRule || nestedRule[1] !== listItem[2]) break;
        nestedRules.push(nestedRule);
        nestedIndex += 1;
      }
      const itemId = currentArticleNumber && nextType === "ol"
        ? createArticleItemId(listItem[2])
        : null;
      const nestedContent = nestedRules.length
        ? `<ol class="rulebook-sublist">${nestedRules.map((nestedRule) => {
          const nestedItemId = createArticleItemId(`${nestedRule[1]}.${nestedRule[2]}`);
          return `<li id="${nestedItemId}">${inlineMarkdown(`${nestedRule[1]}.${nestedRule[2]}. ${nestedRule[3]}`)}${copyLinkButton(nestedItemId, `제${currentArticleNumber}조 제${nestedRule[1]}.${nestedRule[2]}항`)}</li>`;
        }).join("")}</ol>`
        : "";
      const itemLink = itemId
        ? copyLinkButton(itemId, `제${currentArticleNumber}조 제${listItem[2]}항`)
        : "";
      output.push(`<li${itemId ? ` id="${itemId}"` : ""}>${inlineMarkdown(listItem[3])}${itemLink}${nestedContent}</li>`);
      if (nestedContent) index = nestedIndex - 1;
      continue;
    }
    closeList();
    paragraph.push(trimmed);
  }
  flushParagraph();
  closeList();
  return output.join("\n");
}

function seoulTimestamp(month, day, hour = 0, minute = 0, second = 0) {
  // 2026년 서울은 UTC+9이며 DST를 적용하지 않습니다.
  return Date.UTC(2026, month - 1, day, hour - 9, minute, second);
}

/** 일정 카드의 현재 단계와 종료된 단계를 한국 시간 기준으로 반환합니다. */
export function getScheduleProgress(now = new Date()) {
  const stages = [
    { id: "application", start: seoulTimestamp(11, 4), end: seoulTimestamp(12, 15, 23, 59, 59) + 1000 },
    { id: "roster", start: seoulTimestamp(12, 15, 23, 59, 59) + 1000, end: seoulTimestamp(12, 20, 19, 30) },
    { id: "draft", start: seoulTimestamp(12, 20, 19, 30), end: seoulTimestamp(12, 21) },
    { id: "practice", start: seoulTimestamp(12, 20), end: seoulTimestamp(12, 30) },
    { id: "scrim", start: seoulTimestamp(12, 25, 21, 15), end: seoulTimestamp(12, 28) },
    { id: "tournament", start: seoulTimestamp(12, 30, 19), end: seoulTimestamp(12, 31, 23, 59, 59) + 1000 }
  ];
  const currentTime = now.getTime();
  const active = stages.find((stage) => currentTime >= stage.start && currentTime < stage.end);
  const upcoming = active ? null : stages.find((stage) => currentTime < stage.start);
  const selected = active || upcoming;

  return {
    current: selected ? { id: selected.id, upcoming: !active } : null,
    pastIds: stages.filter((stage) => currentTime >= stage.end).map((stage) => stage.id)
  };
}


/** 신청 마감까지 남은 시간을 화면용 문구로 반환합니다. */
export function formatApplicationCountdown(now, deadline = new Date("2026-12-16T00:00:00+09:00")) {
  const remaining = deadline.getTime() - now.getTime();
  if (remaining <= 0) {
    return { text: "신청 기간이 마감되었습니다.", isClosed: true };
  }

  const totalHours = remaining / (60 * 60 * 1000);
  if (totalHours >= 30) {
    const roundedHours = Math.ceil(totalHours);
    const days = Math.floor(roundedHours / 24);
    const hours = roundedHours % 24;
    return {
      text: `신청 마감까지 약 ${days}일 ${hours}시간 남았습니다.`,
      isClosed: false
    };
  }

  const totalMinutes = Math.floor(remaining / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    text: `신청 마감까지 ${hours}시간 ${minutes}분 남았습니다.`,
    isClosed: false
  };
}
