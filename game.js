"use strict";

// Set these to the public game, store map, and individual product URLs before launch.
const links = {
  game: "",
  map: "",
  products: { treat: "", toy: "", cushion: "" },
};
const gifts = {
  treat: "수제 간식",
  toy: "삑삑이 장난감",
  cushion: "발바닥 쿠션",
};
const giftColors = { treat: "#d59355", toy: "#eab856", cushion: "#df8e86" };
// Drop timing, scoring, and wrong-tap penalty from the supplied catch file.
const fallTimes = [820, 760, 700, 640, 580];
const dropDelay = [500, 1800];
const wrongTapMs = 600;
const headroom = 0.15;
const grades = [
  { limit: 0.20, points: 100, label: "번개 손" },
  { limit: 0.45, points: 70, label: "빠름" },
  { limit: 0.70, points: 40, label: "좋아요" },
  { limit: 1, points: 10, label: "아슬아슬" },
];
const miss = { points: 0, label: "놓침" };
const get = (id) => document.getElementById(id);
const screens = ["selection", "play", "result"];
const headings = ["game-title", "play-title", "result-title"];
const steps = document.querySelectorAll(".steps li");
const startButton = get("start");
const field = get("field");
const banner = get("game-banner");
const feedback = get("round-feedback");
const lanes = fallTimes.map((_, index) => {
  const lane = document.createElement("button");
  lane.type = "button";
  lane.className = "lane";
  lane.setAttribute("aria-label", (index + 1) + "번 줄");
  const stick = document.createElement("span");
  stick.className = "stick";
  stick.setAttribute("aria-hidden", "true");
  const number = document.createElement("span");
  number.className = "lane-number";
  number.textContent = index + 1;
  lane.append(stick, number);
  lane.addEventListener("pointerdown", (event) => {
    if (event.isPrimary && event.button === 0) pressLane(index);
  });
  lane.addEventListener("click", (event) => {
    if (event.detail === 0) pressLane(index);
  });
  field.append(lane);
  return lane;
});
field.querySelectorAll(".zones span").forEach((band, index) => {
  const from = index === 0 ? 0 : grades[index - 1].limit;
  band.style.setProperty("--zone-start", (headroom + from * (1 - headroom)) * 100 + "%");
  band.style.setProperty("--zone-height", (grades[index].limit - from) * (1 - headroom) * 100 + "%");
});

let selected = "";
let records = [];
let order = [];
let total = 0;
let fastest = Infinity;
let combo = 0;
let playing = false;
let live = null;
let reduced = false;
let stunnedUntil = 0;
let frame = 0;
let deadline = 0;
let shareAttempt = 0;
let playId = "";

const newId = () => globalThis.crypto?.randomUUID?.() || "";
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const request = new URLSearchParams(location.search);
const fromShare = request.get("via") === "share" && idPattern.test(request.get("sid") || "")
  ? request.get("sid") : "";
const channel = request.get("via");
const source = fromShare ? "share" : ["qr", "sns"].includes(channel) ? channel : "direct";
const visitId = newId();
const visitorId = getVisitorId();

function getVisitorId() {
  const key = "meongnyang-visitor-id";
  const id = newId();
  if (!id || !/^https?:$/.test(location.protocol)) return "";
  try {
    const previous = localStorage.getItem(key);
    if (idPattern.test(previous || "")) return previous;
    localStorage.setItem(key, id);
  } catch {
    // Storage may be disabled. Keep one ID for the current page.
  }
  return id;
}

function showScreen(index) {
  screens.forEach((id, screenIndex) => {
    get(id).hidden = screenIndex !== index;
    if (screenIndex === index) steps[screenIndex].setAttribute("aria-current", "step");
    else steps[screenIndex].removeAttribute("aria-current");
  });
  get(headings[index]).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function track(event, details = {}) {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, gift: selected, ...details });
  if (!visitorId || location.hostname.endsWith(".github.io")) return;
  const body = JSON.stringify({
    eventId: newId(), event, visitorId, visitId, playId, source, fromShare,
    gift: selected, ...details,
  });
  const send = () => fetch("/api/game-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  });
  void send().then((response) => {
    if (response.status >= 500) return send();
  }).catch(() => {});
}

