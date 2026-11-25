(function () {
  const vscode = acquireVsCodeApi();
  const input = document.getElementById("query");
  const history = document.getElementById("history");
  const error = document.getElementById("error");
  const list = document.getElementById("list");
  const spacer = document.getElementById("spacer");
  const footer = document.getElementById("footer");
  const updateButton = document.getElementById("update");
  const rowHeight = 20;
  let rows = [];
  let historyItems = [];
  let renderTicket = 0;

  input.focus();

  input.addEventListener("focus", function () {
    showHistory();
  });

  input.addEventListener("input", function () {
    showHistory();
  });

  input.addEventListener("blur", function () {
    window.setTimeout(function () {
      history.classList.remove("visible");
    }, 150);
  });

  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      history.classList.remove("visible");
      apply();
      return;
    }
    if (event.key === "Escape") {
      history.classList.remove("visible");
    }
  });

  updateButton.addEventListener("click", function () {
    history.classList.remove("visible");
    apply();
  });

  list.addEventListener("scroll", function () {
    scheduleRender();
  });

  window.addEventListener("resize", function () {
    scheduleRender();
  });

  window.addEventListener("message", function (event) {
    const message = event.data;
    if (!message || typeof message.type !== "string") {
      return;
    }
    if (message.type === "focus") {
      input.focus();
      input.select();
      return;
    }
    if (message.type !== "result") {
      return;
    }
    historyItems = Array.isArray(message.history) ? message.history : [];
    error.textContent = message.ok ? "" : message.error || "";
    if (!message.ok) {
      showHistory();
      return;
    }
    rows = Array.isArray(message.rows) ? message.rows : [];
    list.scrollTop = 0;
    render();
    const matched = Number(message.matched) || 0;
    const total = Number(message.total) || 0;
    let summary = "匹配 " + matched + " 条 / 共 " + total + " 条";
    if (total > 0 && Number(message.headerCount) === 0) {
      summary += "    未识别到 Govee 日志头，请确认是明文 safelog";
    }
    footer.textContent = summary;
  });

  vscode.postMessage({ type: "ready" });

  function apply() {
    vscode.postMessage({ type: "apply", query: input.value });
  }

  function showHistory() {
    const keyword = input.value.trim().toLowerCase();
    const visible = historyItems.filter(function (item) {
      return keyword.length === 0 || item.toLowerCase().includes(keyword);
    });
    history.replaceChildren();
    if (visible.length === 0) {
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
        apply();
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
      if (ticket !== renderTicket) {
        return;
      }
      render();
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
      spacer.appendChild(buildRow(rows[index]));
    }
  }

  function buildRow(row) {
    const line = document.createElement("div");
    line.className = "row " + (row.level || "I");
    const lineNo = document.createElement("span");
    lineNo.className = "line-no";
    lineNo.textContent = String(row.lineNumber);
    line.appendChild(lineNo);
    line.appendChild(document.createTextNode(row.text));
    line.addEventListener("click", function () {
      vscode.postMessage({ type: "openLine", lineNumber: row.lineNumber });
    });
    return line;
  }
})();
