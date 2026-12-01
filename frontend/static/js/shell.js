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
    function themeMenu(anchor) {
        const T = global.AltarunTheme;
        const cur = T.current();
        popover(anchor, [
            h("div", { class: "popover-title" }, "Ambiance"),
            ...Object.entries(T.THEMES).map(([k, t]) => h("button", {
                type: "button", class: "menu-item theme-item", "aria-pressed": String(k === cur),
                onclick: () => { T.set(k); closePopover(); anchor.focus(); },
            },
            h("span", { class: "theme-swatch", style: `--a:${t.accent};--b:rgb(${t.terrain.crown2.join(",")});--c:rgb(${t.terrain.high.join(",")})` }),
            h("span", { class: "menu-text" }, h("b", {}, t.label), h("small", {}, t.hint)),
            k === cur ? h("span", { class: "menu-check", "aria-hidden": "true" }, "✓") : null)),
        ], { cls: "menu", role: "menu" });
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
