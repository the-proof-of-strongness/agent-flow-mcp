// Self-contained flow board served at GET /. Inlined so a plain `tsc` build needs
// no static-asset copy step. The client subscribes to /api/events (SSE), replays
// the snapshot, and live-updates an SVG flow chart. Accessibility (D10): every
// status is conveyed with color + icon + text label; the active node pulses.

const STYLES = `
:root {
  --color-bg: oklch(20% 0.02 265);
  --color-surface: oklch(26% 0.02 265);
  --color-surface-2: oklch(31% 0.02 265);
  --color-border: oklch(40% 0.02 265);
  --color-text: oklch(96% 0.01 265);
  --color-muted: oklch(72% 0.02 265);
  --color-pending: oklch(70% 0.02 265);
  --color-progress: oklch(72% 0.15 245);
  --color-blocked: oklch(76% 0.16 70);
  --color-complete: oklch(74% 0.17 150);
  --color-failed: oklch(66% 0.20 25);
  --color-skipped: oklch(55% 0.02 265);
  --space: clamp(0.75rem, 0.5rem + 1vw, 1.25rem);
  --radius: 12px;
  --ease: cubic-bezier(0.16, 1, 0.3, 1);
  --shadow: 0 8px 24px oklch(12% 0.02 265 / 0.5);
}
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
  background: var(--color-bg);
  color: var(--color-text);
  font: 14px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  display: grid;
  grid-template-rows: auto 1fr auto;
  grid-template-columns: 1fr 320px;
  grid-template-areas: "header header" "canvas panel" "events panel";
  height: 100vh;
}
header {
  grid-area: header;
  display: flex;
  align-items: center;
  gap: var(--space);
  padding: 0.75rem var(--space);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}
header h1 { font-size: 1rem; margin: 0; letter-spacing: 0.02em; }
header .spacer { flex: 1; }
select, button {
  font: inherit;
  color: var(--color-text);
  background: var(--color-surface-2);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.4rem 0.6rem;
  cursor: pointer;
}
.session-status {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.6rem;
  border-radius: 999px;
  background: var(--color-surface-2);
  border: 1px solid var(--color-border);
  font-variant-numeric: tabular-nums;
}
.last-update { color: var(--color-muted); font-size: 0.8rem; }
#canvas {
  grid-area: canvas;
  overflow: auto;
  padding: var(--space);
}
#flow { display: block; width: 100%; }
.node-box { transition: filter var(--ease) 200ms; cursor: pointer; }
.node-box rect { transition: stroke 200ms var(--ease); }
.node-box.selected rect { stroke-width: 3; }
.node-box.active rect { animation: pulse 1.6s var(--ease) infinite; }
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}
aside {
  grid-area: panel;
  background: var(--color-surface);
  border-left: 1px solid var(--color-border);
  padding: var(--space);
  overflow: auto;
}
aside h2 { font-size: 0.95rem; margin: 0 0 0.5rem; }
.detail-card {
  background: var(--color-surface-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  padding: 0.75rem;
  margin-bottom: 0.75rem;
}
.detail-card h3 { margin: 0 0 0.4rem; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-muted); }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  font-size: 0.8rem;
  margin: 0.15rem 0.15rem 0.15rem 0;
}
.doc-link { text-decoration: underline; cursor: pointer; }
#events {
  grid-area: events;
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);
  max-height: 30vh;
  overflow: auto;
  padding: 0.5rem var(--space);
}
#events ul { list-style: none; margin: 0; padding: 0; }
#events li {
  display: flex;
  gap: 0.6rem;
  padding: 0.25rem 0;
  border-bottom: 1px solid var(--color-border);
  font-size: 0.82rem;
}
#events time { color: var(--color-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.empty { color: var(--color-muted); padding: 1rem 0; }
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: oklch(12% 0.02 265 / 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space);
}
.modal-backdrop[hidden] { display: none; }
.modal {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  max-width: min(720px, 92vw);
  max-height: 82vh;
  overflow: auto;
  padding: var(--space);
}
.modal header { background: none; border: none; padding: 0 0 0.5rem; }
.modal pre { white-space: pre-wrap; word-break: break-word; }
.modal h1, .modal h2, .modal h3 { line-height: 1.25; }
code { background: var(--color-bg); padding: 0.1rem 0.3rem; border-radius: 4px; }
`;