function seconds(ms) {
  return (ms / 1000).toFixed(2) + "초";
}

function showBanner(text) {
  banner.textContent = text;
  banner.hidden = !text;
}

function countdown(count) {
  showBanner(count > 0 ? String(count) : "시작!");
  feedback.textContent = count > 0 ? count + "초 후 시작" : "시작!";
  if (count > 0) {
    window.setTimeout(() => countdown(count - 1), 650);
  } else {
    window.setTimeout(() => {
      showBanner("");
      playing = true;
      queueDrop();
    }, 500);
  }
}

function queueDrop() {
  if (records.length === lanes.length) {
    playing = false;
    showBanner("게임 끝!");
    window.setTimeout(showResult, 1000);
    return;
  }
  const [min, max] = dropDelay;
  window.setTimeout(drop, min + Math.random() * (max - min));
}

function drop() {
  const index = order[records.length];
  const duration = fallTimes[records.length];
  live = { index, duration, startedAt: performance.now() };
  lanes[index].dataset.state = "falling";
  if (reduced) lanes[index].style.setProperty("--fall", "0.08");
  feedback.textContent = (index + 1) + (reduced ? "번 줄에 불이 켜졌어요!" : "번 막대가 떨어져요!");
  deadline = window.setTimeout(() => resolveDrop(null), duration);
  if (!reduced) frame = requestAnimationFrame(drawFall);
}

function drawFall(now) {
  if (!live) return;
  const progress = Math.min(1, Math.max(0, (now - live.startedAt) / live.duration));
  lanes[live.index].style.setProperty("--fall", progress ** 2);
  if (progress >= 1) resolveDrop(null);
  else frame = requestAnimationFrame(drawFall);
}

function pressLane(index) {
  const now = performance.now();
  if (!playing || now < stunnedUntil) return;
  if (live?.index === index) {
    const reaction = now - live.startedAt;
    resolveDrop(reaction < live.duration ? reaction : null);
    return;
  }
  combo = 0;
  stunnedUntil = now + wrongTapMs;
  field.setAttribute("data-stunned", "");
  feedback.textContent = "헛손질! 막대가 떨어지는 줄을 눌러요.";
  window.setTimeout(() => field.removeAttribute("data-stunned"), wrongTapMs);
}

function resolveDrop(reaction) {
  if (!live) return;
  cancelAnimationFrame(frame);
  clearTimeout(deadline);
  const { index, duration } = live;
  live = null;
  const caught = reaction !== null;
  const progress = caught ? (reaction / duration) ** 2 : 1;
  const gradedProgress = Math.max(0, (progress - headroom) / (1 - headroom));
  const grade = caught ? grades.find(({ limit }) => gradedProgress <= limit) : miss;
  const lane = lanes[index];
  lane.style.setProperty("--fall", progress);
  lane.dataset.state = caught ? "caught" : "missed";
  records.push({ grade, reaction });
  total += grade.points;
  get("total").textContent = total + "점";
  if (caught) {
    fastest = Math.min(fastest, reaction);
    get("best").textContent = seconds(fastest);
  }
  combo = caught ? combo + 1 : 0;
  const streak = combo > 1 ? " · " + combo + "연속" : "";
  feedback.textContent = caught ? "+" + grade.points + " " + grade.label + streak : grade.label;
  queueDrop();
}

function showResult() {
  get("result-gift").textContent = gifts[selected];
  get("result-art").src = "assets/" + selected + ".webp";
  get("result-score").textContent = total;
  const caught = records.filter(({ reaction }) => reaction !== null).length;
  get("caught-count").textContent = "막대 " + lanes.length + "개 중 " + caught + "개를 잡았어요.";
  get("round-results").replaceChildren(...records.map(({ grade, reaction }) => {
    const row = document.createElement("li");
    const points = document.createElement("b");
    const reactionTime = document.createElement("small");
    points.textContent = grade.points + "점";
    reactionTime.textContent = reaction === null ? grade.label : seconds(reaction);
    row.append(points, reactionTime);
    return row;
  }));
  get("share-status").textContent = "";
  get("share-copy").hidden = true;
  get("shop-status").textContent = "";
  track("game_complete", { score: total, caught });
  showScreen(2);
}

