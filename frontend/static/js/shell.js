/* ==========================================================================
   Altarun : coque de l'application (format tablette)
   --------------------------------------------------------------------------
   Barre du haut (recherche, thème, notifications, profil), popovers,
   et « mode présentation » : l'app affichée dans un cadre iPad, façon
   maquette, pour les démos. Indépendant du contenu de la page : la page
   branche sa recherche avec AltarunShell.setSearchProvider().
   ========================================================================== */
(function (global) {
    "use strict";

    const FRAME_W = 1366, FRAME_H = 1024; // iPad Pro 12,9" en paysage (points)
    let app, popHost, openPop = null, searchProvider = null;
    const frameListeners = [];

    function h(tag, attrs, ...children) {
        const n = document.createElement(tag);
        for (const k in attrs || {}) {
            if (k === "class") n.className = attrs[k];
            else if (k.startsWith("on")) n.addEventListener(k.slice(2), attrs[k]);
            else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k]);
        }
        children.flat().forEach((c) => c != null && n.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c));
        return n;
    }

    /** Rectangle d'un élément dans le repère de #app (corrige l'échelle du mode cadre). */
    function appRect(node) {
        const a = app.getBoundingClientRect(), r = node.getBoundingClientRect();
        const k = a.width / app.offsetWidth || 1;
        return { x: (r.left - a.left) / k, y: (r.top - a.top) / k, w: r.width / k, h: r.height / k };
    }

    // ---------------------------------------------------------------- popovers
    function closePopover() {
        if (!openPop) return;
        openPop.node.remove();
        if (openPop.anchor) openPop.anchor.setAttribute("aria-expanded", "false");
        const back = openPop.anchor;
        openPop = null;
        return back;
    }
    /** Ouvre `content` sous `anchor` (aligné à droite par défaut). */
    function popover(anchor, content, opts = {}) {
        const wasSame = openPop && openPop.anchor === anchor;
        closePopover();
        if (wasSame && !opts.keep) return null;
        const node = h("div", { class: `popover ${opts.cls || ""}`, role: opts.role || "dialog" }, content);
        popHost.appendChild(node);
        const r = appRect(anchor);
        const w = node.offsetWidth;
        const left = opts.align === "left" ? r.x : r.x + r.w - w;
        node.style.left = Math.max(12, Math.min(app.offsetWidth - w - 12, left)) + "px";
        node.style.top = r.y + r.h + 10 + "px";
        anchor.setAttribute("aria-expanded", "true");
        openPop = { node, anchor };
        const first = node.querySelector("button, a, input");
        if (first && !opts.noFocus) first.focus({ preventScroll: true });
        return node;
    }

    // ---------------------------------------------------------------- thème
    const THEME_ORDER = ["glacier", "automne", "pluie", "foret", "sable", "graphite"];
    function swatch(t) {
        const crown = t.terrain.crowns ? t.terrain.crowns[1] : (t.terrain.crown2 || t.terrain.crown);
        return h("span", { class: "theme-swatch", style: `--a:${t.accent};--b:rgb(${crown.join(",")});--c:rgb(${t.terrain.high.join(",")})` });
    }
    function themeMenu(anchor) {
        const T = global.AltarunTheme;
        const mode = T.mode();
        const resolved = T.THEMES[T.resolve()];
        const W = global.AltarunWeather;
        const w = W ? W.current() : null;
        const item = (key, t, label, hint, pressed) => h("button", {
            type: "button", class: "menu-item theme-item", "aria-pressed": String(pressed),
            onclick: () => { T.set(key); closePopover(); anchor.focus(); },
        }, key === "auto" ? h("span", { class: "theme-swatch auto", "aria-hidden": "true" }, weatherIcon(w ? W.describe(w.code, w.isDay).icon : "cloud")) : swatch(t),
        h("span", { class: "menu-text" }, h("b", {}, label), h("small", {}, hint)),
        pressed ? h("span", { class: "menu-check", "aria-hidden": "true" }, "✓") : null);
        popover(anchor, [
            h("div", { class: "popover-title" }, "Ambiance du fond"),
            item("auto", null, "Automatique", `Selon la météo · ${resolved.label.toLowerCase()} en ce moment`, mode === "auto"),
            h("div", { class: "menu-sep" }),
            ...THEME_ORDER.filter((k) => T.THEMES[k]).map((k) => item(k, T.THEMES[k], T.THEMES[k].label, T.THEMES[k].hint, mode === k)),
        ], { cls: "menu", role: "menu" });
    }

    // ---------------------------------------------------------------- météo
    /** Pictos météo pleins, façon pictogrammes système (soleil chaud, nuage blanc, gouttes bleues). */
    const CLOUD = '<path d="M7.2 19h9.9a4.1 4.1 0 0 0 .55-8.16A5.6 5.6 0 0 0 6.9 9.6 4.75 4.75 0 0 0 7.2 19z" fill="#f4f7fb"/>';
    const CLOUD_UP = '<path d="M7.2 15.5h9.9a4.1 4.1 0 0 0 .55-8.16A5.6 5.6 0 0 0 6.9 6.1 4.75 4.75 0 0 0 7.2 15.5z" fill="#f4f7fb"/>';
    const SUN = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffd36b"/>` + Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4, x0 = cx + Math.cos(a) * (r + 1.8), y0 = cy + Math.sin(a) * (r + 1.8), x1 = cx + Math.cos(a) * (r + 3.6), y1 = cy + Math.sin(a) * (r + 3.6);
        return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}" stroke="#ffd36b" stroke-width="1.6" stroke-linecap="round"/>`;
    }).join("");
    const ICONS = {
        sun: SUN(12, 12, 4.4),
        moon: '<path d="M15.5 3.6a8.2 8.2 0 1 0 4.9 13.9A7 7 0 0 1 15.5 3.6z" fill="#e9edf6"/>',
        cloud: CLOUD,
        cloudSun: SUN(8.2, 8.2, 3.2) + `<g transform="translate(2.2 1.6) scale(0.9)">${CLOUD}</g>`,
        cloudMoon: '<path d="M10.5 2.8a5.6 5.6 0 1 0 3.6 9.6 4.9 4.9 0 0 1-3.6-9.6z" fill="#e9edf6"/>' + `<g transform="translate(2.2 1.6) scale(0.9)">${CLOUD}</g>`,
        rain: CLOUD_UP + '<path d="M8.6 18l-1 2.6M12.6 18l-1 2.6M16.6 18l-1 2.6" stroke="#8fd0ff" stroke-width="1.8" stroke-linecap="round"/>',
        drizzle: CLOUD_UP + '<circle cx="8.6" cy="19" r="1" fill="#8fd0ff"/><circle cx="12.6" cy="20" r="1" fill="#8fd0ff"/><circle cx="16.6" cy="19" r="1" fill="#8fd0ff"/>',
        snow: CLOUD_UP + '<g fill="#ffffff"><circle cx="8.6" cy="19.2" r="1.2"/><circle cx="12.6" cy="20.6" r="1.2"/><circle cx="16.6" cy="19.2" r="1.2"/></g>',
        storm: CLOUD_UP + '<path d="M12.8 15.2l-2.6 4h2.2l-1.2 3.6 3.8-5h-2.3l1.4-2.6z" fill="#ffd36b"/>',
        fog: CLOUD_UP + '<path d="M5 18.6h14M7 21h10" stroke="#dfe6ee" stroke-width="1.6" stroke-linecap="round"/>',
    };
    function weatherIcon(name) {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "wx-icon");
        s.innerHTML = ICONS[name] || ICONS.cloud;
        return s;
    }

    function renderWeather() {
        const chip = document.getElementById("weather-chip");
        const W = global.AltarunWeather;
        if (!chip || !W) return;
        const w = W.current(), d = W.describe(w.code, w.isDay);
        chip.replaceChildren(weatherIcon(d.icon), h("span", { class: "wx-temp" }, `${w.temp}°`),
            h("span", { class: "wx-text" }, h("b", {}, w.city), h("small", {}, d.label)));
        chip.setAttribute("aria-label", `Météo à ${w.city} : ${w.temp} degrés, ${d.label.toLowerCase()}`);
        chip.hidden = false;
    }

    function weatherMenu(anchor, refresh) {
        const W = global.AltarunWeather, T = global.AltarunTheme;
        const w = W.current(), d = W.describe(w.code, w.isDay);
        const amb = T.THEMES[T.resolve()];
        const src = w.source === "live" ? "Open-Meteo · à l'instant" : w.source === "preview" ? "Aperçu d'ambiance" : "Estimation de saison";
        const pv = W.previewKey();
        popover(anchor, [
            h("div", { class: "wx-head" },
                h("div", {}, h("div", { class: "wx-city" }, w.city), h("div", { class: "wx-big" }, `${w.temp}°`), h("div", { class: "wx-cond" }, d.label)),
                h("div", { class: "wx-icon-lg" }, weatherIcon(d.icon))),
            h("div", { class: "wx-facts" },
                h("span", {}, "Max ", h("b", {}, `${w.max}°`)), h("span", {}, "Min ", h("b", {}, `${w.min}°`)), h("span", {}, "Vent ", h("b", {}, `${w.wind} km/h`))),
            h("div", { class: "wx-amb" }, `Fond : ${amb.label.toLowerCase()}${T.mode() === "auto" ? ", choisi selon la météo" : ", fixé dans les ambiances"}`),
            h("div", { class: "popover-title" }, "Aperçu des ambiances"),
            h("div", { class: "wx-previews" },
                ...Object.entries(W.PREVIEWS).map(([k, p]) => h("button", {
                    type: "button", class: "wx-prev", "aria-pressed": String(pv === k),
                    onclick: () => { if (T.mode() !== "auto") T.set("auto"); W.setPreview(k); weatherMenu(anchor, true); },
                }, weatherIcon(W.describe(p.w.code, true).icon), p.label)),
                h("button", { type: "button", class: "wx-prev", "aria-pressed": String(!pv), onclick: () => { W.setPreview(null); weatherMenu(anchor, true); } }, weatherIcon(d.icon && !pv ? d.icon : "sun"), "En direct")),
            h("div", { class: "wx-src" }, src),
        ], { cls: "menu wx-pop", keep: !!refresh, noFocus: true });
    }

    // ---------------------------------------------------------------- notifications
    function notifMenu(anchor) {
        const items = (global.AltarunShellData && global.AltarunShellData.notifications) || [];
        anchor.classList.remove("has-dot");
        popover(anchor, [
            h("div", { class: "popover-title" }, "Notifications"),
            ...items.map((n) => h(n.href ? "a" : "div", { class: "notif-item", href: n.href || null },
                h("span", { class: `notif-icon ${n.kind || ""}`, "aria-hidden": "true" }, n.icon || "•"),
                h("span", { class: "menu-text" }, h("b", {}, n.title), h("small", {}, n.text)),
                h("time", {}, n.time || ""))),
        ], { cls: "menu notif", noFocus: true });
    }

    // ---------------------------------------------------------------- profil
    function userMenu(anchor) {
        const d = app.dataset;
        const framed = document.body.classList.contains("framed");
        popover(anchor, [
            h("button", { type: "button", class: "menu-item", onclick: (e) => { closePopover(); global.AltarunProfile && global.AltarunProfile.openEditor({ returnFocus: anchor }); void e; } },
                h("span", { class: "menu-text" }, h("b", {}, "Profil sportif & objectifs"), h("small", {}, "Course cible, volumes visés, FC"))),
            h("a", { class: "menu-item", href: d.settingsUrl }, h("span", { class: "menu-text" }, h("b", {}, "Compte & Strava"), h("small", {}, "Connexion, sécurité, photo"))),
            h("button", { type: "button", class: "menu-item", onclick: () => { closePopover(); setFramed(!framed); } },
                h("span", { class: "menu-text" }, h("b", {}, framed ? "Quitter le mode présentation" : "Mode présentation iPad"), h("small", {}, "Affiche l'app dans un cadre tablette"))),
            h("div", { class: "menu-sep" }),
            h("a", { class: "menu-item danger", href: d.logoutUrl }, h("span", { class: "menu-text" }, h("b", {}, "Déconnexion"))),
        ], { cls: "menu", role: "menu" });
    }

    // ---------------------------------------------------------------- recherche
    function setSearchProvider(fn) { searchProvider = fn; }
    function initSearch() {
        const input = document.getElementById("app-search");
        if (!input) return;
        const box = input.closest(".search");
        // Hors de la barre (pas de flou imbriqué) : posé dans le calque des popovers
        const list = h("div", { class: "popover menu search-results", role: "listbox", id: "search-results", hidden: true });
        popHost.appendChild(list);
        const place = () => { const r = appRect(box); list.style.left = r.x + "px"; list.style.top = r.y + r.h + 8 + "px"; list.style.width = Math.max(r.w, 340) + "px"; };
        let results = [], active = 0;
        const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
        const render = () => {
            const q = norm(input.value.trim());
            results = q && searchProvider ? searchProvider(q, norm).slice(0, 7) : [];
            active = 0;
            list.replaceChildren(...results.map((r, i) => h("button", {
                type: "button", class: "menu-item", role: "option", "aria-selected": String(i === active),
                onmousedown: (e) => { e.preventDefault(); choose(i); },
            }, h("span", { class: "search-kind" }, r.kind), h("span", { class: "menu-text" }, h("b", {}, r.label), r.sub ? h("small", {}, r.sub) : null))));
            if (q && !results.length) list.append(h("div", { class: "menu-empty" }, "Aucun résultat"));
            list.hidden = !q;
            if (q) place();
            input.setAttribute("aria-expanded", String(!list.hidden));
        };
        const choose = (i) => { const r = results[i]; if (!r) return; input.value = ""; list.hidden = true; input.blur(); r.run(); };
        input.setAttribute("aria-controls", "search-results");
        input.addEventListener("input", render);
        input.addEventListener("focus", render);
        input.addEventListener("blur", () => setTimeout(() => (list.hidden = true), 120));
        input.addEventListener("keydown", (e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                active = (active + (e.key === "ArrowDown" ? 1 : results.length - 1)) % (results.length || 1);
                [...list.children].forEach((c, i) => c.setAttribute("aria-selected", String(i === active)));
            } else if (e.key === "Enter") { e.preventDefault(); choose(active); }
            else if (e.key === "Escape") { input.value = ""; render(); input.blur(); }
        });
        document.addEventListener("keydown", (e) => {
            if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName))) {
                e.preventDefault(); input.focus();
            }
        });
    }

    // ---------------------------------------------------------------- mode cadre iPad
    function fitFrame() {
        if (!document.body.classList.contains("framed")) { document.documentElement.style.removeProperty("--frame-scale"); return; }
        const s = Math.min((global.innerWidth * 0.86) / (FRAME_W + 32), (global.innerHeight * 0.76) / (FRAME_H + 32));
        document.documentElement.style.setProperty("--frame-scale", s.toFixed(4));
    }
    function setFramed(on) {
        document.body.classList.toggle("framed", on);
        try { sessionStorage.setItem("altarun-framed", on ? "1" : "0"); } catch (e) { /* ignoré */ }
        fitFrame();
        frameListeners.forEach((fn) => fn(on));
    }

    function init() {
        app = document.getElementById("app");
        if (!app) return;
        popHost = h("div", { class: "popover-host" });
        app.appendChild(popHost);
        let framed = false;
        try { framed = new URLSearchParams(location.search).get("cadre") === "ipad" || sessionStorage.getItem("altarun-framed") === "1"; } catch (e) { /* ignoré */ }
        if (framed) { document.body.classList.add("framed"); fitFrame(); }
        const bind = (id, fn) => { const b = document.getElementById(id); if (b) b.addEventListener("click", () => fn(b)); };
        bind("theme-btn", themeMenu);
        bind("notif-btn", notifMenu);
        bind("user-btn", userMenu);
        bind("weather-chip", weatherMenu);
        if (global.AltarunWeather) { global.AltarunWeather.onChange(renderWeather); renderWeather(); }
        document.addEventListener("pointerdown", (e) => {
            if (openPop && !openPop.node.contains(e.target) && !openPop.anchor.contains(e.target)) closePopover();
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && openPop) { const back = closePopover(); if (back) back.focus(); e.stopPropagation(); }
        }, true);
        global.addEventListener("resize", fitFrame);
        initSearch();
        if (global.AltarunTheme) global.AltarunTheme.onChange(() => closePopover());
    }

    global.AltarunShell = {
        init, h, appRect, popover, closePopover, setSearchProvider, setFramed,
        isOpen: () => !!openPop,
        onFrameChange: (fn) => frameListeners.push(fn),
        app: () => app,
    };
})(window);
