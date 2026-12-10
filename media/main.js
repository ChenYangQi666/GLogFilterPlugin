(function () {
  const vscode = acquireVsCodeApi();
  const input = document.getElementById("query");
  const history = document.getElementById("history");
  const error = document.getElementById("error");
  const list = document.getElementById("list");
  const spacer = document.getElementById("spacer");
  const footer = document.getElementById("footer");
  const updateButton = document.getElementById("update");
  const originalButton = document.getElementById("original");
  const findBar = document.getElementById("find-bar");
  const findInput = document.getElementById("find-input");
  const findCaseButton = document.getElementById("find-case");
  const findWordsButton = document.getElementById("find-words");
  const findRegexButton = document.getElementById("find-regex");
  const findCount = document.getElementById("find-count");
  const findPrevButton = document.getElementById("find-prev");
  const findNextButton = document.getElementById("find-next");
  const findCloseButton = document.getElementById("find-close");
  const rowHeight = 20;

  let rows = [];
  let historyItems = [];
  let renderTicket = 0;
  let selectedRowIndex = -1;
  let searchMatches = [];
  let matchesByRow = new Map();
  let currentMatchIndex = -1;
  let searchError = null;
  let searchDirty = true;
  let stateTimer = 0;

  const savedState = vscode.getState() || {};
  if (typeof savedState.findQuery === "string") {
    findInput.value = savedState.findQuery;
  }
  setToggle(findCaseButton, !!savedState.matchCase);
  setToggle(findWordsButton, !!savedState.wholeWords);
  setToggle(findRegexButton, !!savedState.regex);

  input.focus();

  input.addEventListener("focus", showHistory);
  input.addEventListener("input", function () {
    showHistory();
    scheduleSaveState();
  });
  input.addEventListener("blur", function () {
    window.setTimeout(function () {
      history.classList.remove("visible");
    }, 150);
  });
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      applyQuery();
    } else if (event.key === "Escape") {
      history.classList.remove("visible");
    }
  });

  updateButton.addEventListener("click", applyQuery);
  originalButton.addEventListener("click", openSelectedOriginal);

  list.addEventListener("scroll", function () {
    scheduleRender();
    scheduleSaveState();
  });
  list.addEventListener("keydown", function (event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveSelection(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openSelectedOriginal();
    }
  });

  findInput.addEventListener("input", function () {
    searchDirty = true;
    clearSearchPresentation();
    scheduleSaveState();
  });
  findInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      runFind(event.shiftKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeFind();
    }
  });
  findCaseButton.addEventListener("click", function () {
    toggleButton(findCaseButton);
    invalidateSearch();
  });
  findWordsButton.addEventListener("click", function () {
    toggleButton(findWordsButton);
    invalidateSearch();
  });
  findRegexButton.addEventListener("click", function () {
    toggleButton(findRegexButton);
    invalidateSearch();
  });
  findPrevButton.addEventListener("click", function () {
    runFind(true);
  });
  findNextButton.addEventListener("click", function () {
    runFind(false);
  });
  findCloseButton.addEventListener("click", closeFind);

  window.addEventListener("resize", scheduleRender);
  window.addEventListener("keydown", function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      showFind();
      return;
    }
    if (event.key === "Escape" && !findBar.hidden) {
      event.preventDefault();
      closeFind();
    }
  });

  window.addEventListener("message", function (event) {
    const message = event.data;
    if (!message || typeof message.type !== "string") {
      return;
    }
    if (message.type === "focusQuery") {
      input.focus();
      input.select();
      return;
    }
    if (message.type === "focusFind") {
      showFind();
      return;
    }
    if (message.type === "result") {
      handleResult(message);
      return;
    }
    if (message.type === "searchResult") {
      handleSearchResult(message);
      return;
    }
    if (message.type === "searchPosition") {
      currentMatchIndex = Number(message.currentIndex);
      updateFindStatus(Number(message.total));
      render();
      revealCurrentMatch();
    }
  });

  vscode.postMessage({ type: "ready" });

  function applyQuery() {
    history.classList.remove("visible");
    error.textContent = "";
    postState();
    vscode.postMessage({ type: "apply", query: input.value });
  }

  function handleResult(message) {
    historyItems = Array.isArray(message.history) ? message.history : [];
    if (message.restoreQuery && typeof message.query === "string" && input.value.length === 0) {
      input.value = message.query;
    }
    if (!message.ok) {
      error.textContent = message.error || "";
      if (document.activeElement === input) {
        showHistory();
      }
      return;
    }

    error.textContent = "";
    rows = Array.isArray(message.rows) ? message.rows : [];
    selectedRowIndex = -1;
    searchMatches = [];
    matchesByRow = new Map();
    currentMatchIndex = -1;
    searchError = null;
    searchDirty = true;
    findCount.textContent = "";
    list.dataset.empty = rows.length === 0 ? "true" : "false";
    list.scrollTop = Number(message.scrollTop) || 0;
    render();

    const matched = Number(message.matched) || 0;
    const total = Number(message.total) || 0;
    let summary = "匹配 " + matched + " 条 / 共 " + total + " 条";
    if (total > 0 && Number(message.headerCount) === 0) {
      summary += "    未识别到 Govee 日志头，请确认是明文 safelog";
    }
    footer.textContent = summary;

    if (!findBar.hidden && findInput.value.length > 0) {
      runFind(false);
    }
  }

  function showHistory() {
    const keyword = input.value.trim().toLowerCase();
    const visible = historyItems.filter(function (item) {
      return keyword.length === 0 || item.toLowerCase().includes(keyword);
    });
    history.replaceChildren();
    if (visible.length === 0 || document.activeElement !== input) {
      history.classList.remove("visible");
      return;
    }
    visible.forEach(function (item) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = item;
      button.addEventListener("mousedown", function (event) {
        event.preventDefault();
        input.value = item;
        history.classList.remove("visible");
        applyQuery();
      });
      const option = document.createElement("li");
      option.appendChild(button);
      history.appendChild(option);
    });
    history.classList.add("visible");
  }

  function scheduleRender() {
    const ticket = renderTicket + 1;
    renderTicket = ticket;
    window.requestAnimationFrame(function () {
      if (ticket === renderTicket) {
        render();
      }
    });
  }

  function render() {
    const viewHeight = list.clientHeight || 400;
    const start = Math.max(0, Math.floor(list.scrollTop / rowHeight) - 8);
    const end = Math.min(rows.length, Math.ceil((list.scrollTop + viewHeight) / rowHeight) + 8);
    spacer.style.paddingTop = start * rowHeight + "px";
    spacer.style.paddingBottom = Math.max(0, rows.length - end) * rowHeight + "px";
    spacer.replaceChildren();
    for (let index = start; index < end; index += 1) {
      spacer.appendChild(buildRow(rows[index], index));
    }
  }

  function buildRow(row, rowIndex) {
    const line = document.createElement("div");
    line.className = "row " + (row.level || "I");
    line.dataset.rowIndex = String(rowIndex);
    if (rowIndex === selectedRowIndex) {
      line.classList.add("selected");
    }
    line.title = row.text;

    const lineNo = document.createElement("span");
    lineNo.className = "line-no";
    lineNo.textContent = String(row.lineNumber);
    line.appendChild(lineNo);
    appendRowText(line, row.text, rowIndex);

    line.addEventListener("click", function () {
      selectedRowIndex = rowIndex;
      list.focus({ preventScroll: true });
      spacer.querySelectorAll(".row.selected").forEach(function (row) {
        row.classList.remove("selected");
      });
      line.classList.add("selected");
    });
    line.addEventListener("dblclick", function () {
      selectedRowIndex = rowIndex;
      openLine(row.lineNumber);
    });
    return line;
  }

  function appendRowText(line, text, rowIndex) {
    const rowMatches = matchesByRow.get(rowIndex) || [];
    let cursor = 0;
    rowMatches.forEach(function (match) {
      const start = Math.max(0, Math.min(text.length, match.start));
      const end = Math.max(start, Math.min(text.length, match.end));
      if (start > cursor) {
        line.appendChild(document.createTextNode(text.slice(cursor, start)));
      }
      if (end > start) {
        const highlight = document.createElement("span");
        highlight.className = "search-highlight";
        if (match.globalIndex === currentMatchIndex) {
          highlight.classList.add("current");
        }
        highlight.textContent = text.slice(start, end);
        line.appendChild(highlight);
      } else if (match.globalIndex === currentMatchIndex) {
        const caret = document.createElement("span");
        caret.className = "search-zero current";
        line.appendChild(caret);
      }
      cursor = end;
    });
    if (cursor < text.length) {
      line.appendChild(document.createTextNode(text.slice(cursor)));
    }
  }

  function moveSelection(delta) {
    if (rows.length === 0) {
      return;
    }
    if (selectedRowIndex < 0) {
      selectedRowIndex = delta > 0 ? 0 : rows.length - 1;
    } else {
      selectedRowIndex = Math.max(0, Math.min(rows.length - 1, selectedRowIndex + delta));
    }
    revealRow(selectedRowIndex);
    render();
  }

  function revealRow(rowIndex) {
    if (rowIndex < 0 || rowIndex >= rows.length) {
      return;
    }
    const rowTop = rowIndex * rowHeight;
    const rowBottom = rowTop + rowHeight;
    const viewTop = list.scrollTop;
    const viewBottom = viewTop + list.clientHeight;
    if (rowTop < viewTop + rowHeight) {
      list.scrollTop = Math.max(0, rowTop - rowHeight * 2);
    } else if (rowBottom > viewBottom - rowHeight) {
      list.scrollTop = Math.max(0, rowBottom - list.clientHeight + rowHeight * 2);
    }
  }

  function openSelectedOriginal() {
    if (selectedRowIndex >= 0 && rows[selectedRowIndex]) {
      openLine(rows[selectedRowIndex].lineNumber);
      return;
    }
    const firstVisible = Math.max(0, Math.floor(list.scrollTop / rowHeight));
    const row = rows[Math.min(firstVisible, rows.length - 1)];
    if (row) {
      openLine(row.lineNumber);
    }
  }

  function openLine(lineNumber) {
    vscode.postMessage({ type: "openLine", lineNumber: lineNumber });
  }

  function showFind() {
    findBar.hidden = false;
    findInput.focus();
    findInput.select();
  }

  function closeFind() {
    findBar.hidden = true;
    searchDirty = true;
    clearSearchPresentation();
    vscode.postMessage({ type: "closeFind" });
    list.focus();
  }

  function invalidateSearch() {
    searchDirty = true;
    clearSearchPresentation();
    scheduleSaveState();
  }

  function clearSearchPresentation() {
    searchMatches = [];
    matchesByRow = new Map();
    currentMatchIndex = -1;
    searchError = null;
    findCount.textContent = "";
    findCount.title = "";
    findInput.classList.remove("invalid");
    render();
  }

  function runFind(backward) {
    if (findBar.hidden) {
      showFind();
    }
    const recalculate = searchDirty;
    const options = readSearchOptions();
    if (recalculate) {
      searchDirty = false;
    }
    vscode.postMessage({
      type: "find",
      query: findInput.value,
      options: options,
      backward: backward,
      recalculate: recalculate,
    });
  }

  function handleSearchResult(message) {
    searchMatches = Array.isArray(message.matches) ? message.matches : [];
    currentMatchIndex = Number(message.currentIndex);
    searchError = message.error || null;
    const grouped = new Map();
    searchMatches.forEach(function (match, globalIndex) {
      const item = Object.assign({}, match, { globalIndex: globalIndex });
      const bucket = grouped.get(match.rowIndex) || [];
      bucket.push(item);
      grouped.set(match.rowIndex, bucket);
    });
    matchesByRow = grouped;
    updateFindStatus(searchMatches.length);
    render();
    revealCurrentMatch();
  }

  function updateFindStatus(total) {
    if (searchError) {
      findCount.textContent = "正则无效";
      findCount.title = searchError;
      findInput.title = searchError;
      findInput.classList.add("invalid");
      return;
    }
    findInput.title = "";
    findInput.classList.remove("invalid");
    findCount.title = "";
    if (total > 0 && currentMatchIndex >= 0) {
      findCount.textContent = currentMatchIndex + 1 + "/" + total;
    } else {
      findCount.textContent = "0/0";
    }
  }

  function revealCurrentMatch() {
    const match = searchMatches[currentMatchIndex];
    if (!match) {
      return;
    }
    selectedRowIndex = match.rowIndex;
    revealRow(match.rowIndex);
    render();
    window.requestAnimationFrame(function () {
      const current = spacer.querySelector(".search-current");
      if (!current) {
        return;
      }
      const currentRect = current.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      if (currentRect.right > listRect.right - 24) {
        list.scrollLeft += currentRect.right - listRect.right + 48;
      } else if (currentRect.left < listRect.left + 80) {
        list.scrollLeft = Math.max(0, list.scrollLeft - (listRect.left - currentRect.left + 96));
      }
    });
  }

  function readSearchOptions() {
    return {
      matchCase: findCaseButton.classList.contains("active"),
      wholeWords: findWordsButton.classList.contains("active"),
      regex: findRegexButton.classList.contains("active"),
    };
  }

  function setToggle(button, selected) {
    button.classList.toggle("active", !!selected);
    button.setAttribute("aria-pressed", selected ? "true" : "false");
  }

  function toggleButton(button) {
    setToggle(button, !button.classList.contains("active"));
  }

  function scheduleSaveState() {
    window.clearTimeout(stateTimer);
    stateTimer = window.setTimeout(postState, 180);
    vscode.setState({
      findQuery: findInput.value,
      matchCase: findCaseButton.classList.contains("active"),
      wholeWords: findWordsButton.classList.contains("active"),
      regex: findRegexButton.classList.contains("active"),
    });
  }

  function postState() {
    window.clearTimeout(stateTimer);
    vscode.postMessage({ type: "saveState", query: input.value, scrollTop: list.scrollTop });
  }
})();
