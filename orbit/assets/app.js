(function () {
  "use strict";

  var API_BASE = "https://api.mistral.ai";
  var API_URL = API_BASE + "/v1/chat/completions";
  var MODEL = "mistral-small-latest";
  var KEY_STORAGE = "orbit_mistral_api_key";
  var THEME_STORAGE = "orbit_theme";
  var SESSIONS_STORAGE = "orbit_sessions";

  var FACE_CREAM = "#F3EEE3";

  var AGENTS = [
    { id: "planner", role: "プランナー", name: "ミオ", hood: "#5B7A9D", task: "全体の企画と構成をまとめる" },
    { id: "researcher", role: "リサーチャー", name: "ソラ", hood: "#6E9182", task: "必要な情報を調査して整理する" },
    { id: "writer", role: "ライター", name: "ユイ", hood: "#C98A4B", task: "成果物の本文ドラフトを書く" },
    { id: "reviewer", role: "レビュアー", name: "レイ", hood: "#8A8F98", task: "内容をチェックして改善点を指摘する" },
    { id: "summary", role: "まとめ役", name: "ノア", hood: "#E3DCC9", task: "全体を統合して成果物にまとめる" }
  ];

  var el = {
    layout: document.getElementById("appLayout"),
    searchInput: document.getElementById("searchInput"),
    newChatBtn: document.getElementById("newChatBtn"),
    contactList: document.getElementById("contactList"),
    sessionList: document.getElementById("sessionList"),
    backBtn: document.getElementById("backBtn"),
    chatAvatar: document.getElementById("chatAvatar"),
    chatTitle: document.getElementById("chatTitle"),
    demoBadge: document.getElementById("demoBadge"),
    apiChip: document.getElementById("apiChip"),
    emptyState: document.getElementById("emptyState"),
    conversation: document.getElementById("conversation"),
    timeline: document.getElementById("timeline"),
    chatScroll: document.getElementById("chatScroll"),
    errorArea: document.getElementById("errorArea"),
    goalInput: document.getElementById("goalInput"),
    runButton: document.getElementById("runButton"),
    sidebar: document.getElementById("sidebar"),
    sidebarOverlay: document.getElementById("sidebarOverlay"),
    themeToggle: document.getElementById("themeToggle"),
    themeIcon: document.getElementById("themeIcon"),
    openSettings: document.getElementById("openSettings"),
    settingsModal: document.getElementById("settingsModal"),
    apiKeyInput: document.getElementById("apiKeyInput"),
    keyStatus: document.getElementById("keyStatus"),
    saveKey: document.getElementById("saveKey"),
    clearKey: document.getElementById("clearKey")
  };

  var state = {
    apiKey: "",
    current: null,
    direct: {},
    goal: "",
    agents: [],
    deliverableText: "",
    approved: false,
    messages: [],
    sessionId: null,
    running: false,
    stopping: false,
    abort: null,
    render: { lastAgentId: null, lastStatus: null }
  };

  var ICON_SEND = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  var ICON_STOP = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';

  function hoodAvatarSVG(hood, size) {
    var isCream = hood === "#E3DCC9";
    var face = isCream ? "#FBF9F3" : FACE_CREAM;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true">'
      + '<path d="M9 60c0-11.5 10.3-19 23-19s23 7.5 23 19z" fill="' + hood + '"/>'
      + '<circle cx="32" cy="27" r="21" fill="' + hood + '"/>'
      + '<path d="M25 8c-1-6 6-9 8-4 2-5 9-2 7 4-3-2-12-2-15 0z" fill="' + hood + '"/>'
      + '<ellipse cx="32" cy="30" rx="15" ry="14.5" fill="' + face + '"/>'
      + '<circle cx="26.5" cy="31.5" r="2.1" fill="#1E1B16"/>'
      + '<circle cx="37.5" cy="31.5" r="2.1" fill="#1E1B16"/>'
      + '</svg>';
  }

  function getStoredKey() {
    try {
      return window.localStorage.getItem(KEY_STORAGE) || "";
    } catch (e) {
      return "";
    }
  }

  function storeKey(key) {
    try {
      if (key) {
        window.localStorage.setItem(KEY_STORAGE, key);
      } else {
        window.localStorage.removeItem(KEY_STORAGE);
      }
    } catch (e) {
      /* localStorage unavailable: session-only key */
    }
  }

  function getStoredThemeRaw() {
    try {
      return window.localStorage.getItem(THEME_STORAGE) || "";
    } catch (e) {
      return "";
    }
  }

  function isDemo() {
    return !state.apiKey;
  }

  function updateModeIndicators() {
    var demo = isDemo();
    el.demoBadge.hidden = !demo;
    el.apiChip.hidden = demo;
  }

  function currentTheme() {
    var stored = getStoredThemeRaw();
    if (stored === "dark" || stored === "light") {
      return stored;
    }
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    if (el.themeIcon) {
      el.themeIcon.textContent = theme === "dark" ? "☀" : "☾";
    }
  }

  el.themeToggle.addEventListener("click", function () {
    var next = currentTheme() === "dark" ? "light" : "dark";
    try {
      window.localStorage.setItem(THEME_STORAGE, next);
    } catch (e) {}
    applyTheme(next);
  });

  if (window.matchMedia) {
    var media = window.matchMedia("(prefers-color-scheme: dark)");
    var onSystemChange = function () {
      if (!getStoredThemeRaw()) {
        applyTheme(currentTheme());
      }
    };
    if (media.addEventListener) {
      media.addEventListener("change", onSystemChange);
    } else if (media.addListener) {
      media.addListener(onSystemChange);
    }
  }

  function showError(title, detail) {
    el.errorArea.innerHTML = "";
    var banner = document.createElement("div");
    banner.className = "error-banner";

    var text = document.createElement("div");
    var t = document.createElement("span");
    t.className = "error-banner-title";
    t.textContent = title;
    text.appendChild(t);
    if (detail) {
      var d = document.createElement("span");
      d.className = "error-banner-detail";
      d.textContent = detail;
      text.appendChild(d);
    }

    var close = document.createElement("button");
    close.className = "error-close";
    close.type = "button";
    close.setAttribute("aria-label", "閉じる");
    close.textContent = "×";
    close.addEventListener("click", function () {
      banner.remove();
    });

    banner.appendChild(text);
    banner.appendChild(close);
    el.errorArea.appendChild(banner);
  }

  function clearError() {
    el.errorArea.innerHTML = "";
  }

  function mapHttpError(status) {
    switch (status) {
      case 401:
      case 403:
        return { title: "APIキーが無効です。設定を確認してください", detail: "「APIキー設定」から正しいキーを保存し直すか、キーを削除してデモモードをお試しください。" };
      case 402:
        return { title: "Mistralのクレジット不足です", detail: "Mistralコンソールでクレジットを追加するか、デモモードをお試しください。" };
      case 429:
        return { title: "リクエスト制限中です。少し待ってから再試行してください", detail: "しばらく待ってからもう一度お試しください。" };
      case 500:
      case 502:
      case 503:
        return { title: "Mistralのサーバーでエラーが発生しました", detail: "しばらく待ってから再試行してください。" };
      default:
        return { title: "APIリクエストに失敗しました (HTTP " + status + ")", detail: "設定を確認するか、しばらく待ってから再試行してください。" };
    }
  }

  function truncate(text, max) {
    if (!text) {
      return "";
    }
    return text.length > max ? text.slice(0, max - 1) + "…" : text;
  }

  var WEEKDAY_LABELS = ["日曜", "月曜", "火曜", "水曜", "木曜", "金曜", "土曜"];

  function startOfDay(ts) {
    var d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  function formatSidebarTime(ts) {
    var d = new Date(ts);
    var now = new Date();
    var today = startOfDay(now.getTime());
    var that = startOfDay(ts);
    var pad = function (n) { return String(n).padStart(2, "0"); };
    if (that === today) {
      return pad(d.getHours()) + ":" + pad(d.getMinutes());
    }
    if (that === today - 24 * 60 * 60 * 1000) {
      return "昨日";
    }
    if (ts > today - 6 * 24 * 60 * 60 * 1000) {
      return WEEKDAY_LABELS[d.getDay()];
    }
    return (d.getMonth() + 1) + "/" + d.getDate();
  }

  function currentContact() {
    return state.current && state.current.type === "contact"
      ? AGENTS.find(function (a) { return a.id === state.current.id; })
      : null;
  }

  function isTeamView() {
    return !!(state.current && state.current.type === "team");
  }

  function scrollTop() {
    el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
  }

  function setHeader(hood, name) {
    el.chatAvatar.innerHTML = hoodAvatarSVG(hood, 34);
    el.chatTitle.textContent = name;
  }

  function setPlaceholder(text) {
    el.goalInput.setAttribute("placeholder", text);
  }

  function updateSendState() {
    if (state.running) {
      el.runButton.disabled = false;
      return;
    }
    el.runButton.disabled = !el.goalInput.value.trim();
  }

  function setRunning(running) {
    state.running = running;
    el.runButton.innerHTML = running ? ICON_STOP : ICON_SEND;
    el.runButton.setAttribute("aria-label", running ? "停止" : "送信");
    updateSendState();
  }

  function markViewOpen() {
    el.emptyState.hidden = true;
    el.conversation.hidden = false;
    el.layout.classList.add("chat-open");
    if (window.innerWidth > 640) {
      el.goalInput.focus();
    }
  }

  function clearTimeline() {
    el.timeline.innerHTML = "";
    state.render.lastAgentId = null;
    state.render.lastStatus = null;
  }

  function addUserBubble(text, opts) {
    opts = opts || {};
    var msg = document.createElement("div");
    msg.className = "msg msg-user";
    var bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    msg.appendChild(bubble);

    if (state.render.lastStatus) {
      state.render.lastStatus.remove();
      state.render.lastStatus = null;
    }
    if (!opts.silentStatus) {
      var status = document.createElement("span");
      status.className = "msg-status";
      status.textContent = "配信済み";
      msg.appendChild(status);
      state.render.lastStatus = status;
    }

    el.timeline.appendChild(msg);
    scrollTop();
    return bubble;
  }

  function markDelivered() {
    if (state.render.lastStatus) {
      state.render.lastStatus.textContent = "既読";
    }
  }

  function addAgentBubble(agent, text) {
    var groupStart = state.render.lastAgentId !== agent.id;
    state.render.lastAgentId = agent.id;

    var msg = document.createElement("div");
    msg.className = "msg msg-agent" + (groupStart ? " is-group-start" : " is-group-continue");

    var main = document.createElement("div");
    main.className = "msg-agent-main";

    if (groupStart) {
      var name = document.createElement("div");
      name.className = "msg-agent-name";
      name.textContent = agent.name;
      main.appendChild(name);
    }

    var bubble = document.createElement("div");
    bubble.className = "bubble";
    if (text) {
      bubble.textContent = text;
    }
    main.appendChild(bubble);

    var avatar = document.createElement("span");
    avatar.className = "msg-avatar";
    avatar.innerHTML = hoodAvatarSVG(agent.hood, 26);

    msg.appendChild(avatar);
    msg.appendChild(main);
    el.timeline.appendChild(msg);
    scrollTop();
    return bubble;
  }

  function addTypingBubble(agent) {
    var bubble = addAgentBubble(agent, "");
    bubble.classList.add("is-typing");
    var i;
    for (i = 0; i < 3; i++) {
      bubble.appendChild(document.createElement("i"));
    }
    scrollTop();
    return bubble;
  }

  function fillBubble(bubble, text) {
    bubble.classList.remove("is-typing");
    bubble.innerHTML = "";
    bubble.textContent = text;
    scrollTop();
  }

  function setAgentStatus(agentId, status) {
    var agent = state.agents.find(function (a) { return a.id === agentId; });
    if (agent) {
      agent.status = status;
    }
    var statusEl = document.getElementById("planStatus-" + agentId);
    if (statusEl) {
      statusEl.textContent = status;
      statusEl.className = "plan-status" + (status === "作業中" ? " is-working" : status === "完了" ? " is-done" : "");
    }
  }

  function addSystemMessage(text) {
    state.render.lastAgentId = null;
    var msg = document.createElement("div");
    msg.className = "msg msg-system";
    msg.textContent = text;
    el.timeline.appendChild(msg);
    scrollTop();
  }

  function renderPlan(agents) {
    var old = document.getElementById("planCard");
    if (old) {
      old.remove();
    }
    if (!agents.length) {
      return;
    }
    var card = document.createElement("div");
    card.className = "plan-card";
    card.id = "planCard";

    var head = document.createElement("div");
    head.className = "plan-head";
    var label = document.createElement("span");
    label.className = "plan-label";
    label.textContent = "計画";
    var count = document.createElement("span");
    count.className = "plan-count";
    count.textContent = agents.length + "タスク";
    head.appendChild(label);
    head.appendChild(count);

    var rows = document.createElement("div");
    rows.className = "plan-rows";
    agents.forEach(function (agent) {
      var row = document.createElement("div");
      row.className = "plan-row";

      var avatar = document.createElement("span");
      avatar.className = "plan-avatar";
      avatar.id = "planAvatar-" + agent.id;
      avatar.innerHTML = hoodAvatarSVG(agent.hood, 22);

      var name = document.createElement("span");
      name.className = "plan-agent";
      name.textContent = agent.name;

      var task = document.createElement("span");
      task.className = "plan-task";
      task.textContent = agent.title;

      var status = document.createElement("span");
      status.className = "plan-status";
      status.id = "planStatus-" + agent.id;
      status.textContent = agent.status || "待機";

      row.appendChild(avatar);
      row.appendChild(name);
      row.appendChild(task);
      row.appendChild(status);
      rows.appendChild(row);
    });

    card.appendChild(head);
    card.appendChild(rows);
    el.timeline.appendChild(card);
    state.render.lastAgentId = null;
    scrollTop();
  }

  function addLog(entry) {
    state.messages.push(entry);
  }

  function resetRunState() {
    state.agents = [];
    state.deliverableText = "";
    state.approved = false;
    state.messages = [];
    state.sessionId = null;
  }

  function showEmptyPane() {
    if (state.running) {
      return;
    }
    clearError();
    resetRunState();
    state.current = null;
    el.emptyState.hidden = false;
    el.conversation.hidden = true;
    el.layout.classList.remove("chat-open");
    setHeader("#E3DCC9", "ORBIT");
    el.goalInput.value = "";
    updateSendState();
    renderSidebar();
  }

  function agentById(id) {
    return AGENTS.find(function (a) { return a.id === id; });
  }

  function openNewTeam() {
    if (state.running) {
      return;
    }
    clearError();
    resetRunState();
    state.current = { type: "team", id: null, pendingGoal: true };
    markViewOpen();
    setHeader("#E3DCC9", "新しいチーム");
    setPlaceholder("チームの目標を入力");
    clearTimeline();
    el.goalInput.value = "";
    updateSendState();
    addAgentBubble(agentById("summary"), "チームの目標を教えてください。送信すると、メンバー5人で分担して動き出します。");
    renderSidebar();
  }

  function openContact(id) {
    if (state.running) {
      return;
    }
    var contact = agentById(id);
    if (!contact) {
      return;
    }
    clearError();
    resetRunState();
    state.current = { type: "contact", id: id };
    markViewOpen();
    setHeader(contact.hood, contact.name);
    setPlaceholder("メッセージを入力");
    clearTimeline();
    el.goalInput.value = "";
    updateSendState();
    if (!state.direct[id] || !state.direct[id].length) {
      state.direct[id] = [{ who: "agent", text: DIRECT_GREETINGS[id] }];
    }
    state.direct[id].forEach(function (entry) {
      if (entry.who === "user") {
        addUserBubble(entry.text, { silentStatus: true });
      } else {
        addAgentBubble(contact, entry.text);
      }
    });
    renderSidebar();
  }

  function closeSidebar() {
    el.sidebar.classList.remove("is-open");
    el.sidebarOverlay.classList.remove("is-open");
  }

  function showChatOnMobile() {
    el.sidebar.classList.remove("is-open");
    el.sidebarOverlay.classList.remove("is-open");
  }

  function getSessions() {
    try {
      var raw = window.localStorage.getItem(SESSIONS_STORAGE);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function persistSessions(list) {
    try {
      window.localStorage.setItem(SESSIONS_STORAGE, JSON.stringify(list));
    } catch (e) {
      /* storage unavailable */
    }
  }

  function lastPreviewOf(messages, fallback) {
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i].kind === "agent" && messages[i].text) {
        return truncate(String(messages[i].text).replace(/\s+/g, " "), 44);
      }
    }
    return truncate(fallback, 44);
  }

  function saveSession() {
    if (!state.goal) {
      return;
    }
    if (!state.sessionId) {
      state.sessionId = Date.now();
    }
    var entry = {
      id: state.sessionId,
      ts: Date.now(),
      goal: state.goal,
      mode: isDemo() ? "デモ" : "API",
      approved: state.approved,
      unread: false,
      preview: lastPreviewOf(state.messages, state.goal),
      plan: state.agents.map(function (a) {
        return { id: a.id, role: a.role, name: a.name, title: a.title };
      }),
      messages: state.messages,
      deliverable: state.deliverableText
    };
    var list = getSessions().filter(function (s) {
      return s.id !== state.sessionId;
    });
    list.unshift(entry);
    persistSessions(list.slice(0, 20));
    renderSidebar();
  }

  function markSessionRead(id) {
    var list = getSessions();
    var changed = false;
    list.forEach(function (s) {
      if (s.id === id && s.unread) {
        s.unread = false;
        changed = true;
      }
    });
    if (changed) {
      persistSessions(list);
    }
  }

  function seedSessions() {
    var list = getSessions();
    if (list.length) {
      return;
    }
    var now = Date.now();
    var yesterdayNoon = new Date();
    yesterdayNoon.setDate(yesterdayNoon.getDate() - 1);
    yesterdayNoon.setHours(12, 0, 0, 0);
    var yesterdayTs = yesterdayNoon.getTime();
    var openGoal = "新カフェのオープンキャンペーン企画";
    var weeklyGoal = "週次報告のテンプレートを整理したい";
    var openDeliverable = "# 「" + openGoal + "」実行プラン\n\n## 1. 目的とターゲット\n- オープン時期の集客と認知の定着\n- 近隣在住の20〜40代\n\n## 2. 施策\n1. 来店特典: 先着でドリンク1杯プレゼント\n2. SNS投稿企画: ハッシュタグ投稿でデザート1点進呈\n3. コラボ企画: 近隣店舗との限定コラボメニュー\n\n## 3. 効果測定(KPI)\n- 来店者数(前週比)\n- ハッシュタグ投稿数";
    var weeklyDeliverable = "# 週次報告テンプレート\n\n## 今週の結果\n- 先週からの変化と理由を1〜3行で\n\n## 数値サマリ\n- 主要KPIと前週比\n\n## 来週の予定\n- 優先タスク2〜3件と担当";
    var seedPlan = [
      { id: "planner", role: "プランナー", name: "ミオ", title: "全体の企画と構成をまとめる" },
      { id: "researcher", role: "リサーチャー", name: "ソラ", title: "必要な情報を調査して整理する" },
      { id: "writer", role: "ライター", name: "ユイ", title: "成果物の本文ドラフトを書く" },
      { id: "reviewer", role: "レビュアー", name: "レイ", title: "内容をチェックして改善点を指摘する" },
      { id: "summary", role: "まとめ役", name: "ノア", title: "全体を統合して成果物にまとめる" }
    ];
    persistSessions([
      {
        id: yesterdayTs,
        ts: yesterdayTs,
        goal: openGoal,
        mode: "デモ",
        approved: true,
        unread: true,
        preview: "各メンバーの成果を統合して、成果物にまとめました。カードから確認・ダウンロードできます。",
        plan: seedPlan,
        messages: [
          { kind: "agent", name: "ノア", role: "まとめ役", text: "各メンバーの成果を統合して、成果物にまとめました。カードから確認・ダウンロードできます。" }
        ],
        deliverable: openDeliverable
      },
      {
        id: now - 3 * 24 * 60 * 60 * 1000,
        ts: now - 3 * 24 * 60 * 60 * 1000,
        goal: weeklyGoal,
        mode: "デモ",
        approved: false,
        unread: false,
        preview: "報告の型を「結果 / 数値 / 来週の予定」の3項目に整理しました。",
        plan: seedPlan,
        messages: [
          { kind: "agent", name: "ソラ", role: "リサーチャー", text: "報告の型を「結果 / 数値 / 来週の予定」の3項目に整理しました。" }
        ],
        deliverable: weeklyDeliverable
      }
    ]);
  }

  function restoreSession(id) {
    if (state.running) {
      return;
    }
    var session = getSessions().find(function (s) {
      return s.id === id;
    });
    if (!session) {
      return;
    }
    state.sessionId = session.id;
    state.goal = session.goal;
    state.approved = !!session.approved;
    state.deliverableText = session.deliverable || "";
    state.messages = Array.isArray(session.messages) ? session.messages : [];
    state.current = { type: "team", id: id, pendingGoal: false };

    markSessionRead(id);
    clearError();
    markViewOpen();
    setHeader("#E3DCC9", state.goal);
    setPlaceholder("メッセージを入力");
    clearTimeline();

    addUserBubble(state.goal, { silentStatus: true });
    state.agents = (session.plan || []).map(function (a) {
      var known = agentById(a.id);
      return { id: a.id, role: a.role, name: a.name, hood: known ? known.hood : "#8A8F98", title: a.title, status: "完了" };
    });
    renderPlan(state.agents);
    state.messages.forEach(function (entry) {
      if (entry.kind === "agent") {
        var known = AGENTS.find(function (a) { return a.name === entry.name; });
        var agent = known || { id: "unknown", name: entry.name, hood: "#8A8F98", role: entry.role };
        addAgentBubble(agent, entry.text);
      } else if (entry.kind === "system") {
        addSystemMessage(entry.text);
      }
    });
    if (state.deliverableText) {
      var summarizer = state.agents.find(function (a) { return a.id === "summary"; }) || agentById("summary");
      addDeliverableCard(summarizer, state.deliverableText, state.approved);
    }
    renderSidebar();
    scrollTop();
  }

  function extractJsonArray(text) {
    var start = text.indexOf("[");
    var end = text.lastIndexOf("]");
    if (start === -1 || end === -1 || end <= start) {
      return null;
    }
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch (e) {
      return null;
    }
  }

  function fallbackTasks() {
    return [
      { role: "プランナー", title: "全体の企画と進め方をまとめる" },
      { role: "リサーチャー", title: "必要な情報を調査して整理する" },
      { role: "ライター", title: "成果物の本文ドラフトを書く" },
      { role: "レビュアー", title: "内容をチェックして改善点を指摘する" }
    ];
  }

  async function callMistral(messages, useStream, onDelta, signal) {
    var response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + state.apiKey
        },
        body: JSON.stringify({
          model: MODEL,
          messages: messages,
          stream: !!useStream
        }),
        signal: signal || undefined
      });
    } catch (fetchErr) {
      if (fetchErr && fetchErr.name === "AbortError") {
        var cancelled = new Error("stopped");
        cancelled.cancelled = true;
        throw cancelled;
      }
      var netErr = new Error("ネットワークエラーでAPIに接続できませんでした");
      netErr.handled = true;
      throw netErr;
    }

    if (!response.ok) {
      var mapped = mapHttpError(response.status);
      var err = new Error(mapped.title);
      err.handled = true;
      err.detail = mapped.detail;
      throw err;
    }

    if (!useStream) {
      var data = await response.json();
      return data.choices[0].message.content;
    }

    var reader = response.body.getReader();
    var decoder = new TextDecoder("utf-8");
    var buffer = "";
    var full = "";

    while (true) {
      var chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      buffer += decoder.decode(chunk.value, { stream: true });
      var lines = buffer.split("\n");
      buffer = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.charAt(0) === ":") {
          continue;
        }
        if (line.indexOf("data:") !== 0) {
          continue;
        }
        var payload = line.slice(5).trim();
        if (payload === "[DONE]") {
          continue;
        }
        try {
          var json = JSON.parse(payload);
          var delta = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content;
          if (delta) {
            full += delta;
            if (onDelta) {
              onDelta(full);
            }
          }
        } catch (e) {
          /* ignore malformed keep-alive chunks */
        }
      }
    }
    return full;
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function checkStop() {
    if (state.stopping) {
      var e = new Error("stopped");
      e.cancelled = true;
      throw e;
    }
  }

  var DEMO_SCRIPT = {
    "プランナー": function (goal) {
      return "企画書「" + goal + "」の全体構成をまとめました。\n\n1. ターゲットと目的の整理\n2. 実施期間と条件の設定\n3. キャンペーン施策3案\n4. 効果測定の指標(KPI)\n\n次の担当者に、この構成をもとにした調査と執筆をお願いしました。";
    },
    "リサーチャー": function (goal) {
      return "「" + goal + "」に必要な情報を調査し、整理しました。\n\n- 類似の取り組みでは、来店特典とSNS連動企画の組み合わせが効果的という傾向\n- 開催期間は2〜3週間が無理が出にくく、効果測定もしやすい\n- 認知獲得には開始前のティザー告知が重要\n\nこの前提をもとに、文案づくりを進めてもらいます。";
    },
    "ライター": function (goal) {
      return "「" + goal + "」の告知文ドラフトを作成しました。\n\nキャッチコピー:\n「はじめの一杯を、特別に。」\n\n告知文(短縮版):\nオープンを記念して、先着でドリンク1杯をプレゼント。期間限定のスペシャルメニューも登場します。\n\n告知文(詳細版):\nオープン初日から3週間、来店特典・SNS投稿企画・コラボメニューの3本立てで実施します。投稿ハッシュタグは #はじめの一杯 を使用します。";
    },
    "レビュアー": function () {
      return "全体のレビューが完了しました。\n\n- 構成: 目的→施策→測定の順で一貫しており、問題なし\n- 文案: 対象読者に響くトーンで、法的・表現上の問題もなし\n- 改善点: KPIに「リピート来店率」を加えると、施策後の振り返りがしやすくなります\n\n上記1点を修正のうえ、まとめ役へ引き継ぎます。";
    }
  };

  var DEMO_SUMMARY_MESSAGE = "各メンバーの成果を統合して、成果物にまとめました。以下のカードから確認・ダウンロードできます。";

  var DEMO_DELIVERABLE = function (goal) {
    return "# 「" + goal + "」実行プラン\n\n## 1. 目的とターゲット\n- 目的: オープン時期の集客と認知の定着\n- ターゲット: 近隣在住の20〜40代、SNSで店舗情報を収集する層\n\n## 2. 実施期間\n- 期間: オープン初日から3週間\n- 前段: 開始1週間前にティザー告知を開始\n\n## 3. 施策\n1. 来店特典: 先着でドリンク1杯プレゼント(キャッチコピー「はじめの一杯を、特別に。」)\n2. SNS投稿企画: ハッシュタグ #はじめの一杯 の投稿でデザートを1点進呈\n3. コラボ企画: 近隣店舗との限定コラボメニューを週替わりで投入\n\n## 4. 効果測定(KPI)\n- 来店者数(前週比)\n- ハッシュタグ投稿数\n- リピート来店率\n\n## 5. ふりかえり\n- 期間終了後にKPIを振り返り、次の常設施策につなげる";
  };

  function demoAgentsFor() {
    var tasks = [
      { id: "planner", role: "プランナー", title: "全体の企画と構成をまとめる" },
      { id: "researcher", role: "リサーチャー", title: "必要な情報を調査して整理する" },
      { id: "writer", role: "ライター", title: "成果物の本文ドラフトを書く" },
      { id: "reviewer", role: "レビュアー", title: "内容をチェックして改善点を指摘する" },
      { id: "summary", role: "まとめ役", title: "全体を統合して成果物にまとめる" }
    ];
    return tasks.map(function (task) {
      var known = agentById(task.id);
      return {
        id: task.id,
        role: task.role,
        title: task.title,
        name: known.name,
        hood: known.hood,
        status: "待機"
      };
    });
  }

  function agentNameForRole(role) {
    var map = {
      "プランナー": "ミオ",
      "企画": "ミオ",
      "リサーチャー": "ソラ",
      "リサーチ": "ソラ",
      "調査": "ソラ",
      "ライター": "ユイ",
      "執筆": "ユイ",
      "文章": "ユイ",
      "レビュアー": "レイ",
      "レビュー": "レイ",
      "校正": "レイ",
      "まとめ": "ノア",
      "まとめ役": "ノア",
      "編集長": "ノア"
    };
    var clean = (role || "").replace(/\s+/g, "");
    if (map[clean]) {
      return map[clean];
    }
    for (var key in map) {
      if (clean.indexOf(key) !== -1) {
        return map[key];
      }
    }
    return clean ? clean : "エージェント";
  }

  function hoodForRole(role) {
    var name = agentNameForRole(role);
    var known = AGENTS.find(function (a) { return a.name === name; });
    return known ? known.hood : "#8A8F98";
  }

  var DIRECT_GREETINGS = {
    planner: "こんにちは、プランナーのミオです。企画の相談でしたら、やりたいことをそのまま送ってください。",
    researcher: "こんにちは、リサーチャーのソラです。調べたいテーマを送ってください。背景・事例・数字の3方向から整理します。",
    writer: "こんにちは、ライターのユイです。文章にしたい内容や読み手のイメージを送ってください。",
    reviewer: "こんにちは、レビュアーのレイです。資料や下書きを送っていただければ、正確さ・読みやすさ・一貫性の3観点でレビューします。",
    summary: "こんにちは、まとめ役のノアです。メンバー全員で動かしたい目標があれば、作成ボタンから新しいチームを作ってください。"
  };

  var DIRECT_REPLIES = {
    planner: function (text) {
      return "「" + truncate(text, 18) + "」ですね。企画の観点で整理してみます。\n\n1. 目的とターゲットの確認\n2. 骨子案の作成\n3. スケジュールと役割分担\n\nまずは目的の認識合わせから進めましょう。全員で動かす場合は、作成ボタンから新しいチームを作ってください。";
    },
    researcher: function (text) {
      return "「" + truncate(text, 18) + "」について調べて整理します。\n\n- 類似事例の傾向\n- 参考になりそうなデータ\n- 気をつけたい注意点\n\n優先したい切り口があれば、続けて教えてください。";
    },
    writer: function (text) {
      return "「" + truncate(text, 18) + "」の文章化を担当します。\n\nまずはドラフトを1案用意します。トーンや読み手の希望(丁寧・カジュアルなど)があれば、それに合わせて調整します。";
    },
    reviewer: function (text) {
      return "「" + truncate(text, 18) + "」を確認しますね。\n\nレビュー観点は「正確さ・読みやすさ・一貫性」の3つです。対象の資料や下書きを共有してもらえれば、具体的な改善点を返します。";
    },
    summary: function (text) {
      return "「" + truncate(text, 18) + "」ですね。全体の進行をサポートします。\n\nメンバー全員で動かしたい場合は、リスト上部の作成ボタンから新しいチームを作ると、5人で分担して進めます。";
    }
  };

  async function runDirectDemo(contact, text) {
    var bubble = addTypingBubble(contact);
    await sleep(900);
    checkStop();
    var reply = DIRECT_REPLIES[contact.id]
      ? DIRECT_REPLIES[contact.id](text)
      : "「" + truncate(text, 18) + "」を受け付けました。";
    fillBubble(bubble, reply);
    state.direct[contact.id].push({ who: "agent", text: reply });
  }

  async function runDirectApi(contact, text) {
    var controller = new AbortController();
    state.abort = controller;
    var bubble = addTypingBubble(contact);
    var history = (state.direct[contact.id] || []).map(function (entry) {
      return { role: entry.who === "user" ? "user" : "assistant", content: entry.text };
    });
    var messages = [
      {
        role: "system",
        content: "あなたは「" + contact.name + "」。ORBITワークスペースのAIチームメイトで、役割は「" + contact.role + "」です。自分の役割に徹し、チームメイトが読みやすい日本語で、具体的で実用的なアウトプットを返してください。"
      }
    ].concat(history.slice(-10), [{ role: "user", content: text }]);

    var full = "";
    try {
      full = await callMistral(messages, true, function (progress) {
        if (bubble.classList.contains("is-typing")) {
          bubble.classList.remove("is-typing");
          bubble.innerHTML = "";
        }
        bubble.textContent = progress;
        scrollTop();
      }, controller.signal);
    } catch (e) {
      bubble.remove();
      state.render.lastAgentId = null;
      throw e;
    }
    checkStop();
    if (!full) {
      var emptyErr = new Error("APIから空の応答が返りました。もう一度お試しください");
      emptyErr.handled = true;
      throw emptyErr;
    }
    fillBubble(bubble, full);
    state.direct[contact.id].push({ who: "agent", text: full });
  }

  async function runDemo(goal) {
    var agents = demoAgentsFor();
    state.agents = agents;
    renderPlan(agents);
    addLog({ kind: "plan", plan: agents.map(function (a) { return { id: a.id, role: a.role, name: a.name, title: a.title }; }) });

    await sleep(500);
    checkStop();

    for (var i = 0; i < 4; i++) {
      var agent = agents[i];
      setAgentStatus(agent.id, "作業中");
      var bubble = addTypingBubble(agent);
      await sleep(800);
      checkStop();
      var text = DEMO_SCRIPT[agent.role]
        ? DEMO_SCRIPT[agent.role](goal)
        : "「" + goal + "」の担当タスク「" + agent.title + "」を完了しました。";
      fillBubble(bubble, text);
      addLog({ kind: "agent", name: agent.name, role: agent.role, text: text });
      markDelivered();
      setAgentStatus(agent.id, "完了");
      await sleep(350);
      checkStop();
    }

    var summarizer = agents[4];
    setAgentStatus(summarizer.id, "作業中");
    var summaryBubble = addTypingBubble(summarizer);
    await sleep(700);
    checkStop();
    fillBubble(summaryBubble, DEMO_SUMMARY_MESSAGE);
    addLog({ kind: "agent", name: summarizer.name, role: summarizer.role, text: DEMO_SUMMARY_MESSAGE });
    markDelivered();

    await sleep(400);
    checkStop();

    var deliverableText = DEMO_DELIVERABLE(goal);
    state.deliverableText = deliverableText;
    addDeliverableCard(summarizer, deliverableText, false);
    setAgentStatus(summarizer.id, "完了");
  }

  async function runApi(goal) {
    var controller = new AbortController();
    state.abort = controller;

    var decomposeMessages = [
      {
        role: "system",
        content: "あなたはワークスペースのオーケストレーターです。ユーザーの目標を、実行可能なタスクに分解してください。出力は必ず次のJSON形式のみ(説明文は不要): [{\"role\":\"役割名(日本語3〜6文字)\",\"title\":\"この役割が担う具体的なタスク(日本語)\"}] タスクは3〜4個。最後の統合はまとめ役が行うため、まとめ役は含めないでください。"
      },
      {
        role: "user",
        content: "目標: " + goal
      }
    ];

    var raw = await callMistral(decomposeMessages, false, null, controller.signal);
    checkStop();

    var parsed = extractJsonArray(raw);
    var tasks = Array.isArray(parsed) && parsed.length
      ? parsed.filter(function (t) { return t && t.role && t.title; }).slice(0, 4)
      : fallbackTasks();
    if (!tasks.length) {
      tasks = fallbackTasks();
    }

    var agents = tasks.map(function (task, index) {
      var name = agentNameForRole(String(task.role));
      var known = AGENTS.find(function (a) { return a.name === name; });
      return {
        id: "a" + index,
        role: String(task.role),
        title: String(task.title),
        name: name,
        hood: known ? known.hood : hoodForRole(String(task.role)),
        status: "待機"
      };
    });
    var summarizerKnown = agentById("summary");
    agents.push({ id: "summary", role: "まとめ役", name: "ノア", hood: summarizerKnown.hood, title: "全体を統合して成果物にまとめる", status: "待機" });
    state.agents = agents;
    renderPlan(agents);
    addLog({ kind: "plan", plan: agents.map(function (a) { return { id: a.id, role: a.role, name: a.name, title: a.title }; }) });
    addSystemMessage("目標を " + (agents.length - 1) + " つのタスクに分解し、まとめ役とあわせて " + agents.length + " 人のチームで作業します。");

    var context = [];
    for (var i = 0; i < agents.length - 1; i++) {
      var agent = agents[i];
      setAgentStatus(agent.id, "作業中");
      var bubble = addTypingBubble(agent);

      var historyText = context.length
        ? context.map(function (c) { return "【" + c.role + "(" + c.name + ")の出力】\n" + c.text; }).join("\n\n")
        : "(まだ完了したタスクはありません。あなたが最初の担当です。)";

      var messages = [
        {
          role: "system",
          content: "あなたは「" + agent.name + "」。ORBITワークスペースのAIチームメイトで、役割は「" + agent.role + "」です。自分の役割に徹し、チームメイトが読みやすい日本語で、具体的で実用的なアウトプットを返してください。"
        },
        {
          role: "user",
          content: "チームの目標: " + goal + "\n\nあなたの担当タスク: " + agent.title + "\n\nこれまでのチームメイトの出力:\n" + historyText + "\n\n上記を踏まえて、あなたの担当タスクを実行してください。"
        }
      ];

      var text = "";
      try {
        text = await callMistral(messages, true, function (full) {
          if (bubble.classList.contains("is-typing")) {
            bubble.classList.remove("is-typing");
            bubble.innerHTML = "";
          }
          bubble.textContent = full;
          scrollTop();
        }, controller.signal);
      } catch (e) {
        setAgentStatus(agent.id, "待機");
        throw e;
      }
      checkStop();

      if (!text) {
        var emptyErr = new Error("APIから空の応答が返りました。もう一度お試しください");
        emptyErr.handled = true;
        throw emptyErr;
      }
      bubble.textContent = text;
      addLog({ kind: "agent", name: agent.name, role: agent.role, text: text });
      markDelivered();
      context.push({ role: agent.role, name: agent.name, text: text });
      setAgentStatus(agent.id, "完了");
    }

    var summarizer = agents[agents.length - 1];
    setAgentStatus(summarizer.id, "作業中");
    var summaryBubble = addTypingBubble(summarizer);
    fillBubble(summaryBubble, DEMO_SUMMARY_MESSAGE);
    addLog({ kind: "agent", name: summarizer.name, role: summarizer.role, text: DEMO_SUMMARY_MESSAGE });
    markDelivered();

    var summaryMessages = [
      {
        role: "system",
        content: "あなたは「ノア」。ORBITワークスペースのまとめ役です。チームメイトの出力を統合し、重複を除いて、Markdown形式の完成した成果物として1つに仕上げてください。見出し・箇条書きを使い、すぐ使える形にしてください。"
      },
      {
        role: "user",
        content: "チームの目標: " + goal + "\n\nチームメイトの出力:\n" + context.map(function (c) { return "【" + c.role + "(" + c.name + ")】\n" + c.text; }).join("\n\n") + "\n\nこれらを統合した成果物をMarkdownで出力してください。"
      }
    ];

    var card = addDeliverableCard(summarizer, "", false);
    var contentEl = card.content;
    var deliverableText = "";
    try {
      deliverableText = await callMistral(summaryMessages, true, function (full) {
        contentEl.textContent = full;
        scrollTop();
      }, controller.signal);
    } catch (e) {
      setAgentStatus(summarizer.id, "待機");
      throw e;
    }
    checkStop();

    if (!deliverableText) {
      var emptyErr2 = new Error("APIから空の応答が返りました。もう一度お試しください");
      emptyErr2.handled = true;
      throw emptyErr2;
    }

    state.deliverableText = deliverableText;
    contentEl.textContent = deliverableText;
    setAgentStatus(summarizer.id, "完了");
  }

  function addDeliverableCard(agent, text, approved) {
    var card = document.createElement("div");
    card.className = "deliverable";
    card.id = "deliverableCard";

    var head = document.createElement("div");
    head.className = "deliverable-head";
    var label = document.createElement("span");
    label.className = "deliverable-label";
    label.textContent = "成果物";
    var by = document.createElement("span");
    by.className = "deliverable-by";
    by.textContent = agent.role + " · " + agent.name;
    head.appendChild(label);
    head.appendChild(by);

    var title = document.createElement("div");
    title.className = "deliverable-title";
    title.textContent = "「" + state.goal + "」のまとめ";

    var content = document.createElement("div");
    content.className = "deliverable-content";
    content.textContent = text || "";

    var actions = document.createElement("div");
    actions.className = "deliverable-actions";

    var approve = document.createElement("button");
    approve.className = "btn btn-primary btn-sm";
    approve.type = "button";
    approve.textContent = "承認する";
    approve.addEventListener("click", function () {
      state.approved = true;
      card.classList.add("is-approved");
      approve.remove();
      var tag = document.createElement("span");
      tag.className = "approved-tag";
      tag.textContent = "✓ 承認済み";
      actions.insertBefore(tag, actions.firstChild);
      saveSession();
    });

    var download = document.createElement("button");
    download.className = "btn btn-ghost btn-sm";
    download.type = "button";
    download.textContent = "Markdownをダウンロード";
    download.addEventListener("click", function () {
      downloadMarkdown(state.deliverableText);
    });

    actions.appendChild(approve);
    actions.appendChild(download);

    if (approved) {
      card.classList.add("is-approved");
      approve.remove();
      var tag = document.createElement("span");
      tag.className = "approved-tag";
      tag.textContent = "✓ 承認済み";
      actions.insertBefore(tag, actions.firstChild);
    }

    card.appendChild(head);
    card.appendChild(title);
    card.appendChild(content);
    card.appendChild(actions);
    el.timeline.appendChild(card);
    state.render.lastAgentId = null;
    scrollTop();
    return { card: card, content: content };
  }

  function buildMarkdown(text) {
    var now = new Date();
    var lines = [];
    lines.push("# ORBIT 成果物");
    lines.push("");
    lines.push("- 目標: " + state.goal);
    lines.push("- 生成日時: " + now.toLocaleString("ja-JP"));
    lines.push("- モード: " + (isDemo() ? "デモモード" : "Mistral API (" + MODEL + ")"));
    lines.push("- 承認: " + (state.approved ? "承認済み" : "未承認"));
    lines.push("");
    lines.push("---");
    lines.push("");
    lines.push(text);
    return lines.join("\n");
  }

  function downloadMarkdown(text) {
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, "0"); };
    var stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + "-" + pad(now.getHours()) + pad(now.getMinutes());
    var blob = new Blob([buildMarkdown(text)], { type: "text/markdown;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "orbit-deliverable-" + stamp + ".md";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function buildRow(info) {
    var row = document.createElement("button");
    row.type = "button";
    row.className = "contact-row" + (info.active ? " is-active" : "");
    row.setAttribute("data-search", info.search);

    var unread = document.createElement("span");
    unread.className = "unread-dot";
    unread.hidden = !info.unread;
    row.appendChild(unread);

    var avatar = document.createElement("span");
    avatar.className = "row-avatar";
    avatar.innerHTML = hoodAvatarSVG(info.hood, 40);
    row.appendChild(avatar);

    var main = document.createElement("span");
    main.className = "row-main";
    var name = document.createElement("span");
    name.className = "row-name";
    name.textContent = truncate(info.name, 22);
    var preview = document.createElement("span");
    preview.className = "row-preview";
    preview.textContent = info.preview;
    main.appendChild(name);
    main.appendChild(preview);

    var time = document.createElement("span");
    time.className = "row-time";
    time.textContent = info.ts ? formatSidebarTime(info.ts) : "";

    row.appendChild(main);
    row.appendChild(time);

    if (info.id.indexOf("contact:") === 0) {
      row.addEventListener("click", function () {
        openContact(info.id.slice(8));
        showChatOnMobile();
      });
    } else {
      row.addEventListener("click", function () {
        restoreSession(Number(info.id.slice(8)));
        showChatOnMobile();
      });
    }
    return row;
  }

  function applyFilter(rows, query) {
    Array.prototype.forEach.call(rows.children, function (row) {
      var search = row.getAttribute("data-search") || "";
      if (query && search.toLowerCase().indexOf(query) === -1) {
        row.hidden = true;
      }
    });
  }

  function renderSidebar() {
    el.contactList.innerHTML = "";
    el.sessionList.innerHTML = "";
    var query = el.searchInput.value.trim().toLowerCase();

    AGENTS.forEach(function (contact) {
      var log = state.direct[contact.id] || [];
      var last = log.length ? log[log.length - 1].text : contact.role + " · " + contact.task;
      el.contactList.appendChild(buildRow({
        id: "contact:" + contact.id,
        name: contact.name,
        preview: truncate(last.replace(/\s+/g, " "), 44),
        ts: null,
        hood: contact.hood,
        active: state.current && state.current.type === "contact" && state.current.id === contact.id,
        unread: false,
        search: contact.name + " " + contact.role + " " + last
      }));
    });

    getSessions().forEach(function (session) {
      el.sessionList.appendChild(buildRow({
        id: "session:" + session.id,
        name: session.goal,
        preview: session.preview || truncate(session.goal, 44),
        ts: session.ts,
        hood: "#E3DCC9",
        active: isTeamView() && state.current.id === session.id,
        unread: !!session.unread,
        search: session.goal + " " + (session.preview || "")
      }));
    });

    if (!getSessions().length) {
      var p = document.createElement("p");
      p.className = "session-empty";
      p.textContent = "チームの履歴はまだありません。";
      el.sessionList.appendChild(p);
    }

    if (query) {
      applyFilter(el.contactList, query);
      applyFilter(el.sessionList, query);
    }
  }

  async function run() {
    if (state.running) {
      return;
    }
    var text = el.goalInput.value.trim();
    if (!text) {
      return;
    }

    if (state.current && state.current.type === "contact") {
      var contact = currentContact();
      el.goalInput.value = "";
      updateSendState();
      state.direct[contact.id] = state.direct[contact.id] || [];
      state.direct[contact.id].push({ who: "user", text: text });
      addUserBubble(text);
      setRunning(true);
      clearError();
      renderSidebar();
      try {
        if (isDemo()) {
          await runDirectDemo(contact, text);
        } else {
          await runDirectApi(contact, text);
        }
        markDelivered();
      } catch (e) {
        if (e && e.cancelled) {
          markDelivered();
        } else if (e && e.handled) {
          showError(e.message, e.detail);
        } else {
          showError("予期しないエラーが発生しました", e && e.message ? e.message : String(e));
        }
      } finally {
        setRunning(false);
        state.stopping = false;
        state.abort = null;
      }
      return;
    }

    if (!isTeamView()) {
      openNewTeam();
    }

    var goal = text;
    if (state.current.pendingGoal) {
      state.current.pendingGoal = false;
    } else {
      clearTimeline();
      resetRunState();
    }
    state.goal = goal;
    setHeader("#E3DCC9", goal);
    setPlaceholder("メッセージを入力");
    el.goalInput.value = "";
    updateSendState();
    addUserBubble(goal);
    addLog({ kind: "user", text: goal });
    markDelivered();
    setRunning(true);
    clearError();

    try {
      if (isDemo()) {
        await runDemo(goal);
      } else {
        await runApi(goal);
      }
      saveSession();
      renderSidebar();
    } catch (e) {
      state.agents.forEach(function (agent) {
        if (agent.status === "作業中") {
          setAgentStatus(agent.id, "待機");
        }
      });
      if (e && e.cancelled) {
        addSystemMessage("チームの作業を停止しました。");
        saveSession();
        renderSidebar();
      } else if (e && e.handled) {
        showError(e.message, e.detail);
        saveSession();
        renderSidebar();
      } else {
        showError("予期しないエラーが発生しました", e && e.message ? e.message : String(e));
      }
    } finally {
      setRunning(false);
      state.stopping = false;
      state.abort = null;
    }
  }

  function stopRun() {
    if (!state.running) {
      return;
    }
    state.stopping = true;
    if (state.abort) {
      try {
        state.abort.abort();
      } catch (e) {}
    }
  }

  function openModal() {
    el.apiKeyInput.value = state.apiKey || "";
    el.keyStatus.textContent = state.apiKey
      ? "キーが保存されています。変更したい場合は新しいキーを入力してください。"
      : "キーが未設定のため、デモモードで動作します。";
    el.settingsModal.classList.add("is-open");
    el.apiKeyInput.focus();
  }

  function closeModal() {
    el.settingsModal.classList.remove("is-open");
  }

  el.runButton.addEventListener("click", function () {
    if (state.running) {
      stopRun();
    } else {
      run();
    }
  });

  el.goalInput.addEventListener("input", updateSendState);

  el.goalInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!state.running) {
        run();
      }
    }
  });

  Array.prototype.forEach.call(document.querySelectorAll(".suggestion-pill"), function (pill) {
    pill.addEventListener("click", function () {
      if (state.running) {
        return;
      }
      openNewTeam();
      el.goalInput.value = pill.getAttribute("data-goal") || "";
      run();
    });
  });

  el.newChatBtn.addEventListener("click", function () {
    openNewTeam();
    showChatOnMobile();
  });

  el.searchInput.addEventListener("input", renderSidebar);

  el.backBtn.addEventListener("click", function () {
    if (state.running) {
      return;
    }
    showEmptyPane();
  });

  el.sidebarOverlay.addEventListener("click", closeSidebar);

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeSidebar();
      closeModal();
    }
  });

  el.openSettings.addEventListener("click", openModal);

  el.settingsModal.addEventListener("click", function (e) {
    if (e.target === el.settingsModal) {
      closeModal();
    }
  });

  el.saveKey.addEventListener("click", function () {
    var key = el.apiKeyInput.value.trim();
    if (key) {
      storeKey(key);
      state.apiKey = key;
      el.keyStatus.textContent = "キーを保存しました。次回の実行から実際のAIチームが動きます。";
      setTimeout(function () {
        closeModal();
        updateModeIndicators();
      }, 700);
    } else {
      storeKey("");
      state.apiKey = "";
      updateModeIndicators();
      closeModal();
    }
  });

  el.clearKey.addEventListener("click", function () {
    storeKey("");
    state.apiKey = "";
    el.apiKeyInput.value = "";
    el.keyStatus.textContent = "キーを削除しました。デモモードで動作します。";
    updateModeIndicators();
  });

  state.apiKey = getStoredKey();
  applyTheme(currentTheme());
  updateModeIndicators();
  seedSessions();
  renderSidebar();
  updateSendState();
  Array.prototype.forEach.call(document.querySelectorAll("[data-hood]"), function (span) {
    span.innerHTML = hoodAvatarSVG(span.getAttribute("data-hood"), 44);
  });

  window.__orbit = {
    formatSidebarTime: formatSidebarTime,
    hoodAvatarSVG: hoodAvatarSVG,
    buildMarkdown: buildMarkdown,
    state: state,
    agents: AGENTS
  };

  (function handleGoalParam() {
    var goal = "";
    try {
      var params = new URLSearchParams(window.location.search);
      goal = params.get("goal") || "";
      if (goal) {
        window.history.replaceState(null, "", window.location.pathname);
      }
    } catch (e) {}
    if (goal) {
      openNewTeam();
      el.goalInput.value = goal;
      updateSendState();
      run();
    }
  })();
})();