// Client runtime. Intentionally avoids template literals so this whole document
// can be embedded inside a single TS template string without escaping.
const CLIENT_JS = `
(function () {
  "use strict";

  var NODE_STATUS = {
    pending:     { icon: "\\u26AA", label: "Pending",     color: "var(--color-pending)" },
    in_progress: { icon: "\\uD83D\\uDD35", label: "In progress", color: "var(--color-progress)" },
    blocked:     { icon: "\\uD83D\\uDFE0", label: "Blocked",     color: "var(--color-blocked)" },
    complete:    { icon: "\\u2705", label: "Done",        color: "var(--color-complete)" },
    failed:      { icon: "\\u274C", label: "Failed",      color: "var(--color-failed)" },
    skipped:     { icon: "\\u26AB", label: "Skipped",     color: "var(--color-skipped)" }
  };
  var TEST_STATUS = {
    not_run: { icon: "\\u26AA", label: "Not run" },
    running: { icon: "\\uD83D\\uDD04", label: "Running" },
    pass:    { icon: "\\u2705", label: "Pass" },
    fail:    { icon: "\\u274C", label: "Fail" },
    blocked: { icon: "\\uD83D\\uDFE0", label: "Blocked" },
    skipped: { icon: "\\u2796", label: "Skipped" }
  };

  var SVG_NS = "http://www.w3.org/2000/svg";
  var sessions = {};
  var selectedSessionId = null;
  var selectedNodeId = null;

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtTime(iso) {
    if (!iso) { return ""; }
    var d = new Date(iso);
    if (isNaN(d.getTime())) { return iso; }
    return d.toLocaleTimeString();
  }

  function currentSession() {
    return selectedSessionId ? sessions[selectedSessionId] : null;
  }

  function upsertSession(session) {
    if (!session || !session.id) { return; }
    sessions[session.id] = session;
    if (!selectedSessionId) { selectedSessionId = session.id; }
  }

  function renderAll() {
    renderHeader();
    renderCanvas();
    renderPanel();
    renderEvents();
  }

  function renderHeader() {
    var selector = $("session-select");
    var ids = Object.keys(sessions);
    selector.innerHTML = "";
    if (ids.length === 0) {
      var opt = document.createElement("option");
      opt.textContent = "No sessions yet";
      selector.appendChild(opt);
    }
    ids.forEach(function (id) {
      var s = sessions[id];
      var opt = document.createElement("option");
      opt.value = id;
      opt.textContent = (s.goal ? s.goal : id) + " (" + (s.agent || "unknown") + ")";
      if (id === selectedSessionId) { opt.selected = true; }
      selector.appendChild(opt);
    });

    var s = currentSession();
    var statusEl = $("session-status");
    if (s) {
      var meta = NODE_STATUS[s.status] || { icon: "\\u26AA", label: s.status, color: "var(--color-muted)" };
      statusEl.innerHTML = '<span aria-hidden="true">' + meta.icon + "</span><span>" + esc(s.status) + "</span>";
      statusEl.style.color = meta.color;
      $("last-update").textContent = "Updated " + fmtTime(s.updatedAt);
    } else {
      statusEl.textContent = "idle";
      statusEl.style.color = "var(--color-muted)";
      $("last-update").textContent = "";
    }
  }

  function testAggregate(node) {
    var counts = { pass: 0, fail: 0, other: 0 };
    (node.tests || []).forEach(function (t) {
      if (t.status === "pass") { counts.pass++; }
      else if (t.status === "fail") { counts.fail++; }
      else { counts.other++; }
    });
    return counts;
  }

  function renderCanvas() {
    var svg = $("flow");
    while (svg.firstChild) { svg.removeChild(svg.firstChild); }
    var s = currentSession();
    if (!s || !s.nodes || s.nodes.length === 0) {
      var note = $("canvas-empty");
      note.hidden = false;
      svg.setAttribute("height", "0");
      return;
    }
    $("canvas-empty").hidden = true;

    var nodes = s.nodes.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var byId = {};
    var W = 320, H = 92, GAP = 48, X = 40, Y0 = 24;
    var positions = {};
    nodes.forEach(function (n, i) {
      byId[n.id] = n;
      positions[n.id] = { x: X, y: Y0 + i * (H + GAP), w: W, h: H };
    });
    var totalHeight = Y0 + nodes.length * (H + GAP);
    svg.setAttribute("height", String(totalHeight));
    svg.setAttribute("viewBox", "0 0 " + (X * 2 + W) + " " + totalHeight);

    // Edges: implicit sequence between consecutive nodes + declared dependencies.
    (s.edges || []).forEach(function (e) {
      if (positions[e.from] && positions[e.to]) { drawEdge(svg, positions[e.from], positions[e.to], e.kind); }
    });
    for (var i = 0; i < nodes.length - 1; i++) {
      drawEdge(svg, positions[nodes[i].id], positions[nodes[i + 1].id], "sequence");
    }

    nodes.forEach(function (n) { drawNode(svg, n, positions[n.id]); });
  }

  function drawEdge(svg, from, to, kind) {
    var line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", String(from.x + from.w / 2));
    line.setAttribute("y1", String(from.y + from.h));
    line.setAttribute("x2", String(to.x + to.w / 2));
    line.setAttribute("y2", String(to.y));
    line.setAttribute("stroke", "var(--color-border)");
    line.setAttribute("stroke-width", "2");
    if (kind === "dependency") { line.setAttribute("stroke-dasharray", "4 4"); }
    svg.appendChild(line);
  }

  function drawNode(svg, node, pos) {
    var meta = NODE_STATUS[node.status] || NODE_STATUS.pending;
    var g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "node-box"
      + (node.id === selectedNodeId ? " selected" : "")
      + (node.status === "in_progress" ? " active" : ""));
    g.setAttribute("transform", "translate(" + pos.x + "," + pos.y + ")");
    g.addEventListener("click", function () {
      selectedNodeId = node.id;
      renderAll();
    });

    var rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("width", String(pos.w));
    rect.setAttribute("height", String(pos.h));
    rect.setAttribute("rx", "12");
    rect.setAttribute("fill", "var(--color-surface)");
    rect.setAttribute("stroke", meta.color);
    rect.setAttribute("stroke-width", "2");
    if (node.status === "skipped") { rect.setAttribute("stroke-dasharray", "6 5"); }
    g.appendChild(rect);

    appendText(g, 16, 30, meta.icon + "  " + truncate(node.title, 32), "16px", "var(--color-text)");
    appendText(g, 16, 54, meta.label, "12px", meta.color);

    var counts = testAggregate(node);
    if ((node.tests || []).length > 0) {
      appendText(g, 16, 76, "\\u2705 " + counts.pass + "  \\u274C " + counts.fail + "  \\u26AA " + counts.other, "12px", "var(--color-muted)");
    }

    var badges = [];
    if ((node.questions || []).length) { badges.push("\\u2753" + node.questions.length); }
    if ((node.docs || []).length) { badges.push("\\uD83D\\uDCDC" + node.docs.length); }
    if (badges.length) { appendText(g, pos.w - 16, 30, badges.join("  "), "13px", "var(--color-muted)", "end"); }

    svg.appendChild(g);
  }

  function appendText(parent, x, y, text, size, fill, anchor) {
    var t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("x", String(x));
    t.setAttribute("y", String(y));
    t.setAttribute("font-size", size);
    t.setAttribute("fill", fill);
    if (anchor) { t.setAttribute("text-anchor", anchor); }
    t.textContent = text;
    parent.appendChild(t);
  }

  function truncate(value, max) {
    var v = String(value == null ? "" : value);
    return v.length > max ? v.slice(0, max - 1) + "\\u2026" : v;
  }

  function renderPanel() {
    var panel = $("panel-body");
    var s = currentSession();
    var node = s && (s.nodes || []).filter(function (n) { return n.id === selectedNodeId; })[0];
    if (!node) {
      panel.innerHTML = '<p class="empty">Select a node to see details.</p>';
      return;
    }
    var meta = NODE_STATUS[node.status] || NODE_STATUS.pending;
    var html = "";
    html += '<div class="detail-card"><h3>Node</h3><strong>' + esc(node.title) + "</strong><br>";
    html += '<span class="chip">' + meta.icon + " " + esc(meta.label) + "</span>";
    if (node.summary) { html += "<p>" + esc(node.summary) + "</p>"; }
    if (node.details) { html += "<p>" + esc(node.details) + "</p>"; }
    html += "</div>";

    html += '<div class="detail-card"><h3>Tests</h3>';
    if ((node.tests || []).length === 0) { html += '<span class="empty">No tests recorded.</span>'; }
    (node.tests || []).forEach(function (t) {
      var tm = TEST_STATUS[t.status] || TEST_STATUS.not_run;
      html += '<div><span class="chip">' + tm.icon + " " + esc(tm.label) + "</span> " + esc(t.name);
      if (t.message) { html += '<br><small>' + esc(t.message) + "</small>"; }
      html += "</div>";
    });
    html += "</div>";

    html += '<div class="detail-card"><h3>Questions</h3>';
    if ((node.questions || []).length === 0) { html += '<span class="empty">No questions.</span>'; }
    (node.questions || []).forEach(function (q) {
      html += '<div><span class="chip">\\u2753 ' + esc(q.status) + "</span> " + esc(q.text);
      if (q.answer) { html += "<br><small>\\u21B3 " + esc(q.answer) + "</small>"; }
      html += "</div>";
    });
    html += "</div>";

    html += '<div class="detail-card"><h3>Documents</h3>';
    if ((node.docs || []).length === 0) { html += '<span class="empty">No documents.</span>'; }
    (node.docs || []).forEach(function (d) {
      html += '<div>\\uD83D\\uDCDC <span class="doc-link" data-doc="' + esc(d.id) + '">' + esc(d.title) + "</span></div>";
    });
    html += "</div>";

    panel.innerHTML = html;
    var links = panel.querySelectorAll(".doc-link");
    Array.prototype.forEach.call(links, function (link) {
      link.addEventListener("click", function () { openDoc(node, link.getAttribute("data-doc")); });
    });
  }

  function openDoc(node, docId) {
    if (!selectedSessionId) { return; }
    var doc = (node.docs || []).filter(function (d) { return d.id === docId; })[0];
    if (!doc) { return; }
    $("modal-title").textContent = doc.title;
    var body = $("modal-body");
    if (doc.content != null) {
      body.innerHTML = renderMarkdown(doc.content);
      showModal();
      return;
    }
    body.innerHTML = "<p>Loading\\u2026</p>";
    showModal();
    fetch("/api/sessions/" + encodeURIComponent(selectedSessionId) + "/docs/" + encodeURIComponent(docId))
      .then(function (r) { return r.ok ? r.text() : Promise.reject(); })
      .then(function (text) { body.innerHTML = renderMarkdown(text); })
      .catch(function () { body.innerHTML = '<p class="empty">Document body unavailable.</p>'; });
  }

  // Minimal, escape-first markdown rendering. Raw HTML in payloads is never
  // executed (spec security requirement); we escape, then apply light formatting.
  function renderMarkdown(src) {
    var safe = esc(src);
    safe = safe.replace(/^### (.*)$/gm, "<h3>$1</h3>");
    safe = safe.replace(/^## (.*)$/gm, "<h2>$1</h2>");
    safe = safe.replace(/^# (.*)$/gm, "<h1>$1</h1>");
    safe = safe.replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
    safe = safe.replace(/\`([^\`]+)\`/g, "<code>$1</code>");
    return "<pre>" + safe + "</pre>";
  }

  function showModal() { $("modal").hidden = false; }
  function hideModal() { $("modal").hidden = true; }

  function renderEvents() {
    var list = $("event-list");
    var s = currentSession();
    list.innerHTML = "";
    if (!s || !s.events || s.events.length === 0) {
      list.innerHTML = '<li class="empty">No events yet.</li>';
      return;
    }
    s.events.slice(-40).reverse().forEach(function (e) {
      var li = document.createElement("li");
      var time = document.createElement("time");
      time.textContent = fmtTime(e.timestamp);
      var span = document.createElement("span");
      span.textContent = e.type;
      li.appendChild(time);
      li.appendChild(span);
      list.appendChild(li);
    });
  }

  function connect() {
    var es = new EventSource("/api/events");
    es.addEventListener("snapshot", function (ev) {
      var data = JSON.parse(ev.data);
      // A snapshot is the authoritative full state — reset so server-side
      // deletions do not linger across reconnects.
      if (data.sessions) {
        sessions = {};
        if (selectedSessionId && !data.sessions.some(function (s) { return s.id === selectedSessionId; })) {
          selectedSessionId = null;
        }
        data.sessions.forEach(upsertSession);
      }
      if (data.session) { upsertSession(data.session); }
      renderAll();
    });
    es.addEventListener("workflow_event", function (ev) {
      var data = JSON.parse(ev.data);
      upsertSession(data.session);
      renderAll();
    });
    es.onerror = function () { /* EventSource auto-reconnects */ };
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("session-select").addEventListener("change", function (e) {
      selectedSessionId = e.target.value;
      selectedNodeId = null;
      renderAll();
    });
    $("modal-close").addEventListener("click", hideModal);
    $("modal").addEventListener("click", function (e) { if (e.target === $("modal")) { hideModal(); } });
    renderAll();
    connect();
  });
})();
`;

export function renderIndexHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Agent Flow</title>
<style>${STYLES}</style>
</head>
<body>
<header>
  <h1>Agent Flow</h1>
  <select id="session-select" aria-label="Session"></select>
  <span id="session-status" class="session-status">idle</span>
  <span class="spacer"></span>
  <span id="last-update" class="last-update"></span>
</header>
<main id="canvas">
  <p id="canvas-empty" class="empty">Waiting for a workflow plan…</p>
  <svg id="flow" role="img" aria-label="Workflow flow chart" xmlns="http://www.w3.org/2000/svg"></svg>
</main>
<aside aria-label="Node details">
  <h2>Details</h2>
  <div id="panel-body"><p class="empty">Select a node to see details.</p></div>
</aside>
<section id="events" aria-label="Recent events">
  <ul id="event-list"></ul>
</section>
<div id="modal" class="modal-backdrop" hidden>
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <header>
      <strong id="modal-title">Document</strong>
      <button id="modal-close" aria-label="Close">Close</button>
    </header>
    <div id="modal-body"></div>
  </div>
</div>
<script>${CLIENT_JS}</script>
</body>
</html>`;
}
