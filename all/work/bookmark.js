(() => {
    "use strict";

    /* ============================================================
     * SHARED CORE
     * ============================================================ */
    const host = location.hostname.toLowerCase();
    const isDashHost = host === "casemon2.corp.google.com";
    const isAdwordsHost = host === "adwords.corp.google.com";
    const isScreenshotHost = host === "screenshot.corp.google.com";

    const G = (window.__OMNITOOL__ ||= {});
    if (
        !isDashHost &&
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
    try {
        G.loader?.clear?.();
    } catch {}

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
    const makeWait = () => {
        let timer = null;
        let resolve = null;
        return {
            wait: (ms) =>
                new Promise((r) => {
                    resolve = r;
                    timer = setTimeout(() => {
                        resolve = null;
                        r();
                    }, ms);
                }),
            cancel: () => {
                clearTimeout(timer);
                timer = null;
                resolve?.();
                resolve = null;
            },
        };
    };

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

    // Shared precision circle loader for all bookmarklet modules and loaded units (window.__OMNITOOL__.loader)
    const createLoaderUI = (
        initialLabel = "Loading",
        initialBottom = 20,
        initialMode = "loading",
    ) => {
        $("#omnitool-loader-status")?.remove();
        const SVG_NS = "http://www.w3.org/2000/svg";
        const reducedMotion = Boolean(
            window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
        );
        const spinAnims = [];
        const iconAnims = [];
        const rootAnims = [];
        let rafId = 0;
        let fallbackTimer = null;

        const runAnim = (list, node, frames, opts) => {
            if (typeof node?.animate !== "function") return null;
            try {
                const a = node.animate(frames, opts);
                if (!a) return null;
                list.push(a);
                return a;
            } catch {
                return null;
            }
        };
        const stopList = (list) => {
            while (list.length) {
                try {
                    list.pop().cancel();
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
        root.setAttribute("aria-label", initialLabel || "Loading");
        root.style.cssText = `all:initial;position:fixed;bottom:${initialBottom}px;left:20px;z-index:2147483647;display:block;width:36px;height:36px;pointer-events:none;user-select:none;transition:bottom 180ms cubic-bezier(0.16, 1, 0.3, 1);`;

        // Shadow DOM isolates spinner transforms from host !important CSS without injecting CSP-blocked <style> tags.
        const container =
            typeof root.attachShadow === "function"
                ? root.attachShadow({ mode: "open" })
                : root;
        const badge = document.createElement("div");
        badge.style.cssText =
            "box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background-color:rgba(255,255,255,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,0.1);box-shadow:0 4px 12px rgba(15,23,42,0.12),0 1px 2px rgba(15,23,42,0.06);transition:background-color 180ms ease,border-color 180ms ease,box-shadow 180ms ease;";
        container.appendChild(badge);

        const svg = svgEl(
            "svg",
            {
                width: 24,
                height: 24,
                viewBox: "0 0 28 28",
                "aria-hidden": "true",
            },
            badge,
        );
        svg.style.cssText =
            "display:block;width:24px;height:24px;min-width:24px;min-height:24px;overflow:visible;";

        const spinGroup = svgEl("g", {}, svg);
        spinGroup.style.transition = "opacity 160ms ease";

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

        const outerWrap = svgEl("g", {}, spinGroup);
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

        const innerWrap = svgEl("g", {}, spinGroup);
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

        svgEl(
            "circle",
            { cx: 14, cy: 14, r: 1.35, fill: "#18181B" },
            spinGroup,
        );

        const doneGroup = svgEl("g", {}, svg);
        doneGroup.style.transformOrigin = "14px 14px";
        doneGroup.style.transformBox = "view-box";
        doneGroup.style.opacity = "0";
        svgEl(
            "circle",
            {
                cx: 14,
                cy: 14,
                r: 9.5,
                fill: "rgba(22,163,74,0.1)",
                stroke: "#16A34A",
                "stroke-width": 1.8,
            },
            doneGroup,
        );
        svgEl(
            "path",
            {
                d: "M9.8 14.3 L12.7 17.2 L18.4 11.2",
                fill: "none",
                stroke: "#15803D",
                "stroke-width": 2,
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
            },
            doneGroup,
        );

        const warnGroup = svgEl("g", {}, svg);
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

        if (!reducedMotion) {
            runAnim(
                rootAnims,
                badge,
                [
                    { opacity: 0, transform: "translateY(8px) scale(0.9)" },
                    { opacity: 1, transform: "translateY(0) scale(1)" },
                ],
                { duration: 200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
            );
        }

        let mode = null;
        let removing = false;
        let destroyed = false;
        let exitTimer = null;

        const stopSpin = () => {
            clearTimeout(fallbackTimer);
            fallbackTimer = null;
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            stopList(spinAnims);
            outerWrap.style.transformOrigin = "14px 14px";
            outerWrap.style.transformBox = "view-box";
            innerWrap.style.transformOrigin = "14px 14px";
            innerWrap.style.transformBox = "view-box";
            outerWrap.removeAttribute("transform");
            innerWrap.removeAttribute("transform");
            outerArc.setAttribute("stroke-dasharray", "22 41");
            outerArc.setAttribute("stroke-dashoffset", "0");
        };

        const startRafSpin = () => {
            clearTimeout(fallbackTimer);
            fallbackTimer = null;
            stopList(spinAnims);
            if (rafId || destroyed || mode !== "loading") return;
            // Clear CSS origin before SVG rotate(deg 14 14) so (14, 14) is not applied twice.
            outerWrap.style.transformOrigin = "";
            outerWrap.style.transformBox = "";
            innerWrap.style.transformOrigin = "";
            innerWrap.style.transformBox = "";
            const t0 = performance.now();
            const easeInOut = (p) =>
                p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            const tick = (now) => {
                if (destroyed || mode !== "loading" || !root.isConnected) {
                    rafId = 0;
                    return;
                }
                const elapsed = Math.max(0, now - t0);
                const outerDeg = -90 + ((elapsed % 1800) / 1800) * 360;
                const innerDeg = 360 - easeInOut((elapsed % 1500) / 1500) * 360;
                outerWrap.setAttribute(
                    "transform",
                    `rotate(${outerDeg.toFixed(2)} 14 14)`,
                );
                innerWrap.setAttribute(
                    "transform",
                    `rotate(${innerDeg.toFixed(2)} 14 14)`,
                );
                const sp = (elapsed % 1350) / 1350;
                const k = easeInOut(sp < 0.5 ? sp * 2 : (sp - 0.5) * 2);
                const dash = sp < 0.5 ? 6 + 34 * k : 40 - 34 * k;
                const offset = sp < 0.5 ? -14 * k : -14 - 48.83 * k;
                outerArc.setAttribute(
                    "stroke-dasharray",
                    `${dash.toFixed(2)} ${(63 - dash).toFixed(2)}`,
                );
                outerArc.setAttribute("stroke-dashoffset", offset.toFixed(2));
                rafId = requestAnimationFrame(tick);
            };
            rafId = requestAnimationFrame(tick);
        };

        // Active spinner always circles (even under prefers-reduced-motion) so loading never looks stuck.
        const startSpinAnims = () => {
            if (
                (spinAnims.length === 3 &&
                    spinAnims.every((a) => a.playState === "running")) ||
                rafId
            )
                return;
            stopSpin();
            const outerRot = runAnim(
                spinAnims,
                outerWrap,
                [
                    { transform: "rotate(-90deg)" },
                    { transform: "rotate(30deg)" },
                    { transform: "rotate(150deg)" },
                    { transform: "rotate(270deg)" },
                ],
                { duration: 1800, iterations: Infinity, easing: "linear" },
            );
            const outerStroke = runAnim(
                spinAnims,
                outerArc,
                [
                    { strokeDasharray: "6 57", strokeDashoffset: "0px" },
                    {
                        strokeDasharray: "40 23",
                        strokeDashoffset: "-14px",
                        offset: 0.5,
                    },
                    { strokeDasharray: "6 57", strokeDashoffset: "-62.83px" },
                ],
                {
                    duration: 1350,
                    iterations: Infinity,
                    easing: "cubic-bezier(0.42, 0, 0.2, 1)",
                },
            );
            const innerRot = runAnim(
                spinAnims,
                innerWrap,
                [
                    { transform: "rotate(360deg)" },
                    { transform: "rotate(240deg)" },
                    { transform: "rotate(120deg)" },
                    { transform: "rotate(0deg)" },
                ],
                {
                    duration: 1500,
                    iterations: Infinity,
                    easing: "cubic-bezier(0.45, 0.05, 0.55, 0.95)",
                },
            );
            if (!outerRot || !outerStroke || !innerRot) {
                startRafSpin();
                return;
            }
            let initialTransform = "none";
            try {
                initialTransform = getComputedStyle(outerWrap).transform;
            } catch {}
            fallbackTimer = setTimeout(() => {
                fallbackTimer = null;
                if (
                    removing ||
                    destroyed ||
                    mode !== "loading" ||
                    !root.isConnected ||
                    rafId
                )
                    return;
                const alive =
                    spinAnims.length === 3 &&
                    spinAnims.every(
                        (a) =>
                            a.playState === "running" &&
                            Number(a.currentTime) > 0,
                    );
                let moved = false;
                try {
                    const cur = getComputedStyle(outerWrap).transform;
                    moved = Boolean(
                        cur && cur !== "none" && cur !== initialTransform,
                    );
                } catch {}
                if (!alive || !moved) startRafSpin();
            }, 120);
        };

        const MODES = {
            loading: {
                group: spinGroup,
                fallback: "Loading",
                bg: "rgba(255,255,255,0.94)",
                border: "rgba(15,23,42,0.1)",
                shadow: "0 4px 12px rgba(15,23,42,0.12),0 1px 2px rgba(15,23,42,0.06)",
            },
            done: {
                group: doneGroup,
                fallback: "Done",
                bg: "rgba(240,253,244,0.96)",
                border: "rgba(22,163,74,0.38)",
                shadow: "0 4px 12px rgba(21,128,61,0.16),0 1px 2px rgba(21,128,61,0.08)",
            },
            warn: {
                group: warnGroup,
                fallback: "Warning",
                bg: "rgba(255,251,235,0.96)",
                border: "rgba(217,119,6,0.4)",
                shadow: "0 4px 12px rgba(180,83,9,0.16),0 1px 2px rgba(180,83,9,0.08)",
            },
        };

        const setBottom = (px) => {
            if (!removing) root.style.bottom = `${px}px`;
        };

        const setMode = (nextMode, label) => {
            if (removing) return;
            const key = MODES[nextMode] ? nextMode : "loading";
            const cfg = MODES[key];
            root.setAttribute("aria-label", label || cfg.fallback);
            if (mode === key) return;
            const prevMode = mode;
            mode = key;
            stopList(iconAnims);
            if (key === "loading") startSpinAnims();
            else stopSpin();
            spinGroup.style.opacity = key === "loading" ? "1" : "0";
            doneGroup.style.opacity = key === "done" ? "1" : "0";
            warnGroup.style.opacity = key === "warn" ? "1" : "0";
            if (key !== "loading" && prevMode !== null && !reducedMotion) {
                runAnim(
                    iconAnims,
                    cfg.group,
                    [
                        { opacity: 0, transform: "scale(0.8)" },
                        { opacity: 1, transform: "scale(1)" },
                    ],
                    { duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
                );
            }
            badge.style.backgroundColor = cfg.bg;
            badge.style.borderColor = cfg.border;
            badge.style.boxShadow = cfg.shadow;
        };

        setMode(initialMode, initialLabel);

        const destroyNow = () => {
            removing = true;
            destroyed = true;
            clearTimeout(exitTimer);
            exitTimer = null;
            stopSpin();
            stopList(iconAnims);
            stopList(rootAnims);
            root.remove();
        };

        const remove = (onDone) => {
            if (removing) return;
            removing = true;
            root.removeAttribute("id");
            let cleaned = false;
            const finish = () => {
                if (cleaned) return;
                cleaned = true;
                destroyNow();
                onDone?.();
            };
            if (
                reducedMotion ||
                !root.isConnected ||
                typeof badge.animate !== "function"
            )
                return finish();
            stopList(rootAnims);
            const exitAnim = runAnim(
                rootAnims,
                badge,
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
            exitTimer = setTimeout(finish, 240);
        };

        return { root, setBottom, setMode, remove, destroyNow };
    };

    const createLoaderManager = () => {
        const tasks = new Map();
        let nextToken = 1;
        let ui = null;
        let exitingUi = null;
        let dismissTimer = null;
        let terminalOwner = null;

        const computeBottom = () => {
            let bottom = 20;
            const vh =
                window.innerHeight || document.documentElement.clientHeight || 0;
            if (!vh) return bottom;
            for (const sel of ["#qm-panel", "#gpt-aw-container"]) {
                const node = $(sel);
                if (!node || !node.isConnected) continue;
                const r = node.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0 || r.top < 80) continue;
                if (r.left < 100 && r.bottom > vh - 120) {
                    bottom = Math.max(bottom, Math.round(vh - r.top + 10));
                }
            }
            return Math.min(bottom, Math.max(20, vh - 56));
        };

        const getActiveEntry = () => {
            let latest = null;
            for (const entry of tasks.values()) {
                if (entry.active) latest = entry;
            }
            return latest;
        };

        const clearDismiss = () => {
            clearTimeout(dismissTimer);
            dismissTimer = null;
            terminalOwner = null;
        };

        const hideUI = () => {
            clearDismiss();
            if (!ui) return;
            const prev = ui;
            ui = null;
            exitingUi?.destroyNow();
            exitingUi = prev;
            prev.remove(() => {
                if (exitingUi === prev) exitingUi = null;
            });
        };

        const ensureUI = (label, mode = "loading") => {
            clearDismiss();
            exitingUi?.destroyNow();
            exitingUi = null;
            const bottom = computeBottom();
            if (!ui || !ui.root.isConnected) {
                ui?.destroyNow();
                ui = createLoaderUI(label, bottom, mode);
            } else {
                ui.setBottom(bottom);
                ui.setMode(mode, label);
            }
        };

        const syncActive = () => {
            const active = getActiveEntry();
            if (active) ensureUI(active.label, "loading");
            else hideUI();
        };

        const showTerminal = (
            kind,
            label,
            delay,
            ownerToken = null,
            onDismiss = null,
        ) => {
            if (getActiveEntry()) {
                syncActive();
                if (onDismiss) setTimeout(onDismiss, delay);
                return;
            }
            ensureUI(label, kind);
            terminalOwner = ownerToken;
            dismissTimer = setTimeout(() => {
                dismissTimer = null;
                terminalOwner = null;
                hideUI();
                onDismiss?.();
            }, delay);
        };

        const dropTask = (token) => {
            const entry = tasks.get(token);
            if (!entry) return null;
            clearTimeout(entry.timeoutId);
            entry.timeoutId = null;
            tasks.delete(token);
            return entry;
        };

        const start = (label = "Loading", opts = {}) => {
            const token = nextToken++;
            const entry = {
                label: label || "Loading",
                active: true,
                timeoutId: null,
            };

            if (opts.timeout > 0) {
                entry.timeoutId = setTimeout(() => {
                    if (!tasks.has(token)) return;
                    dropTask(token);
                    opts.onTimeout?.();
                    showTerminal(
                        "warn",
                        opts.timeoutLabel || `${entry.label} timed out`,
                        opts.timeoutDelay ?? 2500,
                        token,
                        opts.onTimeoutEnd,
                    );
                }, opts.timeout);
            }

            tasks.set(token, entry);
            syncActive();

            return {
                update(nextLabel) {
                    const cur = tasks.get(token);
                    if (!cur) return;
                    if (nextLabel !== undefined) cur.label = nextLabel;
                    if (cur.active) syncActive();
                },
                pause() {
                    const cur = tasks.get(token);
                    if (!cur || !cur.active) return;
                    cur.active = false;
                    syncActive();
                },
                resume(nextLabel) {
                    const cur = tasks.get(token);
                    if (!cur) return;
                    if (nextLabel !== undefined) cur.label = nextLabel;
                    cur.active = true;
                    syncActive();
                },
                reposition() {
                    if (ui?.root?.isConnected) ui.setBottom(computeBottom());
                },
                done(msg, delay = 850) {
                    if (!dropTask(token)) return;
                    showTerminal("done", msg || entry.label, delay, token);
                },
                warn(msg, delay = 2500) {
                    if (!dropTask(token)) return;
                    showTerminal("warn", msg || entry.label, delay, token);
                },
                stop() {
                    if (dropTask(token)) {
                        syncActive();
                        return;
                    }
                    if (terminalOwner === token) hideUI();
                },
            };
        };

        const warn = (label = "Warning", delay = 2500) =>
            showTerminal("warn", label, delay);
        const clear = () => {
            for (const entry of tasks.values()) clearTimeout(entry.timeoutId);
            tasks.clear();
            clearDismiss();
            exitingUi?.destroyNow();
            exitingUi = null;
            ui?.destroyNow();
            ui = null;
        };

        return { start, warn, clear };
    };

    const loader = (G.loader = createLoaderManager());

    /* ============================================================
     * MODULE 1: DASH (LM / BAU team status panel)
     * ============================================================ */
    const STATUS = {
        active: {
            prio: 1,
            max: 3600,
            color: "#34C759",
            track: "rgba(52, 199, 89, 0.15)",
            overAlert: false,
        },
        video: {
            prio: 2,
            max: 2700,
            color: "#AF52DE",
            track: "rgba(175, 82, 222, 0.15)",
            ico: "9571/9571236",
            anim: "breathe",
            overAlert: true,
        },
        phone: {
            prio: 2.5,
            max: 2700,
            color: "#FF3B30",
            track: "rgba(255, 59, 48, 0.15)",
            ico: "13332/13332839",
            anim: "ring",
            overAlert: true,
        },
        "lunch-break": {
            prio: 3,
            max: 3600,
            color: "#FFCC00",
            track: "rgba(255, 204, 0, 0.15)",
            ico: "1182/1182132",
            anim: "bounce-y",
            overAlert: true,
        },
        email: {
            prio: 4,
            max: 900,
            color: "#0071E3",
            track: "rgba(0, 113, 227, 0.15)",
            ico: "7487/7487055",
            anim: "fly",
            overAlert: true,
        },
        "coffee-break": {
            prio: 5,
            max: 900,
            color: "#FF9500",
            track: "rgba(255, 149, 0, 0.15)",
            ico: "16108/16108931",
            anim: "rock",
            overAlert: true,
        },
        break: {
            prio: 6,
            max: 900,
            color: "#8E8E93",
            track: "rgba(142, 142, 147, 0.15)",
            ico: "5140/5140652",
            anim: "fade-pulse",
            overAlert: true,
        },
        default: {
            prio: 99,
            max: 2700,
            color: "#8E8E93",
            track: "rgba(142, 142, 147, 0.15)",
            overAlert: false,
        },
    };

    const CDN = "https://cdn-icons-png.flaticon.com/512/";
    const fmtTime = (s) =>
        String(s || "")
            .replace(/(\d+)\s*([hms])/gi, "$1 $2")
            .replace(/\s+/g, " ")
            .trim();
    const parseSecs = (s) =>
        [...String(s || "").matchAll(/(\d+)\s*([hms])/gi)].reduce(
            (a, m) =>
                a +
                parseInt(m[1], 10) *
                    ({ h: 3600, m: 60, s: 1 }[m[2].toLowerCase()] || 0),
            0,
        );
    const stateOf = (cell) =>
        (cell?.textContent?.match(/[a-zA-Z\s]+/)?.[0] || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, "-");
    const txt = (cell) => cell?.textContent?.trim() || "";

    const cardHtml = (key, title, extra = "") => {
        const pill = (cls, id, tip, lbl) =>
            `<span class="cm-pill ${cls}" id="cnt-${id}-${key}" title="${tip}">${lbl}: 0</span>`;
        return `<div class="cm-card" id="cm-card-${key}"><div class="cm-head"><div class="cm-head-top"><h3><span>${title}</span><span class="cm-warn-txt" id="cm-health-warn-${key}" style="display:none;">⚠️ Low Availability</span></h3>${extra}</div><div class="cm-stats">${pill("badge-act", "act", "Active", "Actv")} + ${pill("badge-phn", "phn", "On Phone", "Phn")} + ${pill("badge-brk", "brk", "On Break", "Brk")} = ${pill("badge-tot", "tot", "Total", "Tot")}</div></div><div class="cm-list" id="cm-list-${key}"></div></div>`;
    };

    const DASH_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&display=swap');
#cm-root, #cm-root * { box-sizing: border-box; font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
#cm-root { position: fixed; height: 100%; width: 100%; top: 0; right: 0; background-color: rgba(0, 0, 0, 0.45); z-index: 9999; display: flex; justify-content: flex-end; align-items: center; padding: 20px; pointer-events: none; font-weight: 700; }
#cm-root button:focus-visible { outline: 2px solid #0071E3; outline-offset: 2px; }
#cm-root .cm-wrap { position: relative; pointer-events: auto; width: 100%; max-width: 344px; height: auto; max-height: 95vh; background: rgba(255, 255, 255, 0.88); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border-radius: 20px; box-shadow: 0 16px 40px rgba(0,0,0,0.08), 0 1px 3px rgba(0,0,0,0.02); padding: 16px; border: 1px solid rgba(255, 255, 255, 0.8); color: #1D1D1F; transition: max-width 0.25s cubic-bezier(0.16, 1, 0.3, 1); display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
#cm-root .cm-wrap.cm-full { max-width: 400px; }
#cm-root .cm-close { position: absolute; top: 10px; right: 10px; padding: 0; background: rgba(255, 255, 255, 0.9); backdrop-filter: blur(10px); border: 1px solid rgba(0,0,0,0.06); cursor: pointer; z-index: 20; border-radius: 50%; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,0.08); transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
#cm-root .cm-close:hover { background: #FFFFFF; transform: scale(1.08); }
#cm-root .cm-close img { width: 11px; height: 11px; opacity: 0.6; }
#cm-root .cm-card { display: flex; flex-direction: column; width: 100%; background: rgba(255, 255, 255, 0.5); border-radius: 14px; padding: 10px; border: 1px solid rgba(0,0,0,0.05); min-height: 0; height: auto; flex: 0 1 auto; }
#cm-root #cm-card-bau { max-height: 100%; }
#cm-root #cm-card-lm { max-height: 70%; }
#cm-root .cm-head { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; width: 100%; flex-shrink: 0; }
#cm-root .cm-head-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding-right: 24px; }
#cm-root .cm-head h3 { margin: 0; font-size: 11px; font-weight: 700; color: #86868B; text-transform: uppercase; letter-spacing: 0.8px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
#cm-root .cm-toggle { display: inline-flex; align-items: center; min-height: 24px; padding: 3px 9px; font-size: 10px; font-weight: 700; cursor: pointer; border: 1px solid rgba(0,0,0,0.1); border-radius: 9999px; background: rgba(255, 255, 255, 0.85); color: #1D1D1F; transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: 0 1px 3px rgba(0,0,0,0.04); white-space: nowrap; }
#cm-root .cm-toggle:hover { background: #FFFFFF; transform: translateY(-1px); box-shadow: 0 2px 6px rgba(0,0,0,0.08); }
#cm-root .cm-toggle:active { transform: scale(0.96); }
#cm-root .cm-stats { display: flex; flex-wrap: wrap; gap: 5px; justify-content: flex-start; align-items: center; width: 100%; }
#cm-root .cm-pill { font-size: 9.5px; font-weight: 700; font-variant-numeric: tabular-nums; padding: 2px 7px; border-radius: 9999px; white-space: nowrap; }
#cm-root .badge-act { background: rgba(52, 199, 89, 0.12); color: #248A3D; border: 1px solid rgba(52, 199, 89, 0.2); }
#cm-root .badge-phn { background: rgba(255, 59, 48, 0.12); color: #D70015; border: 1px solid rgba(255, 59, 48, 0.2); }
#cm-root .badge-brk { background: rgba(255, 149, 0, 0.12); color: #C77000; border: 1px solid rgba(255, 149, 0, 0.2); }
#cm-root .badge-tot { background: rgba(142, 142, 147, 0.12); color: #636366; border: 1px solid rgba(142, 142, 147, 0.2); }
#cm-root .cm-card.cm-warn { animation: pulseHealth 2.5s infinite; border-color: rgba(255, 59, 48, 0.6); box-shadow: 0 0 20px rgba(255, 59, 48, 0.2); }
@keyframes pulseHealth { 0%, 100% { border-color: rgba(0, 0, 0, 0.05); } 50% { border-color: rgba(255, 59, 48, 0.6); } }
#cm-root .cm-warn-txt { font-size: 9.5px; font-weight: 700; color: #FF3B30; text-transform: uppercase; letter-spacing: 0.5px; }
#cm-root .cm-cols { display: flex; width: 100%; gap: 8px; align-items: center; padding: 0 2px 4px 2px; box-sizing: border-box; flex-shrink: 0; }
#cm-root .col-spacer { width: 54px; min-width: 54px; flex-shrink: 0; }
#cm-root .col-grid { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(56px, auto) minmax(56px, auto) minmax(20px, auto); gap: 6px; padding: 0 10px; font-size: 8.5px; font-weight: 700; color: #86868B; text-transform: uppercase; letter-spacing: 0.4px; }
#cm-root .col-grid span { text-align: center; display: flex; align-items: center; justify-content: center; }
#cm-root .cm-list { flex-grow: 1; overflow-y: auto; overflow-x: hidden; padding: 2px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid rgba(0,0,0,0.05); padding-top: 10px; width: 100%; min-height: 0; }
#cm-root .cm-group { display: flex; width: 100%; gap: 8px; align-items: flex-start; }
#cm-root .grp-lbl { flex-shrink: 0; width: 54px; text-align: left; font-size: 11px; font-weight: 600; line-height: 1.2; color: #86868B; letter-spacing: 0.2px; padding: 5px 2px; border-left: 2px solid rgba(0,0,0,0.1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; text-transform: none; }
#cm-root .grp-stack { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
#cm-root .cm-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 12px; transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: 0 2px 6px rgba(0,0,0,0.02); position: relative; background-clip: padding-box; border: 1px solid rgba(255, 255, 255, 0.6); z-index: 1; width: 100%; min-width: 0; }
#cm-root .cm-row.is-full { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(56px, auto) minmax(56px, auto) minmax(20px, auto); gap: 6px; padding: 6px 10px; }
#cm-root .cm-row:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(0,0,0,0.05); }
#cm-root .cm-row.is-me { box-shadow: 0 0 0 1.5px rgba(0, 113, 227, 0.48), 0 2px 8px rgba(0, 113, 227, 0.14); }
#cm-root .cm-row.is-me:hover { box-shadow: 0 0 0 1.5px rgba(0, 113, 227, 0.65), 0 4px 12px rgba(0, 113, 227, 0.2); }
#cm-root .cm-row::before { content: ''; position: absolute; inset: 0; border-radius: 12px; padding: 1.5px; margin: -1.5px; background: conic-gradient(var(--st-color) var(--progress), var(--st-track) var(--progress)); -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor; mask-composite: exclude; pointer-events: none; z-index: -1; }
@keyframes pulseWarning { 0%, 100% { filter: drop-shadow(0 0 2px var(--st-color)); } 50% { filter: drop-shadow(0 0 8px var(--st-color)); } }
#cm-root .cm-row.is-over::before { animation: pulseWarning 1.5s infinite ease-in-out; }
#cm-root .row-left { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; min-width: 0; flex-shrink: 1; }
#cm-root .row-left span { font-size: 11.5px; letter-spacing: 0.2px; color: #1D1D1F; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#cm-root .row-left .row-name { font-size: 12px; font-weight: 700; }
#cm-root .cm-row.is-me .row-name { color: #0058B0; }
#cm-root .row-info { display: flex; flex-direction: column; min-width: 0; overflow: hidden; justify-content: center; }
#cm-root .row-avatar { width: 24px; height: 24px; min-width: 24px; border-radius: 7px; object-fit: cover; border: 1px solid rgba(0,0,0,0.05); flex-shrink: 0; }
#cm-root .row-right { position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; text-align: right; flex-shrink: 0; }
#cm-root .row-meta { display: flex; flex-direction: column; text-align: right; }
#cm-root .row-col { position: relative; z-index: 1; display: flex; flex-direction: column; justify-content: center; text-align: center; min-width: 0; }
#cm-root .row-time, #cm-root .row-subtime { font-size: 11.5px; font-weight: 600; color: #1D1D1F; opacity: 0.95; font-variant-numeric: tabular-nums; letter-spacing: -0.2px; line-height: 1.2; white-space: nowrap; }
#cm-root .row-subtime { display: block; font-size: 9.5px; opacity: 0.72; }
#cm-root .row-status, #cm-root .row-info .row-status { font-size: 9.5px; font-weight: 600; letter-spacing: 0.25px; display: inline-block; margin-top: 1px; line-height: 1.2; }
#cm-root .row-info .row-status { font-size: 9px; margin-top: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#cm-root .row-right img, #cm-root .row-ico img { width: 16px; height: 16px; min-width: 16px; max-width: 16px; max-height: 16px; object-fit: contain; opacity: 0.85; display: block; flex-shrink: 0; }
#cm-root .row-ico { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 20px; flex-shrink: 0; }
#cm-root .st-active { background: rgba(230, 248, 236, 0.7); } #cm-root .st-active .row-status { color: #248A3D; }
#cm-root .st-phone { background: rgba(254, 238, 238, 0.7); } #cm-root .st-phone .row-status { color: #D70015; }
#cm-root .st-video { background: rgba(245, 235, 255, 0.7); } #cm-root .st-video .row-status { color: #8944AB; }
#cm-root .st-email { background: rgba(230, 242, 255, 0.7); } #cm-root .st-email .row-status { color: #0071E3; }
#cm-root .st-coffee-break { background: rgba(255, 244, 230, 0.7); } #cm-root .st-coffee-break .row-status { color: #C77000; }
#cm-root .st-lunch-break { background: rgba(255, 250, 230, 0.7); } #cm-root .st-lunch-break .row-status { color: #A16207; }
#cm-root .st-break { background: rgba(242, 242, 247, 0.7); } #cm-root .st-break .row-status { color: #636366; }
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
@media (prefers-reduced-motion: reduce) { #cm-root [animation], #cm-root .cm-row.is-over::before, #cm-root .cm-card.cm-warn { animation: none !important; } }
@media (pointer: coarse) { #cm-root .cm-close { width: 44px; height: 44px; top: 4px; right: 4px; } #cm-root .cm-head-top { padding-right: 34px; } #cm-root .cm-toggle { min-height: 44px; padding: 0 12px; } }
@media screen and (max-width: 480px) { #cm-root { align-items: flex-start; padding: 12px 10px 64px 10px; } #cm-root .cm-wrap { max-height: calc(100vh - 76px); } }
@media screen and (max-width: 440px) { #cm-root .cm-wrap { padding: 12px; } #cm-root .grp-lbl, #cm-root .col-spacer { display: none !important; } }
@media screen and (max-width: 320px) { #cm-root .cm-stats { display: none !important; } #cm-root .cm-head h3 { margin-bottom: 0; } }
@media screen and (max-width: 280px) { #cm-root .row-info { display: none !important; } }
@media screen and (max-width: 240px) { #cm-root .row-right img, #cm-root .row-ico img { display: none !important; } }
@media screen and (max-width: 220px) { #cm-root .row-subtime { display: none !important; } }
`;

    const initDash = async () => {
        const loadTask = loader.start("Loading Dash");
        let cancelled = false;
        const { wait, cancel: cancelWait } = makeWait();
        const cancelInit = () => {
            cancelled = true;
            cancelWait();
            loadTask.stop();
        };
        cleanups.push(cancelInit);

        let videoToggleClicked = false;
        const clickVideoToggle = () => {
            if (videoToggleClicked) return true;
            const btn = $('[aria-selected="false"]');
            if (!btn) return false;
            btn.click();
            videoToggleClicked = true;
            return true;
        };

        clickVideoToggle();
        let target = $(".agent-table-container");
        for (let i = 0; i < 34 && !target; i++) {
            await wait(150);
            if (cancelled) return;
            clickVideoToggle();
            target = $(".agent-table-container");
        }
        if (!target) {
            console.warn(
                "Dash: .agent-table-container not found on this page.",
            );
            loadTask.warn("Agent table not found", 2500);
            return;
        }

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
            `<div class="cm-wrap ${full ? "cm-full" : ""}"><button class="cm-close" title="Close"><img src="${CDN}9403/9403346.png" alt="Close"/></button>${cardHtml("lm", "LM Team Status", toggleBtn)}${cardHtml("bau", "BAU Team Status")}</div>`,
        );
        document.body.appendChild(root);

        const q = (s) => $(s, root);
        const img = (id, alt, extra = "") =>
            `<img src="${CDN}${id}.png" alt="${esc(alt)}" loading="lazy"${extra} />`;
        const isOnCall = (k) => k === "phone" || k === "video";
        const groupLabelOf = (a) =>
            isOnCall(a.statusKey)
                ? "On Call"
                : a.statusKey.includes("break")
                  ? a.statusKey.split("-")[0]
                  : a.displayStatus;
        const prio = (a) => (STATUS[a.statusKey] || STATUS.default).prio;
        // Share priority 2 across video/phone so me sorts first inside "On Call".
        const groupPrio = (a) => (isOnCall(a.statusKey) ? 2 : prio(a));

        const renderSection = (agents, suffix) => {
            let act = 0;
            let phn = 0;
            const groups = [];
            for (const a of agents) {
                if (a.statusKey === "active") act++;
                else if (isOnCall(a.statusKey)) phn++;
                const label = groupLabelOf(a);
                if (groups.at(-1)?.label !== label)
                    groups.push({ label, rows: [] });
                groups.at(-1).rows.push(a);
            }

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

            // Patch timers and progress in place so CSS animations and avatars stay smooth.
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
                        rowEl.classList.toggle(
                            "is-over",
                            Boolean(st.overAlert && a.secs >= st.max),
                        );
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
                        const isOver = Boolean(
                            st.overAlert && a.secs >= st.max,
                        );
                        const isMe = a.ldap === me;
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
                        return `<div class="cm-row st-${a.statusKey}${isOver ? " is-over" : ""}${isMe ? " is-me" : ""}${full ? " is-full" : ""}" style="--progress: ${pct}%; --st-color: ${st.color}; --st-track: ${st.track};" data-ldap="${esc(a.ldap)}">${inner}</div>`;
                    })
                    .join("");
                html += `<div class="cm-group"><div class="grp-lbl">${esc(g.label)}</div><div class="grp-stack">${rowsHtml}</div></div>`;
            }

            listEl.innerHTML = toSafeHTML(html);
            listEl.dataset.structKey = structKey;
        };

        let timer = null;
        let observer = null;
        let heartbeat = null;
        const attachObserver = (node) => {
            observer?.disconnect();
            observer = new MutationObserver(() => {
                clearTimeout(timer);
                timer = setTimeout(update, 150);
            });
            observer.observe(node, {
                childList: true,
                subtree: true,
                characterData: true,
            });
        };
        const syncTarget = () => {
            if (target?.isConnected) return true;
            const next = $(".agent-table-container");
            if (!next) return false;
            target = next;
            attachObserver(target);
            return true;
        };

        const update = () => {
            if (!root.isConnected || !syncTarget()) return;
            try {
                const agents = $$("tbody tr", target)
                    .map((row) => {
                        const c = row.querySelectorAll("td");
                        if (c.length < 11) return null;
                        const p = `${txt(c[10])},${txt(c[13])}`;
                        const pool =
                            p.includes("3028872") || p.includes("3014937")
                                ? "LM"
                                : p.includes("3004773")
                                  ? "BAU"
                                  : "";
                        if (!pool) return null;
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
                        const rawLast = txt(c[9]);
                        return {
                            img: $("img", row)?.src || "",
                            ldap: txt(c[1]),
                            inState: fmtTime(txt(c[4])),
                            lastChange: fmtTime(rawLast),
                            displayStatus,
                            statusKey,
                            secs: parseSecs(rawLast),
                            pool,
                            s1,
                            s2,
                        };
                    })
                    .filter(Boolean)
                    .sort(
                        (a, b) =>
                            groupPrio(a) - groupPrio(b) ||
                            groupLabelOf(a).localeCompare(groupLabelOf(b)) ||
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

        const stopDash = () => {
            cancelInit();
            clearInterval(heartbeat);
            heartbeat = null;
            observer?.disconnect();
            observer = null;
            clearTimeout(timer);
            timer = null;
            root.remove();
            styleEl.remove();
        };
        cleanups.push(stopDash);

        attachObserver(target);
        heartbeat = setInterval(() => {
            if (cancelled) return;
            if (!root.isConnected) {
                stopDash();
                return;
            }
            if (!target?.isConnected && syncTarget()) update();
        }, 5000);

        root.addEventListener("click", (e) => {
            if (e.target.closest(".cm-close")) return G.teardown();
            if (isAdmin && e.target.closest("#cm-layout-toggle")) {
                full = !full;
                q(".cm-wrap").classList.toggle("cm-full", full);
                q("#cm-layout-toggle").textContent = layoutLabel();
                update();
            }
        });

        const hasReadyRows = () =>
            syncTarget() &&
            $$("tbody tr", target).some(
                (r) => r.querySelectorAll("td").length >= 11,
            );
        window.__TDCX_FEATURE__ = "Dash";
        update();
        if (!hasReadyRows()) {
            loadTask.update("Waiting for agent data");
            for (let i = 0; i < 20 && !hasReadyRows(); i++) {
                await wait(150);
                if (cancelled) return;
                clickVideoToggle();
            }
            if (!cancelled) update();
        }
        loadTask.stop();
    };

    /* ============================================================
     * MODULE 2: TDCX LOADER (GitHub jsDelivr + Apps Script fallback)
     * ============================================================ */
    const initLoader = () => {
        const GH_UNIT_BASE =
            "https://cdn.jsdelivr.net/gh/MeinHserhT/tdcx@main/all/work/unit/";
        const APP_ID =
            "AKfycbxrNdEKHtfIT6JvM7rFj6RcrEaP-6XRF7IiY1Frx4YUIjSe3j_Q9ZZLVBbkVEL4r5_d1g";
        const APPS_SCRIPT_URL =
            `https://script.google.com/a/macros/google.com/s/${APP_ID}/exec`;
        const hostQ = `host=${encodeURIComponent(location.host)}`;
        const targetUnit =
            location.protocol === "chrome-extension:"
                ? { name: "QPlusAutomator", file: "QPlusAutomator.js" }
                : host.includes("cases.connect")
                  ? { name: "CaseConnect", file: "CaseConnect.js" }
                  : isAdwordsHost
                    ? { name: "AdWords", file: "Adwords.js", noPopup: true }
                    : { name: "TagInspector", file: "TagInspector.js" };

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

        let settled = false;
        let loaderScript = null;
        let attemptTimer = null;
        const loadTask = loader.start(`Loading ${targetUnit.name}`);

        const detachAttempt = () => {
            clearTimeout(attemptTimer);
            attemptTimer = null;
            if (loaderScript) {
                loaderScript.onload = loaderScript.onerror = null;
                loaderScript.remove();
                loaderScript = null;
            }
        };

        const finishAttempt = () => {
            settled = true;
            G.loadingAt = 0;
            detachAttempt();
        };

        // Unit IIFEs invoke G.teardown() synchronously before <script>.onload, so settling here keeps late onload a no-op.
        const clearLoader = () => {
            if (!settled) finishAttempt();
            loadTask.stop();
        };

        const launchFallback = () => {
            if (settled) return;
            finishAttempt();
            if (targetUnit.noPopup) {
                console.warn(
                    `TDCX: ${targetUnit.name} loader failed; standalone popup skipped.`,
                );
                loadTask.warn(`${targetUnit.name} loader failed`);
                return;
            }
            let popup = null;
            try {
                popup = window.open(
                    `${APPS_SCRIPT_URL}?page=standalone&${hostQ}&user=${encodeURIComponent(getLdap())}&from=${encodeURIComponent(location.href)}`,
                    "TDCXHub",
                    "width=450,height=850,scrollbars=yes,resizable=yes",
                );
            } catch {}
            console.warn(
                popup
                    ? "TDCX: loader failed. Opened standalone fallback."
                    : "TDCX: loader failed and fallback popup was blocked.",
            );
            loadTask.warn(popup ? "Fallback opened" : "Loader failed");
        };

        const loadScript = (url, timeoutMs, onFail) => {
            if (settled) return;
            detachAttempt();
            $("#omnitool-tdcx-loader")?.remove();
            G.loadingAt = Date.now();
            const s = document.createElement("script");
            loaderScript = s;
            s.id = "omnitool-tdcx-loader";
            const fail = () => {
                if (settled || loaderScript !== s) return;
                detachAttempt();
                onFail();
            };
            s.onerror = fail;
            s.onload = () => {
                if (settled || loaderScript !== s) return;
                clearLoader();
                console.log(
                    `TDCX: loaded ${window.__TDCX_FEATURE__ || targetUnit.name}`,
                );
            };
            try {
                s.src = toSafeURL(url);
                attemptTimer = setTimeout(fail, timeoutMs);
                mountPoint().appendChild(s);
            } catch {
                fail();
            }
        };

        cleanups.push(clearLoader);
        loadScript(`${GH_UNIT_BASE}${targetUnit.file}`, 8000, () => {
            console.warn(
                `TDCX: ${targetUnit.name} jsDelivr failed, retrying via Apps Script.`,
            );
            loadTask.update("Retrying via Apps Script");
            loadScript(
                `${APPS_SCRIPT_URL}?page=loader&${hostQ}&t=${Date.now()}`,
                10000,
                launchFallback,
            );
        });
    };

    /* ============================================================
     * MODULE 3: SCREENSHOT DOWNLOADER (original bytes redirect)
     * ============================================================ */
    const initScreenshotDownload = () => {
        const id = location.pathname.split("/").filter(Boolean)[0];
        if (!id) {
            console.warn(
                "Screenshot: no image ID found in URL pathname.",
            );
            loader.warn("No screenshot image ID found", 2500);
            return;
        }

        window.__TDCX_FEATURE__ = "Screenshot";
        const loadTask = loader.start("Downloading original screenshot");
        let doneTimer = null;
        const cleanup = () => {
            clearTimeout(doneTimer);
            doneTimer = null;
            window.removeEventListener("pagehide", cleanup);
            loadTask.stop();
        };
        window.addEventListener("pagehide", cleanup, { once: true });
        cleanups.push(cleanup);

        location.href = `https://screenshot.usercontent.corp.google.com/download/v1/images/${encodeURIComponent(id)}:download?alt=media&contentDispositionAttachment=true&originalBytes=true`;
        doneTimer = setTimeout(() => {
            doneTimer = null;
            window.removeEventListener("pagehide", cleanup);
            loadTask.done("Download started", 900);
        }, 1200);
    };

    /* ============================================================
     * BOOT: route by hostname
     * ============================================================ */
    const safeRun = (name, fn) => {
        try {
            Promise.resolve(fn()).catch((e) => {
                console.error(`Omnitool: ${name} failed`, e);
                loader.warn(`${name} failed`, 2500);
            });
        } catch (e) {
            console.error(`Omnitool: ${name} failed`, e);
            loader.warn(`${name} failed`, 2500);
        }
    };

    const runOnReady = (name, fn) => {
        if (document.readyState !== "loading") return safeRun(name, fn);
        const readyTask = loader.start(`Waiting for page (${name})`);
        const onReady = () => {
            try {
                safeRun(name, fn);
            } finally {
                readyTask.stop();
            }
        };
        document.addEventListener("DOMContentLoaded", onReady, { once: true });
        cleanups.push(() => {
            readyTask.stop();
            document.removeEventListener("DOMContentLoaded", onReady);
        });
    };

    if (isDashHost) {
        runOnReady("dash", initDash);
    } else if (isScreenshotHost) {
        safeRun("screenshot", initScreenshotDownload);
    } else {
        safeRun("loader", initLoader);
    }
})();
