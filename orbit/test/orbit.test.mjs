import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, ResourceLoader } from "jsdom";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_HTML = path.join(ROOT, "app", "index.html");

class LocalFiles extends ResourceLoader {
  fetch(url, options) {
    if (url.startsWith("http://localhost/")) {
      return Promise.resolve(fs.readFileSync(path.join(ROOT, url.slice("http://localhost/".length))));
    }
    return super.fetch(url, options);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(fn, timeoutMs = 30000, label = "condition") {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const value = fn();
      if (value) return value;
    } catch (e) {
      lastError = e;
    }
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}${lastError ? ": " + lastError.message : ""}`);
}

async function loadApp() {
  const dom = new JSDOM(fs.readFileSync(APP_HTML, "utf8"), {
    url: "http://localhost/app/index.html",
    runScripts: "dangerously",
    resources: new LocalFiles(),
    pretendToBeVisual: true,
    beforeParse(window) {
      window.matchMedia = window.matchMedia || (() => ({
        matches: false,
        media: "",
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {}
      }));
    }
  });
  await until(() => dom.window.__orbit, 10000, "app.js boot");
  return dom;
}

function rows(dom, listId) {
  return Array.from(dom.window.document.querySelectorAll(`#${listId} .contact-row`));
}

test("sidebar renders 5 member rows and 2 seeded team rows", async () => {
  const dom = await loadApp();
  const doc = dom.window.document;
  assert.equal(rows(dom, "contactList").length, 5);
  const teamRows = rows(dom, "sessionList");
  assert.equal(teamRows.length, 2);

  const unreadRow = teamRows[0];
  assert.equal(unreadRow.querySelector(".row-name").textContent, "新カフェのオープンキャンペーン企画");
  assert.equal(unreadRow.querySelector(".row-time").textContent, "昨日");
  assert.equal(unreadRow.querySelector(".unread-dot").hidden, false);
  assert.equal(teamRows[1].querySelector(".unread-dot").hidden, true);
  assert.match(teamRows[1].querySelector(".row-time").textContent, /月|火|水|木|金|土|日/);
  assert.ok(unreadRow.querySelector(".row-avatar svg"));
  dom.window.close();
});

test("formatSidebarTime covers today / yesterday / weekday / date", async () => {
  const dom = await loadApp();
  const { formatSidebarTime } = dom.window.__orbit;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  assert.match(formatSidebarTime(now.getTime()), new RegExp(`^${pad(now.getHours())}:${pad(now.getMinutes())}$`));
  assert.equal(formatSidebarTime(now.getTime() - 24 * 3600 * 1000), "昨日");
  assert.equal(formatSidebarTime(now.getTime() - 3 * 24 * 3600 * 1000), formatSidebarTime(now.getTime() - 3 * 24 * 3600 * 1000));
  assert.match(formatSidebarTime(now.getTime() - 3 * 24 * 3600 * 1000), /月|火|水|木|金|土|日/);
  assert.match(formatSidebarTime(now.getTime() - 30 * 24 * 3600 * 1000), /^\d{1,2}\/\d{1,2}$/);
  dom.window.close();
});

test("hoodAvatarSVG keeps one shape and changes only hood color", async () => {
  const dom = await loadApp();
  const { hoodAvatarSVG } = dom.window.__orbit;
  const blue = hoodAvatarSVG("#5B7A9D", 40);
  const cream = hoodAvatarSVG("#E3DCC9", 40);
  assert.ok(blue.includes("svg"));
  assert.ok(blue.includes("#5B7A9D"));
  assert.ok(cream.includes("#E3DCC9"));
  const shape = (svg) => svg.replace(/ fill="[^"]*"/g, "");
  assert.equal(shape(blue), shape(cream));
  dom.window.close();
});

