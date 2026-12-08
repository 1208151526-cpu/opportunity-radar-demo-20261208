const state = {
  data: null,
  role: "admin",
  view: "dashboard",
  filters: { q: "", province: "", grade: "", status: "" },
  busy: false,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

const STATUS_LABELS = {
  OPEN: "待认领", CLAIMED: "已认领", FOLLOWING: "跟进中", BIDDING: "投标准备",
  WON: "已转化", LOST: "已放弃", LOCKED: "未开启", READY: "待处理",
  SUBMITTED: "待验收", ACCEPTED: "已验收", RETURNED: "已退回", COMPLETED: "已完成",
};
const ACTION_LABELS = {
  CLAIM: "认领商机", FOLLOW_UP: "更新跟进", SUBMIT: "提交交接",
  ACCEPT: "验收上游", RETURN: "退回上一站",
};
const ROLE_USERS = { admin: "项目总监", lead: "华东组长", member: "王工", viewer: "访客" };
const STATION_DEFAULTS = {
  S1: {
    conclusion: "31省数据源清单和采集方案已形成，演示数据覆盖31个省级行政区。",
    basis: "I-2, REQ-001, BR-001",
    scope: "适用于课堂演示与规则验证，真实平台接口尚待授权。",
    role: "数据工程师",
    gaps: "真实平台URL与采集授权待确认\n统一公告编号与字段口径待确认",
  },
  S2: {
    conclusion: "规则识别与A/B/C/D分级可解释，识别结果可回溯至金额和公告类型。",
    basis: "I-6, REQ-002, BR-003",
    scope: "当前仅验证规则逻辑，尚未用历史样本评估准确率和召回率。",
    role: "算法工程师",
    gaps: "历史标注样本缺失\n真实模型准确率/召回率未验证",
  },
  S3: {
    conclusion: "区域路由、认领和看板流程已形成，五站交接支持验收与退回。",
    basis: "I-3, I-4, I-5, REQ-005, REQ-007",
    scope: "组织联系人和企微接收人未提供，当前使用演示角色。",
    role: "产品经理",
    gaps: "企业微信接口待接入\n真实身份与组织权限待确认",
  },
  S4: {
    conclusion: "试点采用建工事业部8组52人，培训与考核指标已在界面展示。",
    basis: "I-3, I-7, REQ-004",
    scope: "试点排期和考核责任书未正式签发。",
    role: "运营经理",
    gaps: "培训计划与考核责任书待业务确认\n满意度调查样本未采集",
  },
  S5: {
    conclusion: "Demo链路满足课堂验证，但真实采集、模型、企微和生产安全仍是上线阻断。",
    basis: "O-1~O-6, I-7, REQ-001~REQ-013",
    scope: "仅适用于本地演示与验收，不构成生产上线结论。",
    role: "项目总监",
    gaps: "真实数据源授权\n企业微信接口\n可信身份与生产部署环境",
  },
};

function statusLabel(status) {
  return STATUS_LABELS[status] || status || "未知";
}

function statusDotClass(status) {
  return String(status || "").toLowerCase();
}

function formatMoney(amount) {
  const value = Number(amount || 0);
  if (value >= 100000000) return `${(value / 100000000).toFixed(2)} 亿元`;
  if (value >= 10000) return `${(value / 10000).toFixed(0)} 万元`;
  return `${value.toLocaleString("zh-CN")} 元`;
}

function formatDate(value) {
  if (!value) return "—";
  return String(value).slice(0, 10);
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function debounce(callback, delay = 300) {
  let timer = null;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), delay);
  };
}