get("selection").addEventListener("change", (event) => {
  if (event.target.name !== "gift") return;
  selected = event.target.value;
  startButton.disabled = false;
});

startButton.addEventListener("click", () => {
  if (!selected) return;
  playId = newId();
  records = [];
  total = 0;
  fastest = Infinity;
  combo = 0;
  stunnedUntil = 0;
  order = lanes.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  field.dataset.motion = reduced ? "reduced" : "fall";
  field.style.setProperty("--stick-color", giftColors[selected]);
  lanes.forEach((lane) => {
    delete lane.dataset.state;
    lane.style.removeProperty("--fall");
  });
  get("play-gift").textContent = gifts[selected];
  get("total").textContent = "0점";
  get("best").textContent = "—";
  track("game_start");
  showScreen(1);
  countdown(3);
});

document.addEventListener("keydown", (event) => {
  if (!playing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  const index = Number(event.key) - 1;
  if (Number.isInteger(index) && index >= 0 && index < lanes.length) {
    event.preventDefault();
    pressLane(index);
  }
});

get("retry").addEventListener("click", () => {
  shareAttempt += 1;
  document.querySelector('input[name="gift"]:checked').checked = false;
  selected = "";
  startButton.disabled = true;
  showScreen(0);
});

get("share").addEventListener("click", async () => {
  const attempt = ++shareAttempt;
  const status = get("share-status");
  const copyField = get("share-copy");
  const gift = gifts[selected];
  const text = "나는 " + gift + "으로 " + total
    + "점! 너는 어떤 선물로 내 기록에 도전할래?";
  const base = links.game || (/^https?:$/.test(location.protocol) ? location.href : "");
  let url = "";
  let shareId = "";
  if (base) {
    const challenge = new URL(base, location.href);
    shareId = newId();
    challenge.searchParams.set("via", "share");
    challenge.searchParams.set("r", selected + ":" + total);
    if (shareId) challenge.searchParams.set("sid", shareId);
    else challenge.searchParams.delete("sid");
    challenge.hash = "";
    url = challenge.href;
  }
  const message = url ? text + "\n" + url : text;
  status.textContent = "";
  copyField.hidden = true;
  track("share_click", { score: total, shareId });

  if (navigator.share && url) {
    try {
      await navigator.share({ title: document.title, text, url });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  if (attempt !== shareAttempt) return;

  try {
    await navigator.clipboard.writeText(message);
    if (attempt === shareAttempt) status.textContent = url
      ? "기록과 게임 링크를 복사했어요." : "기록을 복사했어요.";
  } catch {
    if (attempt !== shareAttempt) return;
    copyField.value = message;
    copyField.hidden = false;
    copyField.select();
    status.textContent = "아래에 표시된 기록을 복사할 수 있어요.";
  }
});

function openShopLink(event, url, unavailableMessage) {
  track(event, { configured: Boolean(url) });
  if (url) window.location.assign(url);
  else get("shop-status").textContent = unavailableMessage;
}

get("product").addEventListener("click", () => {
  openShopLink("product_click", links.products[selected], "상품 상세 페이지를 준비 중이에요.");
});
get("location").addEventListener("click", () => {
  openShopLink("map_click", links.map, "매장 위치 안내를 준비 중이에요.");
});

const friend = /^(treat|toy|cushion):(0|[1-9]\d{0,2})$/.exec(request.get("r") ?? "");
if (request.get("via") === "share" && friend) {
  const scores = [miss.points, ...grades.map(({ points }) => points)];
  const possible = fallTimes.reduce(
    (totals) => new Set(Array.from(totals).flatMap((subtotal) => scores.map((score) => subtotal + score))),
    new Set([0])
  );
  if (possible.has(Number(friend[2]))) {
    const preview = get("friend-record");
    preview.textContent = "친구 기록 · " + gifts[friend[1]] + " " + friend[2] + "점";
    preview.hidden = false;
  }
}

// Clear any selection restored by the browser after a reload.
document.querySelectorAll('input[name="gift"]').forEach((input) => { input.checked = false; });
startButton.disabled = true;
track("visit");