test("search filter hides non-matching rows and restores them", async () => {
  const dom = await loadApp();
  const doc = dom.window.document;
  const input = doc.getElementById("searchInput");
  input.value = "ソラ";
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  const memberRows = rows(dom, "contactList");
  const visible = memberRows.filter((r) => !r.hidden);
  assert.equal(visible.length, 1);
  assert.ok(visible[0].getAttribute("data-search").includes("ソラ"));
  input.value = "";
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.equal(rows(dom, "contactList").filter((r) => !r.hidden).length, 5);
  dom.window.close();
});

test("opening a contact shows header, avatar, and greeting", async () => {
  const dom = await loadApp();
  const doc = dom.window.document;
  rows(dom, "contactList")[0].click();
  const title = doc.getElementById("chatTitle").textContent;
  assert.ok(["ミオ", "ソラ", "ユイ", "レイ", "ノア"].includes(title));
  assert.ok(doc.getElementById("chatAvatar").querySelector("svg"));
  assert.equal(doc.getElementById("emptyState").hidden, true);
  assert.equal(doc.getElementById("conversation").hidden, false);
  assert.ok(doc.querySelector("#timeline .bubble"));
  dom.window.close();
});

test("unread dot clears after opening the session", async () => {
  const dom = await loadApp();
  const doc = dom.window.document;
  rows(dom, "sessionList")[0].click();
  await until(() => doc.getElementById("chatTitle").textContent === "新カフェのオープンキャンペーン企画", 5000, "session open");
  assert.equal(rows(dom, "sessionList")[0].querySelector(".unread-dot").hidden, true);
  assert.ok(doc.querySelector("#deliverableCard, .deliverable-card"));
  dom.window.close();
});

test("demo team run: plan card, deliverable, approval, markdown download", async () => {
  const dom = await loadApp();
  const doc = dom.window.document;
  const goal = "社内ブログを立ち上げたい";
  doc.getElementById("newChatBtn").click();
  assert.equal(doc.getElementById("chatTitle").textContent, "新しいチーム");
  const goalInput = doc.getElementById("goalInput");
  goalInput.value = goal;
  goalInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.equal(doc.getElementById("runButton").disabled, false, "send enabled after input");
  doc.getElementById("runButton").click();

  await until(() => doc.getElementById("planCard"), 15000, "plan card");
  await until(() => doc.getElementById("deliverableCard"), 40000, "deliverable card");

  const approve = doc.querySelector("#deliverableCard .approve-btn, #deliverableCard button.btn-primary");
  assert.ok(approve, "approve button exists");
  approve.click();
  await until(() => doc.body.textContent.includes("承認済み"), 5000, "approved tag");
  assert.ok(dom.window.__orbit.buildMarkdown().includes(goal));

  let createdBlob = null;
  dom.window.URL.createObjectURL = (blob) => {
    createdBlob = blob;
    return "blob:mock-" + blob.size;
  };
  dom.window.URL.revokeObjectURL = () => {};
  const download = Array.from(doc.querySelectorAll("#deliverableCard button, #deliverableCard a"))
    .find((el) => el.textContent.includes("Markdown"));
  assert.ok(download, "markdown download exists");
  download.click();
  assert.ok(createdBlob && createdBlob.size > 0, "markdown blob created");
  dom.window.close();
});

test("BYOK: saving a key switches demo badge to API chip", async () => {
  const dom = await loadApp();
  const doc = dom.window.document;
  doc.getElementById("openSettings").click();
  const modal = doc.getElementById("settingsModal");
  assert.equal(modal.classList.contains("is-open") || !modal.hidden, true, "settings modal opens");
  doc.getElementById("apiKeyInput").value = "test-key-123";
  doc.getElementById("saveKey").click();
  await sleep(800);
  assert.equal(doc.getElementById("demoBadge").hidden, true);
  assert.equal(doc.getElementById("apiChip").hidden, false);
  assert.equal(dom.window.localStorage.getItem("orbit_mistral_api_key"), "test-key-123");
  dom.window.close();
});
