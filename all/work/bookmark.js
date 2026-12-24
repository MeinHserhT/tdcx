(() => {
    "use strict";

    /* ============================================================
     * SHARED CORE
     * ============================================================ */
    const host = location.hostname.toLowerCase();
    const DASH_HOSTS = new Set(["casemon2.corp.google.com"]);
    const isDashHost = DASH_HOSTS.has(host);
    const ADWORDS_HOSTS = new Set(["adwords.corp.google.com"]);
    const isAdwordsHost = ADWORDS_HOSTS.has(host);
    const SCREENSHOT_HOSTS = new Set(["screenshot.corp.google.com"]);
    const isScreenshotHost = SCREENSHOT_HOSTS.has(host);

    const G = (window.__OMNITOOL__ ||= {});
    if (
        !isDashHost &&
        !isAdwordsHost &&
        !isScreenshotHost &&
        G.loadingAt &&
        Date.now() - G.loadingAt < 10000
    )
        return;

    try {
        G.teardown?.();
    } catch (e) {
        console.warn("Omnitool: cleanup failed", e);
    }

    const $ = (s, p = document) => p.querySelector(s);
    const $$ = (s, p = document) => [...p.querySelectorAll(s)];
    const esc = (s) =>
        String(s ?? "").replace(
            /[&<>"']/g,
            (c) =>
                ({
                    "&": "&amp;",
                    "<": "&lt;",
                    ">": "&gt;",
                    '"': "&quot;",
                    "'": "&#039;",
                })[c],
        );
    const mountPoint = () => document.head || document.documentElement;

    // One Trusted Types policy for BOTH innerHTML (Dash) and script src (Loader);
    // created lazily so modules that don't use HTML/script sinks never trigger trusted-types CSP checks.
    const getTT = () => {
        if (G.tt?.createHTML && G.tt?.createScriptURL) return G.tt;
        const pass = { createHTML: (s) => s, createScriptURL: (s) => s };
        let policy = null;
        if (window.trustedTypes?.createPolicy) {
            for (const name of [
                "omnitool",
                `omnitool-${Date.now()}`,
                "default",
            ]) {
                try {
                    policy = window.trustedTypes.createPolicy(name, pass);
                    break;
                } catch {}
            }
        }
        const def = window.trustedTypes?.defaultPolicy;
        const prev = G.tt;
        return (G.tt = policy || {
            createHTML: (s) =>
                prev?.createHTML
                    ? prev.createHTML(s)
                    : def?.createHTML
                      ? def.createHTML(s)
                      : s,
            createScriptURL: (s) =>
                prev?.createScriptURL
                    ? prev.createScriptURL(s)
                    : def?.createScriptURL
                      ? def.createScriptURL(s)
                      : s,
        });
    };
    const toSafeHTML = (html) => getTT().createHTML(html);
    const toSafeURL = (url) => getTT().createScriptURL(url);

    // Every module registers its own cleanup; G.teardown runs all of them
    const cleanups = [];
    G.teardown = () => {
        while (cleanups.length) {
            try {
                cleanups.pop()();
            } catch (e) {
                console.warn("Omnitool: module cleanup failed", e);
            }
        }
    };

    /* ============================================================
     * MODULE 1: DASH (LM / BAU team status panel)
     * ============================================================ */
    const STATUS = {
        active: {
            prio: 1,
            max: 3600,
            color: "#34C759",
            track: "rgba(52, 199, 89, 0.15)",
        },
        video: {
            prio: 2,
            max: 2700,
            color: "#AF52DE",
            track: "rgba(175, 82, 222, 0.15)",
            ico: "9571/9571236",
            anim: "breathe",
        },
        phone: {
            prio: 2.5,
            max: 2700,
            color: "#FF3B30",
            track: "rgba(255, 59, 48, 0.15)",
            ico: "13332/13332839",
            anim: "ring",
        },
        "lunch-break": {
            prio: 3,
            max: 3600,
            color: "#FFCC00",
            track: "rgba(255, 204, 0, 0.15)",
            ico: "1182/1182132",
            anim: "bounce-y",
        },
        email: {
            prio: 4,
            max: 900,
            color: "#0071E3",
            track: "rgba(0, 113, 227, 0.15)",
            ico: "7487/7487055",
            anim: "fly",
        },
        "coffee-break": {
            prio: 5,
            max: 900,
            color: "#FF9500",
            track: "rgba(255, 149, 0, 0.15)",
            ico: "16108/16108931",
            anim: "rock",
        },
        break: {
            prio: 6,
            max: 900,
            color: "#8E8E93",
            track: "rgba(142, 142, 147, 0.15)",
            ico: "5140/5140652",
            anim: "fade-pulse",
        },
        default: {
            prio: 99,
            max: 2700,
            color: "#8E8E93",
            track: "rgba(142, 142, 147, 0.15)",
        },
    };

    const CDN = "https://cdn-icons-png.flaticon.com/512/";
    const fmtTime = (s) =>
        String(s || "")
            .replace(/(\d+)\s*([hms])/gi, "$1 $2")
            .replace(/\s+/g, " ")
            .trim();
    const parseSecs = (s) =>
        (String(s || "").match(/\d+[hms]/g) || []).reduce(
            (a, c) =>
                a +
                parseInt(c, 10) * ({ h: 3600, m: 60, s: 1 }[c.slice(-1)] || 0),
            0,
        );
    const stateOf = (cell) =>
        (cell?.innerText.match(/[a-zA-Z\s]+/)?.[0] || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, "-");
    const txt = (cell) => cell?.innerText.trim() || "";

    const cardHtml = (key, title, extra = "") => {
        const pill = (cls, id, tip, lbl) =>
            `<span class="cm-pill ${cls}" id="cnt-${id}-${key}" title="${tip}">${lbl}: 0</span>`;
        return `<div class="cm-card" id="cm-card-${key}"><div class="cm-head"><div class="cm-head-top"><h3><span>${title}</span><span class="cm-warn-txt" id="cm-health-warn-${key}" style="display:none;">⚠️ Low Availability</span></h3>${extra}</div><div class="cm-stats">${pill("badge-act", "act", "Active", "Actv")} + ${pill("badge-phn", "phn", "On Phone", "Phn")} + ${pill("badge-brk", "brk", "On Break", "Brk")} = ${pill("badge-tot", "tot", "Total", "Tot")}</div></div><div class="cm-list" id="cm-list-${key}"></div></div>`;
    };

    const DASH_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Alegreya:wght@700&family=Cookie&family=Lexend:wght@700&family=Fraunces&display=swap');
#cm-root, #cm-root * { box-sizing: border-box; font-family: "Lexend", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-weight: 700 !important; }
#cm-root { position: fixed; height: 100%; width: 100%; top: 0; right: 0; background-color: rgba(0, 0, 0, 0.45); z-index: 9999; display: flex; justify-content: flex-end; align-items: center; padding: 20px; pointer-events: none; }
#cm-root .cm-wrap { position: relative; pointer-events: auto; width: 100%; max-width: 320px; height: auto; max-height: 95vh; background: rgba(255, 255, 255, 0.88); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border-radius: 20px; box-shadow: 0 16px 40px rgba(0,0,0,0.08), 0 1px 3px rgba(0,0,0,0.02); padding: 16px; border: 1px solid rgba(255, 255, 255, 0.8); color: #1D1D1F; transition: max-width 0.25s cubic-bezier(0.16, 1, 0.3, 1); display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
#cm-root .cm-wrap.cm-full { max-width: 400px; }
#cm-root .cm-close { position: absolute; top: 10px; right: 10px; background: rgba(255, 255, 255, 0.9); backdrop-filter: blur(10px); border: 1px solid rgba(0,0,0,0.06); cursor: pointer; z-index: 20; border-radius: 50%; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,0.08); transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
#cm-root .cm-close:hover { background: #FFFFFF; transform: scale(1.08); }
#cm-root .cm-close img { width: 11px; height: 11px; opacity: 0.6; }
#cm-root .cm-card { display: flex; flex-direction: column; width: 100%; background: rgba(255, 255, 255, 0.5); border-radius: 14px; padding: 10px; border: 1px solid rgba(0,0,0,0.05); min-height: 0; height: auto; flex: 0 1 auto; }
#cm-root #cm-card-bau { max-height: 100%; }
#cm-root #cm-card-lm { max-height: 70%; }
#cm-root .cm-head { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; width: 100%; flex-shrink: 0; }
#cm-root .cm-head-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
#cm-root .cm-head h3 { margin: 0; font-size: 11px; color: #86868B; text-transform: uppercase; letter-spacing: 0.8px; display: flex; align-items: center; gap: 6px; }
#cm-root .cm-toggle { padding: 3px 9px; font-size: 10px; cursor: pointer; border: 1px solid rgba(0,0,0,0.1); border-radius: 9999px; background: rgba(255, 255, 255, 0.85); color: #1D1D1F; transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: 0 1px 3px rgba(0,0,0,0.04); white-space: nowrap; }
#cm-root .cm-toggle:hover { background: #FFFFFF; transform: translateY(-1px); box-shadow: 0 2px 6px rgba(0,0,0,0.08); }
#cm-root .cm-toggle:active { transform: scale(0.96); }
#cm-root .cm-stats { display: flex; gap: 5px; justify-content: flex-start; align-items: center; width: 100%; }
#cm-root .cm-pill { font-size: 9.5px; padding: 2px 7px; border-radius: 9999px; white-space: nowrap; }
#cm-root .badge-act { background: rgba(52, 199, 89, 0.12); color: #248A3D; border: 1px solid rgba(52, 199, 89, 0.2); }
#cm-root .badge-phn { background: rgba(255, 59, 48, 0.12); color: #D70015; border: 1px solid rgba(255, 59, 48, 0.2); }
#cm-root .badge-brk { background: rgba(255, 149, 0, 0.12); color: #C77000; border: 1px solid rgba(255, 149, 0, 0.2); }
#cm-root .badge-tot { background: rgba(142, 142, 147, 0.12); color: #636366; border: 1px solid rgba(142, 142, 147, 0.2); }
#cm-root .cm-card.cm-warn { animation: pulseHealth 2.5s infinite; border-color: rgba(255, 59, 48, 0.6); box-shadow: 0 0 20px rgba(255, 59, 48, 0.2); }
@keyframes pulseHealth { 0%, 100% { border-color: rgba(0, 0, 0, 0.05); } 50% { border-color: rgba(255, 59, 48, 0.6); } }
#cm-root .cm-warn-txt { font-size: 9.5px; color: #FF3B30; text-transform: uppercase; letter-spacing: 0.5px; }
#cm-root .cm-cols { display: flex; width: 100%; gap: 8px; align-items: center; padding: 0 2px 4px 2px; box-sizing: border-box; flex-shrink: 0; }
#cm-root .col-spacer { width: 54px; min-width: 54px; flex-shrink: 0; }
#cm-root .col-grid { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(56px, auto) minmax(56px, auto) minmax(20px, auto); gap: 6px; padding: 0 10px; font-size: 8.5px; color: #86868B; text-transform: uppercase; letter-spacing: 0.4px; }
#cm-root .col-grid span { text-align: center; display: flex; align-items: center; justify-content: center; }
#cm-root .cm-list { flex-grow: 1; overflow-y: auto; overflow-x: hidden; padding: 2px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid rgba(0,0,0,0.05); padding-top: 10px; width: 100%; min-height: 0; }
#cm-root .cm-group { display: flex; width: 100%; gap: 8px; align-items: flex-start; }
#cm-root .grp-lbl { flex-shrink: 0; width: 54px; text-align: left; font-size: 15px !important; font-family: "Cookie", cursive !important; color: #86868B; letter-spacing: 0.3px; padding: 5px 2px; border-left: 2px solid rgba(0,0,0,0.1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; text-transform: none; }
#cm-root .grp-lbl.is-me { color: #0071E3; border-left-color: #0071E3; background: rgba(0, 113, 227, 0.08); border-radius: 0 3px 3px 0; }
#cm-root .grp-stack { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
#cm-root .cm-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-radius: 12px; transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: 0 2px 6px rgba(0,0,0,0.02); position: relative; background-clip: padding-box; border: 1px solid rgba(255, 255, 255, 0.6); z-index: 1; width: 100%; min-width: 0; }
#cm-root .cm-row.is-full { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(56px, auto) minmax(56px, auto) minmax(20px, auto); gap: 6px; padding: 6px 10px; }
#cm-root .cm-row:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(0,0,0,0.05); }
#cm-root .cm-row::before { content: ''; position: absolute; inset: 0; border-radius: 12px; padding: 1.5px; margin: -1.5px; background: conic-gradient(var(--st-color) var(--progress), var(--st-track) var(--progress)); -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor; mask-composite: exclude; pointer-events: none; z-index: -1; }
@keyframes pulseWarning { 0%, 100% { filter: drop-shadow(0 0 2px var(--st-color)); } 50% { filter: drop-shadow(0 0 8px var(--st-color)); } }
#cm-root .cm-row.is-over::before { animation: pulseWarning 1.5s infinite ease-in-out; }
#cm-root .row-left { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; min-width: 0; flex-shrink: 1; }
#cm-root .row-left span, #cm-root .row-left .row-name { font-size: 11.5px; letter-spacing: 0.2px; color: #1D1D1F; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#cm-root .row-name { font-family: "Alegreya", serif !important; font-size: 12px !important; }
#cm-root .row-info { display: flex; flex-direction: column; min-width: 0; overflow: hidden; justify-content: center; }
#cm-root .row-avatar { width: 24px; height: 24px; min-width: 24px; border-radius: 7px; object-fit: cover; border: 1px solid rgba(0,0,0,0.05); flex-shrink: 0; }
#cm-root .row-right { position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; text-align: right; flex-shrink: 0; }
#cm-root .row-meta { display: flex; flex-direction: column; text-align: right; }
#cm-root .row-col { position: relative; z-index: 1; display: flex; flex-direction: column; justify-content: center; text-align: center; min-width: 0; }
#cm-root .row-time, #cm-root .row-subtime { font-family: "Fraunces", sans-serif !important; font-size: 11.5px !important; color: #1D1D1F; opacity: 0.95; font-variant-numeric: tabular-nums; letter-spacing: -0.2px; line-height: 1.2; white-space: nowrap; }
#cm-root .row-subtime { display: inline; }
#cm-root .row-status, #cm-root .row-info .row-status { font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important; font-size: 9.5px; letter-spacing: 0.25px; display: inline-block; margin-top: 1px; line-height: 1.2; }
#cm-root .row-info .row-status { font-size: 9px; margin-top: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#cm-root .row-right img, #cm-root .row-ico img { width: 16px; height: 16px; min-width: 16px; max-width: 16px; max-height: 16px; object-fit: contain; opacity: 0.85; display: block; flex-shrink: 0; }
#cm-root .row-ico { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 20px; flex-shrink: 0; }
#cm-root .st-active { background: rgba(230, 248, 236, 0.7); color: #064E3B; } #cm-root .st-active .row-status { color: #248A3D; }
#cm-root .st-phone { background: rgba(254, 238, 238, 0.7); color: #7F1D1D; } #cm-root .st-phone .row-status { color: #D70015; }
#cm-root .st-video { background: rgba(245, 235, 255, 0.7); color: #4C1D95; } #cm-root .st-video .row-status { color: #8944AB; }
#cm-root .st-email { background: rgba(230, 242, 255, 0.7); color: #0C4A6E; } #cm-root .st-email .row-status { color: #0071E3; }
#cm-root .st-coffee-break { background: rgba(255, 244, 230, 0.7); color: #78350F; } #cm-root .st-coffee-break .row-status { color: #C77000; }
#cm-root .st-lunch-break { background: rgba(255, 250, 230, 0.7); color: #713F12; } #cm-root .st-lunch-break .row-status { color: #A16207; }
#cm-root .st-break { background: rgba(242, 242, 247, 0.7); color: #374151; } #cm-root .st-break .row-status { color: #636366; }
#cm-root [animation="breathe"] { animation: breathe 2s infinite ease-in-out; }
@keyframes breathe { 0%, 100% { transform: scale(1); opacity: 0.8; } 50% { transform: scale(1.15); opacity: 1; } }
#cm-root [animation="rock"] { animation: rock 3s infinite ease-in-out; transform-origin: bottom center; }
@keyframes rock { 0%, 100% { transform: rotate(-10deg); } 50% { transform: rotate(10deg); } }
#cm-root [animation="bounce-y"] { animation: bounce-y 1.5s infinite ease-in-out; }
@keyframes bounce-y { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
#cm-root [animation="ring"] { animation: ring 2s infinite ease-in-out; }
@keyframes ring { 0%, 100% { transform: rotate(0); } 10%, 30%, 50% { transform: rotate(12deg); } 20%, 40%, 60% { transform: rotate(-12deg); } 70% { transform: rotate(0); } }
#cm-root [animation="fly"] { animation: fly 2.5s infinite ease-in-out; }
@keyframes fly { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(3px, -3px); } }
#cm-root [animation="fade-pulse"] { animation: fade-pulse 3s infinite ease-in-out; }
@keyframes fade-pulse { 0%, 100% { opacity: 0.4; transform: scale(0.95); } 50% { opacity: 1; transform: scale(1.05); } }
#cm-root .cm-list::-webkit-scrollbar { width: 4px; }
#cm-root .cm-list::-webkit-scrollbar-track { background: transparent; }
#cm-root .cm-list::-webkit-scrollbar-thumb { background-color: rgba(0,0,0,0.1); border-radius: 10px; }
@media screen and (max-width: 380px) { #cm-root .grp-lbl { display: none !important; } }
@media screen and (max-width: 320px) { #cm-root .cm-stats { display: none !important; } #cm-root .cm-head h3 { margin-bottom: 0; } }
@media screen and (max-width: 280px) { #cm-root .row-info { display: none !important; } }
@media screen and (max-width: 240px) { #cm-root .row-right img, #cm-root .row-ico img { display: none !important; } }
@media screen and (max-width: 220px) { #cm-root .row-subtime { display: none !important; } }
`;

    const initDash = () => {
        $('[aria-selected="false"]')?.click();
        const target = $(".agent-table-container");
        if (!target)
            return console.warn(
                "Dash: .agent-table-container not found on this page.",
            );

        const me =
            $("[alt='profile photo']")?.src?.match(/photos\/([^/?]+)/)?.[1] ??
            "Unknown";
        const isAdmin = me.toLowerCase() === "vongoc";
        let full = !isAdmin;
        const layoutLabel = () => (full ? "Layout: Full" : "Layout: Simple");

        $("#cm-styles")?.remove();
        const styleEl = document.createElement("style");
        styleEl.id = "cm-styles";
        styleEl.textContent = DASH_CSS;
        mountPoint().appendChild(styleEl);

        $("#cm-root")?.remove();
        const root = document.createElement("div");
        root.id = "cm-root";
        const toggleBtn = isAdmin
            ? `<button class="cm-toggle" id="cm-layout-toggle" title="Switch layout">${layoutLabel()}</button>`
            : "";
        root.innerHTML = toSafeHTML(
            `<div class="cm-wrap ${full ? "cm-full" : ""}" id="cm-wrap-shell"><button class="cm-close" title="Close"><img src="${CDN}9403/9403346.png" alt="Close"/></button>${cardHtml("lm", "LM Team Status", toggleBtn)}${cardHtml("bau", "BAU Team Status")}</div>`,
        );
        document.body.appendChild(root);

        const q = (s) => $(s, root);
        const img = (id, alt, extra = "") =>
            `<img src="${CDN}${id}.png" alt="${esc(alt)}" loading="lazy"${extra} />`;

        const renderSection = (agents, suffix) => {
            const act = agents.filter((a) => a.statusKey === "active").length;
            const phn = agents.filter(
                (a) => a.statusKey === "phone" || a.statusKey === "video",
            ).length;
            const tot = agents.length;
            const low = tot > 0 && act / tot < 0.2;

            q(`#cnt-act-${suffix}`).textContent = `Actv: ${act}`;
            q(`#cnt-phn-${suffix}`).textContent = `Phn: ${phn}`;
            q(`#cnt-brk-${suffix}`).textContent = `Brk: ${tot - act - phn}`;
            q(`#cnt-tot-${suffix}`).textContent = `Tot: ${tot}`;

            const card = q(`#cm-card-${suffix}`);
            card.classList.toggle("cm-warn", low);
            card.style.display = tot ? "flex" : "none";
            q(`#cm-health-warn-${suffix}`).style.display = low
                ? "inline"
                : "none";

            const groups = [];
            for (const a of agents) {
                const isUser = a.ldap === me;
                const label = isUser
                    ? "You"
                    : a.statusKey === "phone" || a.statusKey === "video"
                      ? "On Call"
                      : a.statusKey.includes("break")
                        ? a.statusKey.split("-")[0]
                        : a.displayStatus;
                if (groups.at(-1)?.label !== label)
                    groups.push({ label, isUser, rows: [] });
                groups.at(-1).rows.push(a);
            }

            const listEl = q(`#cm-list-${suffix}`);
            const structKey = `${full ? 1 : 0}|${groups
                .map(
                    (g) =>
                        `${g.label}:${g.rows
                            .map(
                                (a) =>
                                    `${a.ldap}\0${a.statusKey}\0${a.displayStatus}\0${a.s1}\0${a.s2}\0${a.img}`,
                            )
                            .join("\x1f")}`,
                )
                .join("\x1e")}`;

            // Fast path: update timers and progress in place so CSS animations and avatars stay smooth.
            if (listEl.dataset.structKey === structKey) {
                const rowEls = $$(".cm-row", listEl);
                if (rowEls.length === agents.length) {
                    for (let i = 0; i < agents.length; i++) {
                        const a = agents[i];
                        const rowEl = rowEls[i];
                        const st = STATUS[a.statusKey] || STATUS.default;
                        const pct = `${Math.min((a.secs / st.max) * 100, 100).toFixed(1)}%`;
                        if (rowEl.style.getPropertyValue("--progress") !== pct)
                            rowEl.style.setProperty("--progress", pct);
                        rowEl.classList.toggle("is-over", a.secs >= st.max);
                        if (full) {
                            const times = $$(".row-time", rowEl);
                            const v0 = a.lastChange || "-";
                            const v1 = a.inState || "-";
                            if (times[0] && times[0].textContent !== v0)
                                times[0].textContent = v0;
                            if (times[1] && times[1].textContent !== v1)
                                times[1].textContent = v1;
                        } else {
                            const timeEl = $(".row-time", rowEl);
                            const subEl = $(".row-subtime", rowEl);
                            const v0 = `${a.lastChange} `;
                            const v1 = `(${a.inState})`;
                            if (
                                timeEl?.firstChild?.nodeType === 3 &&
                                timeEl.firstChild.nodeValue !== v0
                            )
                                timeEl.firstChild.nodeValue = v0;
                            if (subEl && subEl.textContent !== v1)
                                subEl.textContent = v1;
                        }
                    }
                    return;
                }
            }

            let html = full
                ? '<div class="cm-cols"><div class="col-spacer"></div><div class="col-grid"><span>Agent</span><span>Last Change</span><span>In State</span><span></span></div></div>'
                : "";

            for (const g of groups) {
                const rowsHtml = g.rows
                    .map((a) => {
                        const st = STATUS[a.statusKey] || STATUS.default;
                        const pct = Math.min(
                            (a.secs / st.max) * 100,
                            100,
                        ).toFixed(1);
                        const isAct = a.statusKey === "active";
                        const icons =
                            (st.ico
                                ? img(
                                      st.ico,
                                      `${a.statusKey} icon`,
                                      ` animation="${st.anim}"`,
                                  )
                                : "") +
                            (isAct && a.s1 === "busy"
                                ? img("17720/17720299", "non_phone")
                                : "") +
                            (isAct && a.s2 === "busy"
                                ? img("11305/11305490", "non_video")
                                : "");
                        const av = `<img class="row-avatar" src="${esc(a.img)}" alt="${esc(a.ldap)}" loading="lazy" />`;
                        const nm = `<span class="row-name">${esc(a.ldap)}</span>`;
                        const ds = `<span class="row-status">${esc(a.displayStatus)}</span>`;
                        const inner = full
                            ? `<div class="row-left">${av}<div class="row-info">${nm}${ds}</div></div><div class="row-col"><span class="row-time">${esc(a.lastChange || "-")}</span></div><div class="row-col"><span class="row-time">${esc(a.inState || "-")}</span></div><div class="row-ico">${icons}</div>`
                            : `<div class="row-left">${av}${nm}</div><div class="row-right"><div class="row-meta"><span class="row-time">${esc(a.lastChange)} <span class="row-subtime">(${esc(a.inState)})</span></span>${ds}</div>${icons}</div>`;
                        return `<div class="cm-row st-${a.statusKey}${a.secs >= st.max ? " is-over" : ""}${full ? " is-full" : ""}" style="--progress: ${pct}%; --st-color: ${st.color}; --st-track: ${st.track};" data-ldap="${esc(a.ldap)}">${inner}</div>`;
                    })
                    .join("");
                html += `<div class="cm-group"><div class="grp-lbl ${g.isUser ? "is-me" : ""}">${esc(g.label)}</div><div class="grp-stack">${rowsHtml}</div></div>`;
            }

            listEl.innerHTML = toSafeHTML(html);
            listEl.dataset.structKey = structKey;
        };

        const prio = (a) => (STATUS[a.statusKey] || STATUS.default).prio;

        const update = () => {
            if (!root.isConnected) return;
            try {
                const agents = $$("tbody tr", target)
                    .map((row) => {
                        const c = row.querySelectorAll("td");
                        if (c.length < 10) return null;
                        const s1 = stateOf(c[5]);
                        const s2 = stateOf(c[8]);
                        let displayStatus = txt(c[3]);
                        if (
                            displayStatus === "Active" &&
                            s1 === "busy" &&
                            s2 === "busy"
                        )
                            displayStatus = "Break";
                        const statusKey = displayStatus
                            .toLowerCase()
                            .replace(/\s+/g, "-")
                            .replace(/[^a-z0-9-]/g, "");
                        const p = `${txt(c[10])},${txt(c[13])}`;
                        const pool =
                            p.includes("3028872") || p.includes("3014937")
                                ? "LM"
                                : p.includes("3004773")
                                  ? "BAU"
                                  : "";
                        return {
                            img: $("img", row)?.src || "",
                            ldap: txt(c[1]),
                            inState: fmtTime(txt(c[4])),
                            lastChange: fmtTime(txt(c[9])),
                            displayStatus,
                            statusKey,
                            secs: parseSecs(c[9]?.innerText),
                            pool,
                            s1,
                            s2,
                        };
                    })
                    .filter(Boolean)
                    .sort(
                        (a, b) =>
                            (b.ldap === me) - (a.ldap === me) ||
                            prio(a) - prio(b) ||
                            b.secs - a.secs,
                    );

                renderSection(
                    agents.filter((a) => a.pool === "BAU"),
                    "bau",
                );
                renderSection(
                    agents.filter((a) => a.pool === "LM"),
                    "lm",
                );
            } catch (e) {
                console.error("Dash render error:", e);
            }
        };

        let timer;
        const observer = new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(update, 150);
        });
        observer.observe(target, {
            attributes: true,
            childList: true,
            subtree: true,
            characterData: true,
        });

        const stopDash = () => {
            observer.disconnect();
            clearTimeout(timer);
            root.remove();
            styleEl.remove();
        };
        cleanups.push(stopDash);

        root.addEventListener("click", (e) => {
            if (e.target.closest(".cm-close")) return G.teardown();
            if (isAdmin && e.target.closest("#cm-layout-toggle")) {
                full = !full;
                q("#cm-wrap-shell").classList.toggle("cm-full", full);
                q("#cm-layout-toggle").textContent = layoutLabel();
                update();
            }
        });

        window.__TDCX_FEATURE__ = "Dash";
        update();
    };

    /* ============================================================
     * MODULE 2: TDCX LOADER (Apps Script hub)
     * ============================================================ */
    const initLoader = () => {
        const APP_ID =
            "AKfycbxrNdEKHtfIT6JvM7rFj6RcrEaP-6XRF7IiY1Frx4YUIjSe3j_Q9ZZLVBbkVEL4r5_d1g";
        const APP_URL =
            `https://script.google.com/a/macros/google.com/s/${APP_ID}/exec`;
        const hostQ = `host=${encodeURIComponent(location.host)}`;
        const rawUrl = `${APP_URL}?page=loader&${hostQ}&t=${Date.now()}`;

        const getLdap = () => {
            try {
                let p =
                    localStorage.getItem("toolytics_profile") ||
                    localStorage.getItem("TOOLYTICS_PROFILE");
                if (!p) {
                    const k = Object.keys(localStorage).find(
                        (key) => key.toLowerCase() === "toolytics_profile",
                    );
                    if (k) p = localStorage.getItem(k);
                }
                if (p?.trim()) return p.replace(/['"]+/g, "").trim();
            } catch {}
            return (
                $("[alt='profile photo']")?.src?.match(/photos\/([^/?]+)/)?.[1] ||
                "Unknown"
            );
        };

        const createLoaderUI = () => {
            $("#omnitool-loader-status")?.remove();
            const SVG_NS = "http://www.w3.org/2000/svg";
            const anims = [];
            const runAnim = (node, frames, opts) => {
                if (typeof node?.animate !== "function") return null;
                try {
                    const a = node.animate(frames, opts);
                    anims.push(a);
                    return a;
                } catch {
                    return null;
                }
            };
            const stopAnims = () => {
                while (anims.length) {
                    try {
                        anims.pop().cancel();
                    } catch {}
                }
            };
            const svgEl = (tag, attrs = {}, parent) => {
                const n = document.createElementNS(SVG_NS, tag);
                for (const [k, v] of Object.entries(attrs))
                    n.setAttribute(k, String(v));
                parent?.appendChild(n);
                return n;
            };

            const root = document.createElement("div");
            root.id = "omnitool-loader-status";
            root.setAttribute("role", "status");
            root.setAttribute("aria-live", "polite");
            root.setAttribute("aria-label", "Loading Omnitool");
            root.style.cssText =
                "all:initial;position:fixed;bottom:20px;left:20px;z-index:2147483647;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background-color:rgba(255,255,255,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,0.1);box-shadow:0 4px 12px rgba(15,23,42,0.12),0 1px 2px rgba(15,23,42,0.06);pointer-events:none;user-select:none;transition:background-color 180ms ease,border-color 180ms ease,box-shadow 180ms ease;";

            const svg = svgEl(
                "svg",
                {
                    width: 24,
                    height: 24,
                    viewBox: "0 0 28 28",
                    "aria-hidden": "true",
                },
                root,
            );
            svg.style.cssText =
                "display:block;width:24px;height:24px;min-width:24px;min-height:24px;overflow:visible;";

            const spinGroup = svgEl("g", {}, svg);
            spinGroup.style.transition = "opacity 160ms ease";

            // Subtle hairline track
            svgEl(
                "circle",
                {
                    cx: 14,
                    cy: 14,
                    r: 10,
                    fill: "none",
                    stroke: "rgba(24,24,27,0.09)",
                    "stroke-width": 1.8,
                },
                spinGroup,
            );

            // Outer elastic sweeping arc (clockwise, circumference 2*pi*10 ≈ 62.83)
            const outerWrap = svgEl("g", {}, spinGroup);
            outerWrap.style.transformOrigin = "14px 14px";
            outerWrap.style.transformBox = "view-box";
            const outerArc = svgEl(
                "circle",
                {
                    cx: 14,
                    cy: 14,
                    r: 10,
                    fill: "none",
                    stroke: "#18181B",
                    "stroke-width": 2.2,
                    "stroke-linecap": "round",
                    "stroke-dasharray": "22 41",
                    "stroke-dashoffset": 0,
                },
                outerWrap,
            );

            // Inner counter-rotating symmetrical dual-arc reticle (r=5.4, circumference ≈ 33.93)
            const innerWrap = svgEl("g", {}, spinGroup);
            innerWrap.style.transformOrigin = "14px 14px";
            innerWrap.style.transformBox = "view-box";
            svgEl(
                "circle",
                {
                    cx: 14,
                    cy: 14,
                    r: 5.4,
                    fill: "none",
                    stroke: "#71717A",
                    "stroke-width": 1.65,
                    "stroke-linecap": "round",
                    "stroke-dasharray": "7.5 9.46",
                },
                innerWrap,
            );

            // Center anchor dot
            svgEl(
                "circle",
                { cx: 14, cy: 14, r: 1.35, fill: "#18181B" },
                spinGroup,
            );

            // Timeout warning icon (hidden until 12s timeout)
            const warnGroup = svgEl("g", { opacity: 0 }, svg);
            warnGroup.style.transformOrigin = "14px 14px";
            warnGroup.style.transformBox = "view-box";
            warnGroup.style.opacity = "0";
            svgEl(
                "circle",
                {
                    cx: 14,
                    cy: 14,
                    r: 9.5,
                    fill: "rgba(217,119,6,0.1)",
                    stroke: "#D97706",
                    "stroke-width": 1.8,
                },
                warnGroup,
            );
            svgEl(
                "line",
                {
                    x1: 14,
                    y1: 9.2,
                    x2: 14,
                    y2: 14.8,
                    stroke: "#B45309",
                    "stroke-width": 2,
                    "stroke-linecap": "round",
                },
                warnGroup,
            );
            svgEl(
                "circle",
                { cx: 14, cy: 18.2, r: 1.15, fill: "#B45309" },
                warnGroup,
            );

            (document.body || document.documentElement).appendChild(root);

            runAnim(
                root,
                [
                    { opacity: 0, transform: "translateY(8px) scale(0.9)" },
                    { opacity: 1, transform: "translateY(0) scale(1)" },
                ],
                { duration: 200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
            );
            runAnim(
                outerWrap,
                [
                    { transform: "rotate(-90deg)" },
                    { transform: "rotate(270deg)" },
                ],
                { duration: 1800, iterations: Infinity, easing: "linear" },
            );
            runAnim(
                outerArc,
                [
                    { strokeDasharray: "6 57", strokeDashoffset: 0 },
                    {
                        strokeDasharray: "40 23",
                        strokeDashoffset: -14,
                        offset: 0.5,
                    },
                    { strokeDasharray: "6 57", strokeDashoffset: -62.83 },
                ],
                {
                    duration: 1350,
                    iterations: Infinity,
                    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
                },
            );
            runAnim(
                innerWrap,
                [
                    { transform: "rotate(360deg)" },
                    { transform: "rotate(0deg)" },
                ],
                {
                    duration: 1500,
                    iterations: Infinity,
                    easing: "cubic-bezier(0.45, 0.05, 0.55, 0.95)",
                },
            );

            let removing = false;
            const setTimedOut = () => {
                if (removing) return;
                stopAnims();
                spinGroup.style.opacity = "0";
                warnGroup.setAttribute("opacity", "1");
                warnGroup.style.opacity = "1";
                runAnim(
                    warnGroup,
                    [
                        { opacity: 0, transform: "scale(0.8)" },
                        { opacity: 1, transform: "scale(1)" },
                    ],
                    { duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
                );
                root.setAttribute("aria-label", "Omnitool load timed out");
                root.style.backgroundColor = "rgba(255,251,235,0.96)";
                root.style.borderColor = "rgba(217,119,6,0.4)";
                root.style.boxShadow =
                    "0 4px 12px rgba(180,83,9,0.16),0 1px 2px rgba(180,83,9,0.08)";
            };

            const remove = () => {
                if (removing) return;
                removing = true;
                let cleaned = false;
                const finish = () => {
                    if (cleaned) return;
                    cleaned = true;
                    stopAnims();
                    root.remove();
                };
                if (!root.isConnected || typeof root.animate !== "function")
                    return finish();
                const exitAnim = runAnim(
                    root,
                    [
                        { opacity: 1, transform: "translateY(0) scale(1)" },
                        { opacity: 0, transform: "translateY(4px) scale(0.88)" },
                    ],
                    {
                        duration: 180,
                        easing: "cubic-bezier(0.4, 0, 1, 1)",
                        fill: "forwards",
                    },
                );
                if (!exitAnim) return finish();
                exitAnim.onfinish = finish;
                setTimeout(finish, 240);
            };

            return { setTimedOut, remove };
        };

        const loaderUI = createLoaderUI();

        let settled = false;
        let loadTimer = null;
        const clearLoader = () => {
            if (settled) return;
            settled = true;
            G.loadingAt = 0;
            clearTimeout(loadTimer);
            loaderUI.remove();
        };

        const launchFallback = () => {
            clearLoader();
            console.warn("TDCX: CSP detected. Opening standalone window.");
            window.open(
                `${APP_URL}?page=standalone&${hostQ}&user=${encodeURIComponent(getLdap())}&from=${encodeURIComponent(location.href)}`,
                "TDCXHub",
                "width=450,height=850,scrollbars=yes,resizable=yes",
            );
        };

        G.loadingAt = Date.now();
        loadTimer = setTimeout(() => {
            if (settled) return;
            G.loadingAt = 0;
            loaderUI.setTimedOut();
            loadTimer = setTimeout(clearLoader, 2500);
        }, 12000);
        cleanups.push(clearLoader);

        try {
            $("#omnitool-tdcx-loader")?.remove(); // avoid stacking script tags on re-run
            const s = document.createElement("script");
            s.id = "omnitool-tdcx-loader";
            s.src = toSafeURL(rawUrl);
            s.onerror = launchFallback;
            s.onload = () => {
                clearLoader();
                console.log(`TDCX: loaded ${window.__TDCX_FEATURE__ || ""}`);
            };
            mountPoint().appendChild(s);
            cleanups.push(() => s.remove());
        } catch (err) {
            launchFallback();
        }
    };

    /* ============================================================
     * MODULE 3: SCREENSHOT DOWNLOADER (original bytes redirect)
     * ============================================================ */
    const initScreenshotDownload = () => {
        const id = location.pathname.split("/").filter(Boolean)[0];
        if (!id)
            return console.warn(
                "Screenshot: no image ID found in URL pathname.",
            );

        location.href = `https://screenshot.usercontent.corp.google.com/download/v1/images/${encodeURIComponent(id)}:download?alt=media&contentDispositionAttachment=true&originalBytes=true`;
    };

    /* ============================================================
     * MODULE 4: ADWORDS (conversion diagnostics helper)
     * ============================================================ */
    const initAdwords = async () => {
        const el = (tag, { parent, onClick, text, ...props } = {}) => {
            const node = Object.assign(document.createElement(tag), props);
            if (text !== undefined) node.textContent = text;
            if (onClick) node.addEventListener("click", onClick);
            parent?.appendChild(node);
            return node;
        };

        const setupCopy = (node, text, msg = "✓ Copied!") => {
            let timer;
            node.addEventListener("click", async (e) => {
                e.stopPropagation();
                try {
                    await navigator.clipboard.writeText(text);
                } catch (err) {
                    return console.error("Copy failed", err);
                }
                node.dataset.origText ||= node.textContent;
                node.textContent = msg;
                node.classList.add("is-copied");
                clearTimeout(timer);
                timer = setTimeout(() => {
                    node.textContent = node.dataset.origText;
                    node.classList.remove("is-copied");
                }, 1500);
            });
        };

        const getSelectedIds = () => [
            ...new Set(
                $$(".particle-table-row:not(.aw-hide)")
                    .filter((r) => {
                        const cb = $("mat-checkbox", r);
                        return (
                            r.classList.contains("particle-row-selected") ||
                            cb?.getAttribute("aria-checked") === "true" ||
                            cb?.hasAttribute("checked") ||
                            $(".mat-checkbox-container.checked", cb)
                        );
                    })
                    .map(
                        (r) =>
                            (
                                $(".conversion-name-cell .internal", r)?.dataset
                                    .originalId ||
                                $("a.ess-cell-link", r)?.href?.match(
                                    /ctId=(\d+)/,
                                )?.[1] ||
                                $(".conversion-name-cell .internal", r)
                                    ?.innerText
                            )?.match(/\d+/)?.[0],
                    )
                    .filter(Boolean),
            ),
        ];

        $("#aw-styles")?.remove();
        const styleEl = el("style", {
            id: "aw-styles",
            parent: mountPoint(),
            text: ".aw-ga4 { background-color: #FEF3D6; color: #B07505; border: 1px solid rgba(176,117,5,0.15); padding: 2px 6px; border-radius: 6px; font-weight: 600; cursor: pointer; user-select: none; } .aw-ads { background-color: #E2F5E9; color: #1E7F4E; border: 1px solid rgba(30,127,78,0.15); padding: 2px 6px; border-radius: 6px; font-weight: 600; cursor: pointer; user-select: none; } .aw-ec-badge { background-color: #1E8E3E; color: #FFFFFF; padding: 2px 6px; border-radius: 6px; font-size: 11px; font-weight: 700; margin-left: 6px; display: inline-block; vertical-align: middle; user-select: none; box-shadow: 0 1px 3px rgba(0,0,0,0.1); } .aw-hide { display: none !important; } .is-copied.aw-ga4, .is-copied.aw-ads { background-color: #3B72E6 !important; color: white !important; border-color: transparent !important; } .aw-src-cell, .aw-src-cell conversion-source-cell { display: flex !important; flex-wrap: wrap !important; align-items: center !important; gap: 4px !important; white-space: normal !important; overflow: visible !important; } .aw-src-cell .aw-ads, .aw-src-cell .aw-ga4 { box-sizing: border-box; display: inline-block; max-width: 100%; font-size: 11px; line-height: 1.3; word-break: break-all; } .aw-src-cell .aw-ec-badge { margin-left: 0; } #gpt-aw-container { position: fixed; bottom: 20px; left: 20px; z-index: 999; display: flex; flex-direction: column; gap: 8px; } .gpt-aw-row { display: flex; gap: 6px; align-items: center; } .gpt-aw-badge { padding: 8px 14px; background: #161920; color: #F1F3F5; border: 1px solid #2D323F; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: monospace; box-shadow: 0 4px 16px rgba(0,0,0,0.15); cursor: pointer; transition: all 0.2s ease; user-select: none; } .gpt-aw-badge:hover { background: #2D323F; } .gpt-aw-btn { padding: 8px 12px; background: #0071e3; color: #ffffff; border: 1px solid #0071e3; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,0.15); cursor: pointer; transition: all 0.2s ease; user-select: none; } .gpt-aw-btn:hover { background: #0077ed; } .aw-load-card { background: transparent; border: none; box-shadow: none; padding: 2px 0; color: #1F2937; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 12px; font-weight: 600; text-shadow: 0 1px 3px rgba(255,255,255,0.95), 0 0 6px rgba(255,255,255,0.9); transition: opacity 0.25s ease; user-select: none; } .aw-load-card.is-done { color: #1E8E3E; } .aw-load-card.is-warn { color: #D97706; } .aw-load-card.is-hiding { opacity: 0; pointer-events: none; }",
        });

        $("#gpt-aw-container")?.remove();
        const container = el("div", {
            id: "gpt-aw-container",
            parent: document.body || document.documentElement,
        });

        let cancelled = false;
        let sleepTimer = null;
        let sleepResolve = null;
        let hideTimer = null;
        let fadeTimer = null;
        const wait = (ms) =>
            new Promise((r) => {
                sleepResolve = r;
                sleepTimer = setTimeout(() => {
                    sleepResolve = null;
                    r();
                }, ms);
            });
        const stopAdwords = () => {
            cancelled = true;
            clearTimeout(sleepTimer);
            sleepResolve?.();
            sleepResolve = null;
            clearTimeout(hideTimer);
            clearTimeout(fadeTimer);
            container.remove();
            styleEl.remove();
        };
        cleanups.push(stopAdwords);
        window.__TDCX_FEATURE__ = "AdWords";

        const loadCard = el("div", {
            id: "aw-loading",
            className: "aw-load-card",
            parent: container,
        });
        loadCard.setAttribute("role", "status");
        loadCard.setAttribute("aria-live", "polite");

        const setLoading = (msg) => {
            if (cancelled) return;
            loadCard.textContent = msg;
        };

        const finishLoading = (state, msg, delay = 900) => {
            if (cancelled) return;
            loadCard.classList.remove("is-done", "is-warn");
            loadCard.classList.add(state === "warn" ? "is-warn" : "is-done");
            loadCard.textContent =
                state === "warn" ? `! ${msg}` : `✓ ${msg}`;
            clearTimeout(hideTimer);
            clearTimeout(fadeTimer);
            hideTimer = setTimeout(() => {
                if (cancelled) return;
                loadCard.classList.add("is-hiding");
                fadeTimer = setTimeout(() => {
                    if (cancelled) return;
                    loadCard.remove();
                    if (!container.children.length) {
                        container.remove();
                        styleEl.remove();
                    }
                }, 260);
            }, delay);
        };

        const isShown = (n) =>
            !("getBoundingClientRect" in n) ||
            n.getBoundingClientRect().width > 0;

        const findPaginationBtn = () => {
            const btns = $$(
                'pagination-bar [aria-label*="Show rows"], pagination-bar dropdown-button [buttondecorator], pagination-bar dropdown-button .button',
            );
            return btns.find(isShown) || btns[0] || null;
        };

        const ensure500Rows = async () => {
            const btn = findPaginationBtn();
            if (!btn) return;
            const curText = $(".button-text", btn)?.textContent?.trim();
            if (
                curText === "500" ||
                btn.getAttribute("aria-label")?.includes("500")
            )
                return;

            setLoading("Showing 500 rows...");
            const prevCount = $$(".particle-table-row").length;
            const prevRange =
                $("pagination-bar .selected")?.innerText?.trim() || "";
            btn.click();

            const popupId = btn.getAttribute("aria-controls");
            const findOpt = () => {
                const scope =
                    (popupId && document.getElementById(popupId)) || document;
                const items = $$(
                    'material-select-dropdown-item, [role="option"], material-list-item',
                    scope,
                );
                const all = items.length
                    ? items
                    : $$(
                          'material-select-dropdown-item, [role="option"], .acx-overlay-container material-list-item',
                      );
                const matches = all.filter(
                    (n) => n.textContent?.trim() === "500",
                );
                return matches.find(isShown) || matches[0] || null;
            };

            let opt500 = findOpt();
            for (let i = 0; i < 15 && !opt500; i++) {
                await wait(100);
                if (cancelled) return;
                opt500 = findOpt();
            }
            if (!opt500) {
                if (btn.getAttribute("aria-expanded") === "true") btn.click();
                return;
            }

            opt500.click();

            let stableTicks = 0;
            let lastCount = prevCount;
            for (let i = 0; i < 25; i++) {
                await wait(200);
                if (cancelled) return;
                const curBtn = btn.isConnected ? btn : findPaginationBtn();
                const nowBtnText =
                    curBtn && $(".button-text", curBtn)?.textContent?.trim();
                const nowCount = $$(".particle-table-row").length;
                const nowRange =
                    $("pagination-bar .selected")?.innerText?.trim() || "";
                const loadingBar = $(
                    "conversion-container-loader .progress-bar",
                )?.children.length;

                const changed =
                    nowBtnText === "500" ||
                    nowCount !== prevCount ||
                    nowRange !== prevRange;
                if (changed && !loadingBar) {
                    if (nowCount === lastCount) {
                        stableTicks++;
                        if (stableTicks >= 2) break;
                    } else {
                        stableTicks = 0;
                    }
                }
                lastCount = nowCount;
            }
        };

        const navGoals = $('[id="navigation.goals"]');
        const clickedGoals = Boolean(navGoals && !$(".selected", navGoals));
        if (clickedGoals) {
            $("a", navGoals)?.click();
            setLoading("Opening Goals & Diagnostics...");
        } else {
            setLoading("Loading conversion data...");
        }

        const maxDataPolls = clickedGoals ? 10 : 5;
        let data = window.conversions_data?.SHARED_ALL_ENABLED_CONVERSIONS;
        for (let i = 0; i < maxDataPolls && !data; i++) {
            await wait(500);
            if (cancelled) return;
            data = window.conversions_data?.SHARED_ALL_ENABLED_CONVERSIONS;
        }
        if (!data) {
            console.warn(
                "AdWords: conversions_data not available on this page.",
            );
            return finishLoading("warn", "No conversion data found", 2500);
        }

        if (!$('[id*="diagnosticsHome"]')) {
            setLoading(
                clickedGoals
                    ? "Opening Goals & Diagnostics..."
                    : "Waiting for Diagnostics view...",
            );
            for (let i = 0; i < 25 && !$('[id*="diagnosticsHome"]'); i++) {
                await wait(200);
                if (cancelled) return;
            }
        }

        await ensure500Rows();
        if (cancelled) return;

        const rawData = typeof data === "string" ? data : JSON.stringify(data);
        const uniqueIds = [
            ...new Set([...rawData.matchAll(/AW-(\d+)/g)].map((m) => m[1])),
        ];

        for (const id of uniqueIds) {
            const row = el("div", {
                className: "gpt-aw-row",
                parent: container,
            });
            setupCopy(
                el("div", {
                    className: "gpt-aw-badge",
                    text: `AW-${id}`,
                    parent: row,
                }),
                id,
                "Copied!",
            );
        }

        el("button", {
            className: "gpt-aw-btn",
            text: "EC Dashboard ↗",
            parent: el("div", { className: "gpt-aw-row", parent: container }),
            onClick: () => {
                const base =
                    "https://dashboards.corp.google.com/view/_0ded1099_6ef3_4bc9_bba0_2445840d1b69?f=";
                const sel = getSelectedIds();
                if (sel.length)
                    return window.open(
                        `${base}conversion_type_l3j54n:in:${sel.join(",")}`,
                        "_blank",
                    );
                if (uniqueIds.length)
                    return window.open(
                        `${base}conversion_tracking_id_5nuehn:in:${uniqueIds.join(",")}`,
                        "_blank",
                    );
                alert(
                    "No conversion rows selected and no AW tracking IDs found!",
                );
            },
        });

        const expandBtns = $$(".expand-more");
        expandBtns.forEach((b) => b.click());

        let parsed;
        try {
            parsed = typeof data === "string" ? JSON.parse(data) : data;
        } catch (e) {
            console.error("Adwords Data parsing failed", e);
            return finishLoading(
                "warn",
                "Failed to parse conversion data",
                2500,
            );
        }
        if (!Array.isArray(parsed?.[1])) {
            return finishLoading("warn", "Conversion list unavailable", 2500);
        }

        const dataMap = new Map(parsed[1].map((item) => [item[1], item]));
        const rawDiag = window.conversions_data?.CONVERSION_DIAGNOSTICS;
        const diagData =
            typeof rawDiag === "string"
                ? rawDiag
                : rawDiag
                  ? JSON.stringify(rawDiag)
                  : "";
        const diagCache = new Map();
        const inDiag = (id) => {
            if (!id || !diagData) return false;
            const key = String(id);
            if (diagCache.has(key)) return diagCache.get(key);
            const hit =
                diagData.includes(key) &&
                new RegExp(
                    `\\b${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
                ).test(diagData);
            diagCache.set(key, hit);
            return hit;
        };

        setLoading("Formatting conversion rows...");
        if (expandBtns.length) {
            await wait(300);
            if (cancelled) return;
            let prevRows = $$(".conversion-name-cell .internal").length;
            let stable = 0;
            for (let i = 0; i < 8; i++) {
                await wait(150);
                if (cancelled) return;
                const curRows = $$(".conversion-name-cell .internal").length;
                const loadingBar = $(
                    "conversion-container-loader .progress-bar",
                )?.children.length;
                if (!loadingBar && curRows === prevRows) {
                    if (++stable >= 2) break;
                } else {
                    stable = 0;
                }
                prevRows = curRows;
            }
        }

        if (cancelled) return;
        try {
            for (const cell of $$(".conversion-name-cell .internal")) {
                const row = cell.closest(".particle-table-row");
                const sourceCell =
                    row &&
                    $('[essfield="aggregated_conversion_source"]', row);
                const origSource = sourceCell
                    ? (sourceCell.dataset.origSource ||=
                          sourceCell.innerText?.trim() || "")
                    : "";

                if (row && !origSource.toLowerCase().includes("web")) {
                    row.classList.add("aw-hide");
                    continue;
                }
                const rawText = (cell.dataset.originalText ||= (
                    cell.innerText || ""
                ).trim());
                const num = rawText.match(/\d+/)?.[0];
                if (num) cell.dataset.originalId = num;
                const convActionId =
                    num ||
                    $("a.ess-cell-link", row)?.href?.match(/ctId=(\d+)/)?.[1] ||
                    "";

                const mapped =
                    dataMap.get(rawText) ||
                    (convActionId && dataMap.get(convActionId));
                if (!mapped) continue;

                const [type, convId] =
                    mapped[11] === 1
                        ? [
                              "aw-ads",
                              mapped[64]?.[2]?.[4]
                                  ?.split("'")?.[7]
                                  ?.split("/")?.[1],
                          ]
                        : mapped[11] === 32
                          ? ["aw-ga4", mapped[64]?.[1]?.[4]?.split("'")?.[3]]
                          : [];

                const hostEl =
                    $("conversion-source-cell", sourceCell) ||
                    sourceCell ||
                    cell.parentNode ||
                    cell;
                if (sourceCell) sourceCell.classList.add("aw-src-cell");

                if (
                    type &&
                    convId &&
                    sourceCell &&
                    !$(".aw-src-badge", hostEl)
                ) {
                    const badge = el("span", {
                        className: `aw-src-badge ${type}`,
                        text: convId,
                        title: `Click to copy: ${convId}`,
                        parent: hostEl,
                    });
                    setupCopy(badge, convId);
                }
                if (
                    (inDiag(convActionId) || inDiag(convId)) &&
                    !$(".aw-ec-badge", hostEl)
                ) {
                    el("span", {
                        className: "aw-ec-badge",
                        text: "EC",
                        title: "Enhanced Conversions Enabled",
                        parent: hostEl,
                    });
                }
            }
            for (const card of $$(
                "category-conversions-container-view, conversion-goal-card",
            )) {
                if (!$(".particle-table-row:not(.aw-hide)", card))
                    card.style.display = "none";
            }
            finishLoading("done", "Ready", 900);
        } catch (e) {
            console.error("Adwords decorate failed", e);
            finishLoading("warn", "Failed to format rows", 2500);
        }
    };

    /* ============================================================
     * BOOT: route by hostname
     * ============================================================ */
    const safeRun = (name, fn) => {
        try {
            Promise.resolve(fn()).catch((e) =>
                console.error(`Omnitool: ${name} failed`, e),
            );
        } catch (e) {
            console.error(`Omnitool: ${name} failed`, e);
        }
    };

    const runOnReady = (name, fn) => {
        if (document.readyState !== "loading") return safeRun(name, fn);
        const onReady = () => safeRun(name, fn);
        document.addEventListener("DOMContentLoaded", onReady, { once: true });
        cleanups.push(() =>
            document.removeEventListener("DOMContentLoaded", onReady),
        );
    };

    if (isDashHost) {
        runOnReady("dash", initDash);
    } else if (isAdwordsHost) {
        runOnReady("adwords", initAdwords);
    } else if (isScreenshotHost) {
        safeRun("screenshot", initScreenshotDownload);
    } else {
        safeRun("loader", initLoader);
    }
})();
