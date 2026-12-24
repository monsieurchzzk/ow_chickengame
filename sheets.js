const defaultSpreadsheetId = "1kbc5i49Y-tj1-1cL_cwMF7-9PMnGCzVnVS78P4X_Qww";
const sheetTimeoutMs = 15000;

export function fetchGoogleSheetTable(gid, {
  callbackPrefix,
  timeoutMessage,
  responseErrorMessage,
  loadErrorMessage,
  spreadsheetId = defaultSpreadsheetId
}) {
  return new Promise((resolve, reject) => {
    const callbackName = `${callbackPrefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    let finished = false;
    const timeout = window.setTimeout(() => finish(new Error(timeoutMessage)), sheetTimeoutMs);

    function finish(error, response) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
      if (error) reject(error);
      else if (response?.status !== "ok") {
        reject(new Error(response?.errors?.[0]?.detailed_message || responseErrorMessage));
      } else {
        resolve(response.table);
      }
    }

    window[callbackName] = (response) => finish(null, response);
    script.onerror = () => finish(new Error(loadErrorMessage));

    const url = new URL(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq`);
    url.searchParams.set("gid", gid);
    url.searchParams.set("tqx", `out:json;responseHandler:${callbackName}`);
    script.src = url.href;
    document.head.append(script);
  });
}