async function api(path, options = {}) {
  const headers = {
    "X-Demo-Role": state.role,
    "X-Demo-User": state.role,
    ...(options.headers || {}),
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    ...options,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new Error(`服务返回无法解析（${response.status}）`);
  }
  if (!response.ok || !payload.ok) {
    const error = new Error(payload.message || `请求失败（${response.status}）`);
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload.data;
}

function showToast(message, type = "info") {
  const region = $("#toast-region");
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.textContent = message;
  region.appendChild(node);
  window.setTimeout(() => node.remove(), 3400);
}

function setLoading(loading) {
  $("#global-loading").classList.toggle("hidden", !loading);
  if (loading) {
    $("#global-error").classList.add("hidden");
    $$(".view").forEach((view) => view.classList.remove("active"));
  }
}

function showError(error) {
  $("#global-loading").classList.add("hidden");
  const panel = $("#global-error");
  panel.textContent = `加载失败：${error.message}。请确认本地服务已启动。`;
  panel.classList.remove("hidden");
}

function navigate(view) {
  state.view = view;
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  $$(".view").forEach((item) => item.classList.toggle("active", item.id === `view-${view}`));
  const titles = {
    dashboard: "商机总览", pool: "商机池", pipeline: "五站接力", ops: "运营台", acceptance: "验收与交付",
  };
  $("#page-title").textContent = titles[view] || "商机雷达";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function bootstrap() {
  setLoading(true);
  try {
    state.data = await api("/api/bootstrap");
    $("#global-loading").classList.add("hidden");
    $("#global-error").classList.add("hidden");
    renderAll();
    navigate(state.view);
  } catch (error) {
    showError(error);
    showToast(error.message, "error");
  }
}

function renderAll() {
  if (!state.data) return;
  renderIdentity();
  renderKpis();
  renderHeroCoverage();
  renderGradeChart();
  renderMiniStations();
  renderDashboardTable();
  renderFilterOptions();
  renderOpportunityTable();
  renderStations();
  renderGroups();
  renderCoverage();
  renderAcceptance();
  $("#last-refresh").textContent = new Date(state.data.generated_at).toLocaleString("zh-CN", { hour12: false });
}

function renderIdentity() {
  const name = state.data?.user || ROLE_USERS[state.role];
  $("#user-name").textContent = name;
  $("#user-initial").textContent = name.slice(0, 1);
  $("#role-select").value = state.role;
}

function renderKpis() {
  const stats = state.data.stats;
  const cards = [
    { label: "商机总量", value: stats.total, note: "覆盖 31 个省级行政区", cls: "ink" },
    { label: "A级商机", value: stats.grade_a, note: "金额 ≥ 1,000 万", cls: "orange" },
    { label: "认领率", value: `${stats.claim_rate}%`, note: `${stats.claimed} 条已认领`, cls: "green" },
    { label: "跟进率", value: `${stats.follow_up_rate}%`, note: `${stats.following} 条已进入跟进`, cls: "navy" },
  ];
  $("#kpi-grid").innerHTML = cards.map((card) => `
    <article class="kpi-card ${card.cls}">
      <i class="kpi-accent"></i>
      <div class="kpi-label">${escapeHtml(card.label)}</div>
      <div class="kpi-value">${escapeHtml(card.value)}</div>
      <div class="kpi-note">${escapeHtml(card.note)}</div>
    </article>`).join("");
}

function renderHeroCoverage() {
  const target = $("#hero-coverage");
  if (!target || !state.data) return;
  const rows = [...state.data.opportunities].sort((a, b) => a.province.localeCompare(b.province, "zh-CN"));
  target.innerHTML = rows.map((row) => `
    <span class="coverage-cell grade-${row.grade.toLowerCase()}" title="${escapeAttr(row.province)} · ${escapeAttr(row.grade)}级">${escapeHtml(row.province.slice(0, 2))}</span>
  `).join("");
}

function renderGradeChart() {
  const dist = state.data.grade_distribution;
  const total = Math.max(1, Number(state.data.stats.total));
  const colors = { A: "#2563eb", B: "#16a34a", C: "#d97706", D: "#94a3b8" };
  let start = 0;
  const stops = ["A", "B", "C", "D"].map((grade) => {
    const end = start + (Number(dist[grade] || 0) / total) * 100;
    const stop = `${colors[grade]} ${start}% ${end}%`;
    start = end;
    return stop;
  });
  const max = Math.max(1, ...Object.values(dist).map(Number));
  $("#grade-chart").innerHTML = `
    <div class="donut" style="background: conic-gradient(${stops.join(",")})">
      <div class="donut-center"><b>${total}</b><small>商机总量</small></div>
    </div>
    <div class="bars">
      ${["A", "B", "C", "D"].map((grade) => `
        <div class="bar-row"><b>${grade}</b><div class="bar-track"><div class="bar-fill" style="width:${(Number(dist[grade] || 0) / max) * 100}%;background:${colors[grade]}"></div></div><span>${Number(dist[grade] || 0)}</span></div>`).join("")}
    </div>`;
}

function renderMiniStations() {
  const html = state.data.stations.map((station) => `
    <div class="mini-station">
      <span class="mini-station-id">${escapeHtml(station.id)}</span>
      <div><strong>${escapeHtml(station.title)}</strong><small>${escapeHtml(station.role)} · ${escapeHtml(station.output_title)}</small></div>
      <span class="el-tag ${station.status === "ACCEPTED" || station.status === "COMPLETED" ? "el-tag--success" : station.status === "RETURNED" ? "el-tag--danger" : station.status === "SUBMITTED" ? "el-tag--warning" : ""}">${escapeHtml(statusLabel(station.status))}</span>
    </div>`).join("");
  $("#mini-stations").innerHTML = html;
}

function renderDashboardTable() {
  const rows = [...state.data.opportunities]
    .sort((a, b) => "ABCD".indexOf(a.grade) - "ABCD".indexOf(b.grade) || b.amount - a.amount)
    .slice(0, 6);
  $("#dashboard-table").innerHTML = rows.map((row) => `
    <tr>
      <td class="primary-cell"><strong>${escapeHtml(row.title)}</strong><small>${escapeHtml(row.buyer)}</small></td>
      <td>${escapeHtml(row.province)}</td>
      <td><span class="el-tag ${row.grade === "A" ? "el-tag--danger" : row.grade === "B" ? "el-tag--warning" : ""}">${escapeHtml(row.grade)}</span></td>
      <td class="amount">${escapeHtml(formatMoney(row.amount))}</td>
      <td>${escapeHtml(row.target_group)}</td>
      <td><span class="status-dot ${statusDotClass(row.status)}">${escapeHtml(statusLabel(row.status))}</span></td>
      <td>${escapeHtml(formatDate(row.deadline))}</td>
    </tr>`).join("");
}

function renderFilterOptions() {
  const select = $("#filter-province");
  const current = state.filters.province;
  const provinces = [...new Set(state.data.opportunities.map((item) => item.province))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  select.innerHTML = `<option value="">全部省份</option>${provinces.map((province) => `<option value="${escapeAttr(province)}">${escapeHtml(province)}</option>`).join("")}`;
  select.value = current;
}

function filteredOpportunities() {
  const q = state.filters.q.trim().toLowerCase();
  return state.data.opportunities.filter((row) => {
    if (state.filters.province && row.province !== state.filters.province) return false;
    if (state.filters.grade && row.grade !== state.filters.grade) return false;
    if (state.filters.status && row.status !== state.filters.status) return false;
    if (q && !`${row.title} ${row.buyer} ${row.content}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderOpportunityTable() {
  const rows = filteredOpportunities();
  $("#filter-count").textContent = `共 ${rows.length} 条`;
  if (!rows.length) {
    $("#opportunity-table").innerHTML = `<tr><td colspan="7"><div class="empty-state"><b>没有匹配的商机</b>调整筛选条件后再试。</div></td></tr>`;
    return;
  }
  $("#opportunity-table").innerHTML = rows.map((row) => {
    const canFollow = ["CLAIMED", "FOLLOWING", "BIDDING", "WON", "LOST"].includes(row.status)
      && (["admin", "lead"].includes(state.role) || row.claimed_by === state.data.user);
    const actions = [
      `<button class="el-button el-button--mini" data-action="detail" data-id="${escapeAttr(row.id)}">详情</button>`,
      row.status === "OPEN" && ["admin", "lead", "member"].includes(state.role)
        ? `<button class="el-button el-button--primary el-button--mini" data-action="claim" data-id="${escapeAttr(row.id)}">认领</button>` : "",
      canFollow ? `<button class="el-button el-button--mini" data-action="follow-up" data-id="${escapeAttr(row.id)}">跟进</button>` : "",
    ].filter(Boolean).join("");
    return `<tr>
      <td class="primary-cell"><strong>${escapeHtml(row.title)}</strong><small>${escapeHtml(row.id)} · ${escapeHtml(row.source_name)}</small></td>
      <td>${escapeHtml(row.province)}<br><small class="muted">${escapeHtml(row.category)}</small></td>
      <td><span class="amount">${escapeHtml(formatMoney(row.amount))}</span><br><span class="el-tag ${row.grade === "A" ? "el-tag--danger" : row.grade === "B" ? "el-tag--warning" : ""}">${escapeHtml(row.grade)}级</span></td>
      <td>${escapeHtml(row.target_group)}<br><small class="muted">${escapeHtml(row.route_reason)}</small></td>
      <td><span class="status-dot ${statusDotClass(row.status)}">${escapeHtml(statusLabel(row.status))}</span></td>
      <td>${escapeHtml(row.claimed_by || "—")}</td>
      <td>${actions}</td>
    </tr>`;
  }).join("");
}

function currentStationContext() {
  const stations = state.data.stations;
  const submittedIndex = stations.findIndex((item) => item.status === "SUBMITTED");
  if (submittedIndex >= 0 && stations[submittedIndex + 1]?.status === "LOCKED") {
    return { mode: "accept", station: stations[submittedIndex], downstream: stations[submittedIndex + 1] };
  }
  const activeIndex = stations.findIndex((item) => ["READY", "RETURNED"].includes(item.status));
  if (activeIndex >= 0) {
    return { mode: "submit", station: stations[activeIndex], previous: stations[activeIndex - 1] };
  }
  if (stations.at(-1)?.status === "COMPLETED") {
    return { mode: "complete", station: stations.at(-1) };
  }
  return { mode: "locked", station: stations[0] };
}

function renderStations() {
  const stations = state.data.stations;
  $("#station-track").innerHTML = stations.map((station) => `
    <div class="station-step ${escapeAttr(station.status.toLowerCase())}">
      <div class="station-step-top"><b>${escapeHtml(station.id)} · ${escapeHtml(station.title)}</b><span class="el-tag">${escapeHtml(statusLabel(station.status))}</span></div>
      <small>${escapeHtml(station.role)}</small>
    </div>`).join("");

  const context = currentStationContext();
  const station = context.station;
  $("#station-work-title").textContent = `${station.id} · ${station.title} · ${station.output_title}`;
  const tag = $("#station-status-tag");
  tag.textContent = statusLabel(station.status);
  tag.className = `el-tag ${["ACCEPTED", "COMPLETED"].includes(station.status) ? "el-tag--success" : station.status === "RETURNED" ? "el-tag--danger" : station.status === "SUBMITTED" ? "el-tag--warning" : ""}`;
  const form = $("#station-form");
  const panel = $("#station-action-panel");
  const guidance = $("#station-guidance");

  if (context.mode === "submit") {
    form.classList.remove("hidden");
    panel.classList.add("hidden");
    const canOperate = ["admin", "lead"].includes(state.role);
    form.querySelectorAll("input,textarea,button").forEach((node) => { node.disabled = !canOperate; });
    guidance.innerHTML = station.status === "RETURNED"
      ? `<strong>本站已退回：</strong>${escapeHtml(station.return_reason || "请根据退回意见修订后重新提交")}`
      : `请完成五字段交接单。当前角色：<b>${escapeHtml(state.data.user)}</b>；${canOperate ? "可提交本站" : "仅 admin/lead 可执行站点治理" }。`;
    const source = station.output || STATION_DEFAULTS[station.id];
    $("#handoff-conclusion").value = source.conclusion;
    $("#handoff-basis").value = source.basis || "";
    $("#handoff-role").value = source.role || station.role;
    $("#handoff-scope").value = source.scope;
    $("#handoff-gaps").value = source.gaps;
    $("#return-station").classList.toggle("hidden", !(context.previous?.status === "ACCEPTED" && state.role === "admin"));
  } else if (context.mode === "accept") {
    form.classList.add("hidden");
    panel.classList.remove("hidden");
    guidance.textContent = "上游已提交，必须由下游站点先验收，验收后才会开启当前站。";
    panel.innerHTML = `
      <h4>${escapeHtml(context.downstream.id)} 验收 ${escapeHtml(context.station.id)}</h4>
      <p>${escapeHtml(context.station.title)}方案已提交。下游验收通过后，${escapeHtml(context.station.id)} 变为 ACCEPTED，${escapeHtml(context.downstream.id)} 变为 READY。</p>
      <div class="action-row">
        <button class="el-button el-button--primary" data-station-action="accept" data-id="${escapeAttr(context.downstream.id)}" ${["admin", "lead"].includes(state.role) ? "" : "disabled"}>验收上游交接</button>
      </div>`;
  } else if (context.mode === "complete") {
    form.classList.add("hidden");
    panel.classList.remove("hidden");
    guidance.textContent = "五站接力已完成；完整事件链已写入 SQLite。";
    panel.innerHTML = `<h4>全链路已完成</h4><p>汇总终审已提交，建议进入验收页查看 REQ→BR→AC 证据与生产阻断项。</p><div class="action-row"><button class="el-button el-button--primary" data-view-jump="acceptance">查看验收</button></div>`;
  } else {
    form.classList.add("hidden");
    panel.classList.remove("hidden");
    guidance.textContent = "当前没有可执行的站点动作。";
    panel.innerHTML = `<h4>流程已锁定</h4><p>请查看交接事件或刷新状态。</p>`;
  }
  renderAuditEvents();
}

function renderAuditEvents() {
  const events = [...(state.data.audit_events || [])].filter((event) => event.entity_type === "station").reverse();
  if (!events.length) {
    $("#audit-events").innerHTML = `<div class="empty-state"><b>暂无交接事件</b>提交本站后会在此留痕。</div>`;
    return;
  }
  $("#audit-events").innerHTML = events.map((event) => `
    <div class="event-item">
      <strong>${escapeHtml(event.entity_id)} · ${escapeHtml(ACTION_LABELS[event.action] || event.action)}</strong>
      <p>${escapeHtml(event.actor)} · ${escapeHtml(new Date(event.created_at).toLocaleString("zh-CN", { hour12: false }))}</p>
      ${event.reason ? `<p class="event-reason">退回原因：${escapeHtml(event.reason)}</p>` : ""}
    </div>`).join("");
}

function renderGroups() {
  $("#group-cards").innerHTML = state.data.groups.map((group) => `
    <div class="group-card"><strong>${escapeHtml(group.name)} · ${escapeHtml(group.members)}人</strong><span>${escapeHtml(group.area)}<br>组长：${escapeHtml(group.head)}</span></div>
  `).join("");
}

function renderCoverage() {
  const provinces = [...new Set(state.data.opportunities.map((row) => row.province))];
  $("#source-coverage").innerHTML = `
    <div class="coverage-item"><strong>${provinces.length} / 31 省</strong><span>模拟商机覆盖：${escapeHtml(provinces.join("、"))}</span></div>
    <div class="coverage-item"><strong>演示来源</strong><span>${escapeHtml(state.data.demo_notice)}</span></div>
    <div class="coverage-item"><strong>未接入</strong><span>真实平台采集、企业微信通知、历史样本模型、企业身份认证、公网部署。</span></div>`;
}

function renderAcceptance() {
  const cases = state.data.acceptance_cases || [];
  const counts = { PASSED: 0, FAILED: 0, NOT_RUN: 0, NOT_APPLICABLE: 0 };
  cases.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
  $("#acceptance-summary").textContent = `通过 ${counts.PASSED} · 未执行 ${counts.NOT_RUN} · 失败 ${counts.FAILED}`;
  $("#acceptance-list").innerHTML = cases.length ? cases.map((item) => `
    <div class="acceptance-item">
      <b>${escapeHtml(item.id)}</b>
      <div><p>${escapeHtml(item.then)}</p><small>${escapeHtml(item.requirement_ids.join(" / "))} · ${escapeHtml(item.rule_ids.join(" / "))}</small></div>
      <span class="el-tag ${item.status === "PASSED" ? "el-tag--success" : item.status === "FAILED" ? "el-tag--danger" : "el-tag--info"}">${escapeHtml(item.status)}</span>
    </div>`).join("") : `<div class="empty-state"><b>验收用例未载入</b>请检查测试文件。</div>`;

  const findings = state.data.findings || [];
  $("#findings-list").innerHTML = findings.length ? findings.map((item) => `
    <div class="finding-item ${item.severity === "BLOCKER" ? "blocker" : ""}">
      <strong>${escapeHtml(item.id)} · ${escapeHtml(item.severity)} · ${escapeHtml(item.status)}</strong>
      <p>${escapeHtml(item.text)}</p>
    </div>`).join("") : `<div class="empty-state"><b>没有登记问题</b>这不代表生产可用。</div>`;
}

function openDialog({ title, body, confirmText = "确认", danger = false, onConfirm }) {
  $("#dialog-root").innerHTML = `
    <div class="dialog-backdrop" role="dialog" aria-modal="true">
      <div class="el-dialog">
        <div class="dialog-head"><h3>${escapeHtml(title)}</h3><button class="dialog-close" type="button" aria-label="关闭">×</button></div>
        <div class="dialog-body">${body}</div>
        <div class="dialog-foot">
          <button class="el-button" type="button" data-dialog-cancel>取消</button>
          <button class="el-button ${danger ? "el-button--danger-plain" : "el-button--primary"}" type="button" data-dialog-confirm>${escapeHtml(confirmText)}</button>
        </div>
      </div>
    </div>`;
  $(".dialog-close").onclick = closeDialog;
  $("[data-dialog-cancel]").onclick = closeDialog;
  $(".dialog-backdrop").addEventListener("click", (event) => {
    if (event.target.classList.contains("dialog-backdrop")) closeDialog();
  });
  $("[data-dialog-confirm]").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await onConfirm();
      closeDialog();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  };
}

function closeDialog() {
  $("#dialog-root").innerHTML = "";
}

function opportunityById(id) {
  return state.data.opportunities.find((item) => item.id === id);
}

function openDetail(id) {
  const row = opportunityById(id);
  if (!row) return;
  const body = `<div class="detail-grid">
    <div class="detail-item detail-full"><span>商机标题</span><strong>${escapeHtml(row.title)}</strong></div>
    <div class="detail-item"><span>省份 / 公告类型</span><strong>${escapeHtml(row.province)} / ${escapeHtml(row.category)}</strong></div>
    <div class="detail-item"><span>金额 / 等级</span><strong>${escapeHtml(formatMoney(row.amount))} / ${escapeHtml(row.grade)}级</strong></div>
    <div class="detail-item"><span>目标组</span><strong>${escapeHtml(row.target_group)}</strong></div>
    <div class="detail-item"><span>截止日期</span><strong>${escapeHtml(formatDate(row.deadline))}</strong></div>
    <div class="detail-item detail-full"><span>路由原因</span><strong>${escapeHtml(row.route_reason)}</strong></div>
    <div class="detail-item detail-full"><span>正文摘要</span><strong>${escapeHtml(row.content)}</strong></div>
    <div class="detail-item"><span>来源</span><strong>${escapeHtml(row.source_name)}</strong></div>
    <div class="detail-item"><span>认领 / 跟进</span><strong>${escapeHtml(row.claimed_by || "未认领")} / ${escapeHtml(statusLabel(row.follow_up_status || row.status))}</strong></div>
  </div>`;
  openDialog({ title: "商机详情", body, confirmText: "关闭", onConfirm: async () => {} });
  $("[data-dialog-confirm]").textContent = "关闭";
  $("[data-dialog-cancel]").classList.add("hidden");
}

function openClaimDialog(id) {
  const row = opportunityById(id);
  if (!row) return;
  openDialog({
    title: "认领商机",
    body: `<p style="margin-top:0;color:#606266;font-size:13px;line-height:1.7">${escapeHtml(row.title)}</p><label class="field"><span>初步跟进计划 *</span><textarea id="claim-plan" rows="4" placeholder="例如：24小时内联系采购方，确认报名与资格条件"></textarea></label>`,
    confirmText: "确认认领",
    onConfirm: async () => {
      const plan = $("#claim-plan").value.trim();
      if (!plan) throw new Error("请填写初步跟进计划");
      await api(`/api/opportunities/${encodeURIComponent(id)}/claim`, { method: "POST", body: { follow_up_plan: plan } });
      showToast("认领成功，跟进计划已保存", "success");
      await bootstrap();
    },
  });
}

function openFollowUpDialog(id) {
  const row = opportunityById(id);
  if (!row) return;
  const statuses = [["FOLLOWING", "跟进中"], ["BIDDING", "投标准备"], ["WON", "已转化"], ["LOST", "已放弃"]];
  openDialog({
    title: "更新跟进",
    body: `<label class="field"><span>跟进状态</span><select id="follow-status">${statuses.map(([value, label]) => `<option value="${value}" ${row.follow_up_status === value ? "selected" : ""}>${label}</option>`).join("")}</select></label><label class="field" style="margin-top:12px"><span>下一步动作 *</span><textarea id="follow-plan" rows="4">${escapeHtml(row.follow_up_plan || "")}</textarea></label>`,
    confirmText: "保存跟进",
    onConfirm: async () => {
      const status = $("#follow-status").value;
      const nextAction = $("#follow-plan").value.trim();
      if (!nextAction) throw new Error("请填写下一步动作");
      await api(`/api/opportunities/${encodeURIComponent(id)}/follow-up`, { method: "POST", body: { status, next_action: nextAction } });
      showToast("跟进记录已保存", "success");
      await bootstrap();
    },
  });
}

async function submitStationForm(event) {
  event.preventDefault();
  if (!["admin", "lead"].includes(state.role)) {
    showToast("当前角色不能提交站点交接", "error");
    return;
  }
  const context = currentStationContext();
  if (context.mode !== "submit") return;
  const payload = {
    conclusion: $("#handoff-conclusion").value.trim(),
    basis_ids: $("#handoff-basis").value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean),
    scope: $("#handoff-scope").value.trim(),
    gap_list: $("#handoff-gaps").value.split(/\n/).map((item) => item.trim()).filter(Boolean),
    responsible_role: $("#handoff-role").value.trim(),
  };
  const button = $("#submit-station");
  button.disabled = true;
  try {
    await api(`/api/stations/${encodeURIComponent(context.station.id)}/submit`, { method: "POST", body: payload });
    showToast(`${context.station.id} 交接已提交，等待下游验收`, "success");
    await bootstrap();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function openReturnDialog() {
  const context = currentStationContext();
  if (context.mode !== "submit" || !context.previous) return;
  openDialog({
    title: `退回 ${context.previous.id}`,
    body: `<p style="margin-top:0;color:#606266;font-size:13px;line-height:1.7">退回会锁定当前站，并让上一站重新提交。</p><label class="field"><span>退回原因 *</span><textarea id="return-reason" rows="4" placeholder="说明缺少的依据、冲突或需要修订的内容"></textarea></label>`,
    confirmText: "确认退回",
    danger: true,
    onConfirm: async () => {
      const reason = $("#return-reason").value.trim();
      if (!reason) throw new Error("请填写退回原因");
      await api(`/api/stations/${encodeURIComponent(context.station.id)}/return`, { method: "POST", body: { reason } });
      showToast(`${context.previous.id} 已退回修订`, "warning");
      await bootstrap();
    },
  });
}

async function acceptUpstream(id) {
  try {
    await api(`/api/stations/${encodeURIComponent(id)}/accept`, { method: "POST", body: {} });
    showToast(`${id} 已验收上游并开启本站`, "success");
    await bootstrap();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function exportCsv() {
  const params = new URLSearchParams();
  Object.entries(state.filters).forEach(([key, value]) => { if (value) params.set(key, value); });
  try {
    const response = await fetch(`/api/export/opportunities.csv?${params}`, { headers: { "X-Demo-Role": state.role, "X-Demo-User": state.role } });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({ message: "导出失败" }));
      throw new Error(payload.message || "导出失败");
    }
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "opportunities.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
    showToast("CSV 已导出", "success");
  } catch (error) {
    showToast(error.message, "error");
  }
}

function bindEvents() {
  $$(".nav-item").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.view)));
  document.addEventListener("click", (event) => {
    const jump = event.target.closest("[data-view-jump]");
    if (jump) navigate(jump.dataset.viewJump);
    const action = event.target.closest("[data-action]");
    if (action) {
      if (action.dataset.action === "detail") openDetail(action.dataset.id);
      if (action.dataset.action === "claim") openClaimDialog(action.dataset.id);
      if (action.dataset.action === "follow-up") openFollowUpDialog(action.dataset.id);
    }
    const stationAction = event.target.closest("[data-station-action]");
    if (stationAction?.dataset.stationAction === "accept") acceptUpstream(stationAction.dataset.id);
  });
  const refreshButton = $("#refresh-button");
  if (refreshButton) {
    refreshButton.addEventListener("click", async () => {
      refreshButton.disabled = true;
      try {
        await bootstrap();
        showToast("数据已刷新", "success");
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        refreshButton.disabled = false;
      }
    });
  }
  $("#role-select").addEventListener("change", async (event) => {
    state.role = event.target.value;
    closeDialog();
    await bootstrap();
  });
  const applySearch = debounce((value) => { state.filters.q = value; renderOpportunityTable(); }, 300);
  $("#filter-search").addEventListener("input", (event) => applySearch(event.target.value));
  $("#filter-province").addEventListener("change", (event) => { state.filters.province = event.target.value; renderOpportunityTable(); });
  $("#filter-grade").addEventListener("change", (event) => { state.filters.grade = event.target.value; renderOpportunityTable(); });
  $("#filter-status").addEventListener("change", (event) => { state.filters.status = event.target.value; renderOpportunityTable(); });
  $("#clear-filters").addEventListener("click", () => {
    state.filters = { q: "", province: "", grade: "", status: "" };
    $("#filter-search").value = "";
    $("#filter-province").value = "";
    $("#filter-grade").value = "";
    $("#filter-status").value = "";
    renderOpportunityTable();
  });
  $("#export-button").addEventListener("click", exportCsv);
  $("#station-form").addEventListener("submit", submitStationForm);
  $("#return-station").addEventListener("click", openReturnDialog);
}

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  bootstrap();
});
