(() => {
  "use strict";
  const STORAGE_KEY = "opportunity-radar-static-v1";
  const ROLE_USERS = { admin: "项目总监", lead: "华东组长", member: "王工", viewer: "访客" };
  const FOLLOW_STATUSES = new Set(["FOLLOWING", "BIDDING", "WON", "LOST"]);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const now = () => new Date().toISOString();
  const originalFetch = window.fetch.bind(window);

  function freshState() {
    return {
      opportunities: clone(window.RADAR_STATIC_DATA.opportunities),
      groups: clone(window.RADAR_STATIC_DATA.groups),
      stations: clone(window.RADAR_STATIC_DATA.stations),
      acceptance_cases: clone(window.RADAR_STATIC_DATA.acceptance_cases),
      findings: clone(window.RADAR_STATIC_DATA.findings),
      requirements: clone(window.RADAR_STATIC_DATA.requirements),
      rules: clone(window.RADAR_STATIC_DATA.rules),
      sources: clone(window.RADAR_STATIC_DATA.sources),
      audit_events: [],
      demo_notice: window.RADAR_STATIC_DATA.demo_notice,
    };
  }

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && Array.isArray(saved.opportunities) && saved.opportunities.length === 31) return saved;
    } catch {}
    return freshState();
  }

  let state = loadState();
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }

  function stats() {
    const total = state.opportunities.length;
    const claimed = state.opportunities.filter((row) => ["CLAIMED", "FOLLOWING", "BIDDING", "WON", "LOST"].includes(row.status)).length;
    const following = state.opportunities.filter((row) => ["FOLLOWING", "BIDDING", "WON", "LOST"].includes(row.status)).length;
    return {
      total,
      grade_a: state.opportunities.filter((row) => row.grade === "A").length,
      claimed,
      following,
      claim_rate: total ? Math.round(claimed * 1000 / total) / 10 : 0,
      follow_up_rate: total ? Math.round(following * 1000 / total) / 10 : 0,
      pipeline_value: state.opportunities.filter((row) => row.grade !== "D").reduce((sum, row) => sum + Number(row.amount || 0), 0),
    };
  }

  function gradeDistribution() {
    const result = { A: 0, B: 0, C: 0, D: 0 };
    state.opportunities.forEach((row) => { result[row.grade] = (result[row.grade] || 0) + 1; });
    return result;
  }

  function groupDistribution() {
    const counts = {};
    state.opportunities.forEach((row) => { counts[row.target_group] = (counts[row.target_group] || 0) + 1; });
    return Object.entries(counts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }

  function identity(init, input) {
    const headers = new Headers(init.headers || (input && input.headers) || {});
    const role = (headers.get("X-Demo-Role") || "viewer").toLowerCase();
    return { role: ROLE_USERS[role] ? role : "viewer", user: ROLE_USERS[role] || "访客" };
  }

  function jsonResponse(status, data, message = "ok", code = "OK") {
    return new Response(JSON.stringify({ ok: status < 400, data, message, code }), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  function errorResponse(status, code, message) {
    return jsonResponse(status, null, message, code);
  }

  function bodyOf(init) {
    if (!init.body) return {};
    try { return JSON.parse(String(init.body)); } catch { return {}; }
  }

  function validateHandoff(payload) {
    const errors = [];
    if (!payload || String(payload.conclusion || "").trim().length < 4) errors.push("结论不能为空且至少 4 个字符");
    if (!Array.isArray(payload.basis_ids) || !payload.basis_ids.length) errors.push("依据编号不能为空");
    if (!String(payload.scope || "").trim()) errors.push("适用范围不能为空");
    if (!Array.isArray(payload.gap_list) || !payload.gap_list.length) errors.push("缺口清单不能为空");
    if (!String(payload.responsible_role || "").trim()) errors.push("责任角色不能为空");
    return errors;
  }

  function filteredOpportunities(params) {
    return state.opportunities.filter((row) => {
      for (const key of ["province", "grade", "status", "target_group"]) {
        if (params.get(key) && row[key] !== params.get(key)) return false;
      }
      const query = (params.get("q") || "").trim().toLowerCase();
      return !query || `${row.title} ${row.buyer} ${row.content}`.toLowerCase().includes(query);
    });
  }

  function audit(entityType, entityId, action, actor, reason = "", detail = {}) {
    state.audit_events.push({
      id: state.audit_events.length + 1,
      entity_type: entityType,
      entity_id: entityId,
      action,
      actor,
      reason,
      detail,
      created_at: now(),
    });
  }

  function bootstrap(identityValue) {
    return {
      stats: stats(),
      grade_distribution: gradeDistribution(),
      group_distribution: groupDistribution(),
      groups: state.groups,
      opportunities: state.opportunities,
      stations: state.stations,
      station_order: clone(window.RADAR_STATIC_DATA.station_order || []),
      audit_events: state.audit_events,
      acceptance_cases: state.acceptance_cases,
      findings: state.findings,
      requirements: state.requirements,
      rules: state.rules,
      sources: state.sources,
      role: identityValue.role,
      user: identityValue.user,
      demo_notice: state.demo_notice,
      generated_at: now(),
    };
  }

  function csvResponse(rows) {
    const fields = [
      ["id", "商机编号"], ["title", "商机标题"], ["province", "省份"], ["buyer", "采购单位"],
      ["category", "公告类型"], ["amount", "金额(元)"], ["grade", "等级"], ["target_group", "目标组"],
      ["status", "状态"], ["claimed_by", "认领人"], ["claimed_at", "认领时间"],
      ["follow_up_plan", "跟进计划"], ["deadline", "截止日期"], ["source_name", "来源"],
    ];
    const safe = (value) => {
      const text = value == null ? "" : String(value);
      return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    };
    const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const lines = [fields.map(([, label]) => quote(label)).join(",")];
    rows.forEach((row) => lines.push(fields.map(([key]) => quote(safe(row[key]))).join(",")));
    const blob = new Blob(["\ufeff", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    return new Response(blob, { status: 200, headers: { "Content-Type": "text/csv; charset=utf-8" } });
  }

  window.fetch = async (input, init = {}) => {
    const target = typeof input === "string" ? input : input.url;
    if (!String(target).startsWith("/api/")) return originalFetch(input, init);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const url = new URL(target, window.location.href);
    const path = url.pathname;
    const method = String(init.method || "GET").toUpperCase();
    const identityValue = identity(init, input);
    const body = bodyOf(init);

    if (path === "/api/health") return jsonResponse(200, { status: "ok", mode: "static-demo", time: now() });
    if (path === "/api/bootstrap") return jsonResponse(200, bootstrap(identityValue));
    if (path === "/api/opportunities" && method === "GET") return jsonResponse(200, filteredOpportunities(url.searchParams));
    if (path === "/api/stations" && method === "GET") return jsonResponse(200, state.stations);
    if (path === "/api/export/opportunities.csv" && method === "GET") {
      if (!["admin", "lead"].includes(identityValue.role)) return errorResponse(403, "FORBIDDEN", "当前演示角色无权导出");
      return csvResponse(filteredOpportunities(url.searchParams));
    }

    let match = path.match(/^\/api\/opportunities\/([^/]+)$/);
    if (match && method === "GET") {
      const row = state.opportunities.find((item) => item.id === decodeURIComponent(match[1]));
      return row ? jsonResponse(200, row) : errorResponse(404, "NOT_FOUND", "商机不存在");
    }

    match = path.match(/^\/api\/opportunities\/([^/]+)\/claim$/);
    if (match && method === "POST") {
      if (identityValue.role === "viewer") return errorResponse(403, "FORBIDDEN", "当前演示角色无权认领");
      const row = state.opportunities.find((item) => item.id === decodeURIComponent(match[1]));
      if (!row) return errorResponse(404, "NOT_FOUND", "商机不存在");
      if (row.status !== "OPEN") return errorResponse(409, "CONFLICT", "商机已被认领");
      const plan = String(body.follow_up_plan || "").trim();
      row.status = plan ? "FOLLOWING" : "CLAIMED";
      row.claimed_by = identityValue.user;
      row.claimed_at = now();
      row.follow_up_plan = plan || null;
      row.follow_up_status = plan ? "FOLLOWING" : null;
      row.follow_up_at = plan ? now() : null;
      row.updated_at = now();
      audit("opportunity", row.id, "CLAIM", identityValue.user, "", { follow_up_plan: plan || null });
      saveState();
      return jsonResponse(200, row, "认领成功");
    }

    match = path.match(/^\/api\/opportunities\/([^/]+)\/follow-up$/);
    if (match && method === "POST") {
      if (identityValue.role === "viewer") return errorResponse(403, "FORBIDDEN", "当前演示角色无权跟进");
      const row = state.opportunities.find((item) => item.id === decodeURIComponent(match[1]));
      if (!row) return errorResponse(404, "NOT_FOUND", "商机不存在");
      if (!["CLAIMED", "FOLLOWING", "BIDDING", "WON", "LOST"].includes(row.status)) return errorResponse(409, "CONFLICT", "商机尚未认领");
      if (!["admin", "lead"].includes(identityValue.role) && row.claimed_by !== identityValue.user) return errorResponse(403, "FORBIDDEN", "只能维护本人商机");
      const nextStatus = String(body.status || "FOLLOWING").toUpperCase();
      if (!FOLLOW_STATUSES.has(nextStatus)) return errorResponse(422, "VALIDATION_ERROR", "跟进状态非法");
      const plan = String(body.next_action || "").trim();
      if (!plan) return errorResponse(422, "VALIDATION_ERROR", "跟进计划不能为空");
      row.status = nextStatus;
      row.follow_up_plan = plan;
      row.follow_up_status = nextStatus;
      row.follow_up_at = now();
      row.updated_at = now();
      audit("opportunity", row.id, "FOLLOW_UP", identityValue.user, "", { status: nextStatus });
      saveState();
      return jsonResponse(200, row, "跟进已保存");
    }

    match = path.match(/^\/api\/stations\/([^/]+)\/(submit|accept|return)$/);
    if (match && method === "POST") {
      const stationId = match[1];
      const action = match[2];
      if (action === "return" && identityValue.role !== "admin") return errorResponse(403, "FORBIDDEN", "只有 admin 可以退回");
      if (action !== "return" && !["admin", "lead"].includes(identityValue.role)) return errorResponse(403, "FORBIDDEN", "当前演示角色无权执行站点治理");
      const index = state.stations.findIndex((item) => item.id === stationId);
      if (index < 0) return errorResponse(404, "NOT_FOUND", "站点不存在");
      const station = state.stations[index];
      const previous = state.stations[index - 1];
      if (action === "submit") {
        if (!["READY", "RETURNED"].includes(station.status)) return errorResponse(409, "CONFLICT", "当前站点不能重复提交");
        const errors = validateHandoff(body);
        if (errors.length) return errorResponse(422, "VALIDATION_ERROR", errors.join("；"));
        station.status = stationId === "S5" ? "COMPLETED" : "SUBMITTED";
        station.output = body;
        station.updated_by = identityValue.user;
        station.updated_at = now();
        station.return_reason = null;
        audit("station", stationId, "SUBMIT", identityValue.user, "", { status: station.status });
        saveState();
        return jsonResponse(200, station, "交接已提交");
      }
      if (action === "accept") {
        if (!previous) return errorResponse(409, "CONFLICT", "首站没有上游交接");
        if (station.status !== "LOCKED") return errorResponse(409, "CONFLICT", "目标站点不是待验收状态");
        if (previous.status !== "SUBMITTED") return errorResponse(409, "CONFLICT", "上游尚未提交");
        previous.status = "ACCEPTED";
        previous.updated_by = identityValue.user;
        previous.updated_at = now();
        station.status = "READY";
        station.updated_by = identityValue.user;
        station.updated_at = now();
        audit("station", stationId, "ACCEPT", identityValue.user, "", { upstream: previous.id });
        saveState();
        return jsonResponse(200, station, "上游交接已验收");
      }
      const reason = String(body.reason || "").trim();
      if (!reason) return errorResponse(422, "VALIDATION_ERROR", "退回原因不能为空");
      if (station.status !== "READY") return errorResponse(409, "CONFLICT", "当前站尚未开启");
      if (!previous || !["SUBMITTED", "ACCEPTED"].includes(previous.status)) return errorResponse(409, "CONFLICT", "没有可退回的上游交接");
      previous.status = "RETURNED";
      previous.return_reason = reason;
      previous.updated_by = identityValue.user;
      previous.updated_at = now();
      station.status = "LOCKED";
      station.updated_by = identityValue.user;
      station.updated_at = now();
      audit("station", stationId, "RETURN", identityValue.user, reason, { upstream: previous.id });
      saveState();
      return jsonResponse(200, previous, "已退回上一站");
    }

    return errorResponse(404, "NOT_FOUND", "API 路径不存在");
  };
})();
