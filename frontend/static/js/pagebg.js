/* ==========================================================================
   Altarun : fonds des pages secondaires
   --------------------------------------------------------------------------
   coach    : aurore (halo animé qui s'intensifie quand le coach écrit)
   clubs    : plan nocturne de Troyes (bouchon de champagne, Seine, clubs)
   settings : verre dépoli uni, dégradé aux couleurs de l'ambiance
   Les couleurs viennent du thème courant (AltarunTheme).
   ========================================================================== */
(function (global) {
    "use strict";

    const TAU = Math.PI * 2;
    let app, cv, ctx, kind, W = 0, H = 0, raf = 0, pinsLayer;

    const theme = () => (global.AltarunTheme ? global.AltarunTheme.get() : null);
    const hex = (h) => { const n = parseInt(h.replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const rgba = (c, a) => `rgba(${c.join(",")},${a})`;
    function rand(s) { s = (Math.abs(Math.floor(s)) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }
    const appRect = (el) => (global.AltarunShell ? global.AltarunShell.appRect(el) : el.getBoundingClientRect());

    function size() {
        W = app.clientWidth; H = app.clientHeight;
        const dpr = Math.min(2, global.devicePixelRatio || 1);
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        cv.style.width = W + "px"; cv.style.height = H + "px";
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function base(g) {
        const t = theme(), bg = hex(t ? t.ui.bg : "#0a1016");
        g.fillStyle = rgba(bg, 1); g.fillRect(0, 0, W, H);
        return { t, bg, acc: hex(t ? t.accent : "#a9d4fb") };
    }
    function grain(g, a) {
        const n = document.createElement("canvas"); n.width = n.height = 128;
        const x = n.getContext("2d"), im = x.createImageData(128, 128), R = rand(7);
        for (let i = 0; i < im.data.length; i += 4) { const v = R() < 0.5 ? 0 : 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = R() * 18; }
        x.putImageData(im, 0, 0);
        g.save(); g.globalAlpha = a; g.fillStyle = g.createPattern(n, "repeat"); g.fillRect(0, 0, W, H); g.restore();
    }

    // ------------------------------------------------------------------ compte : verre dépoli
    function drawSettings() {
        const g = ctx, { bg, acc } = base(g);
        const glow = (x, y, r, c, a) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, rgba(c, a)); rg.addColorStop(1, rgba(c, 0)); g.fillStyle = rg; g.fillRect(0, 0, W, H); };
        glow(W * 0.12, H * 0.05, W * 0.6, acc, 0.16);
        glow(W * 0.95, H * 1.05, W * 0.55, acc.map((v) => v * 0.6), 0.14);
        glow(W * 0.55, H * 0.45, W * 0.5, bg.map((v) => Math.min(255, v * 2.4 + 18)), 0.35);
        grain(g, 0.6);
    }

    // ------------------------------------------------------------------ coach : aurore animée
    let auroraBoost = 0, auroraTarget = 0;
    function drawAurora(t) {
        const g = ctx, { acc } = base(g);
        auroraBoost += (auroraTarget - auroraBoost) * 0.04;
        const k = 1 + auroraBoost * 0.45;
        const comp = [acc[2], acc[0], acc[1]].map((v) => Math.round(v * 0.85));
        const blobs = [
            [0.25 + 0.08 * Math.sin(t * 0.00011), 0.4 + 0.07 * Math.cos(t * 0.00013), 0.5, acc, 0.42],
            [0.78 + 0.06 * Math.cos(t * 0.00009), 0.3 + 0.08 * Math.sin(t * 0.00012), 0.45, comp, 0.32],
            [0.55 + 0.09 * Math.sin(t * 0.00007 + 1), 0.9 + 0.05 * Math.cos(t * 0.0001), 0.55, acc.map((v) => v * 0.75), 0.34],
        ];
        g.globalCompositeOperation = "lighter";
        blobs.forEach(([x, y, r, c, a]) => {
            const rg = g.createRadialGradient(W * x, H * y, 0, W * x, H * y, W * r);
            rg.addColorStop(0, rgba(c.map(Math.round), a * k)); rg.addColorStop(1, rgba(c.map(Math.round), 0));
            g.fillStyle = rg; g.fillRect(0, 0, W, H);
        });
        g.globalCompositeOperation = "source-over";
        grain(g, 0.5);
    }
    function auroraLoop(t) {
        raf = requestAnimationFrame(auroraLoop);
        if (t - (auroraLoop.last || 0) < 50) return; // 20 i/s suffisent pour un fond lent
        auroraLoop.last = t;
        const typing = !!document.querySelector(".coach-typing, .coach-appear");
        auroraTarget = typing ? 1 : 0;
        drawAurora(t);
    }

    // ------------------------------------------------------------------ clubs : plan de Troyes
    function drawCity() {
        const g = ctx, { bg, acc } = base(g);
        const R = rand(31);
        const ink = bg.map((v) => Math.min(255, v * 2.4 + 34));
        // Repère « carte » : 1 unité = 1 m ; origine au centre du bouchon (centre historique)
        const s = Math.min(W * 0.75, H) / 3300;
        const ox = W * 0.42, oy = H * 0.66;
        const P = (x, y) => [ox + x * s, oy + y * s];
        const line = (pts, w, col) => { g.beginPath(); pts.forEach(([x, y], i) => { const [a, b] = P(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
        const smooth = (pts, w, col) => {
            g.beginPath(); const q = pts.map(([x, y]) => P(x, y));
            g.moveTo(q[0][0], q[0][1]);
            for (let i = 1; i < q.length - 1; i++) g.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
            g.lineTo(q[q.length - 1][0], q[q.length - 1][1]); g.strokeStyle = col; g.lineWidth = w; g.stroke();
        };
        const distSeg = (px, py, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
        const near = (pts, x, y, d) => pts.some((p, i) => i && distSeg(x, y, pts[i - 1], p) < d);

        // --- géographie (schématique) : le bouchon, la Seine, le canal, le chemin de fer
        const cork = [];
        for (let i = 0; i <= 120; i++) {
            const t = (i / 120) * TAU, c = Math.cos(t), sn = Math.sin(t);
            // tête ronde à l'est (cité, cathédrale), corps allongé à l'ouest, étranglement au canal
            const x = c > 0 ? 160 + 330 * c : 160 + 820 * c;
            const y = sn * (c > 0 ? 330 : 360 - 60 * Math.max(0, -c - 0.85) * 6);
            cork.push([x, y]);
        }
        const seine = [[2300, -1900], [1700, -1250], [1250, -900], [900, -760], [520, -820], [120, -980], [-420, -1050], [-900, -980], [-1500, -1180], [-2300, -1500]];
        const seine2 = [[2300, 1700], [1600, 1100], [1100, 700], [700, 520], [480, 200], [430, -300], [520, -820]];
        const canal = [[120, 1900], [140, 900], [160, 330], [160, -330], [170, -900], [140, -2000]];
        const rail = [[-2600, -1500], [-1600, -900], [-1050, -260], [-900, 120], [-700, 800], [-200, 1500], [600, 2200]];
        const parks = [[[-1700, 900], 260, 170], [[1250, 1150], 300, 200], [[1500, -380], 200, 150], [[-300, 1250], 180, 120]];

        // --- îlots bâtis : texture fine, sauf sur l'eau, le rail et les parcs
        const step = 70;
        const half = Math.ceil(Math.max(W, H) / s / 2 / step) + 2;
        const inCork = (x, y) => { let inside = false; for (let i = 0, j = cork.length - 1; i < cork.length; j = i++) { const [xi, yi] = cork[i], [xj, yj] = cork[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; } return inside; };
        for (let gx = -half; gx <= half; gx++) for (let gy = -half; gy <= half; gy++) {
            const x = gx * step + (R() - 0.5) * 20, y = gy * step + (R() - 0.5) * 20;
            const [sx, sy] = P(x, y);
            if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 20) continue;
            if (near(seine, x, y, 90) || near(seine2, x, y, 70) || near(canal, x, y, 40) || near(rail, x, y, 45)) continue;
            if (parks.some(([[px, py], rx, ry]) => ((x - px) / rx) ** 2 + ((y - py) / ry) ** 2 < 1)) continue;
            const dense = inCork(x, y);
            const dist = Math.hypot(x - 160, y);
            if (!dense && R() < Math.min(0.75, dist / 3800)) continue; // la ville se desserre vers l'extérieur
            const n = dense ? 4 : 2 + Math.floor(R() * 2);
            for (let k = 0; k < n; k++) {
                const bw = (dense ? 14 + R() * 18 : 12 + R() * 22) * s, bh = (dense ? 12 + R() * 16 : 10 + R() * 16) * s;
                const bx = sx + (R() - 0.5) * step * 0.62 * s, by = sy + (R() - 0.5) * step * 0.62 * s;
                g.fillStyle = rgba(ink, dense ? 0.32 + R() * 0.16 : 0.16 + R() * 0.14);
                g.save(); g.translate(bx, by); g.rotate(dense ? (R() - 0.5) * 1.2 : (R() - 0.5) * 0.3); g.fillRect(-bw / 2, -bh / 2, bw, bh); g.restore();
            }
        }
        // parcs
        parks.forEach(([[px, py], rx, ry]) => { const [a, b] = P(px, py); g.beginPath(); g.ellipse(a, b, rx * s, ry * s, 0.25, 0, TAU); g.fillStyle = "rgba(70,110,78,0.28)"; g.fill(); });

        // --- rues : maillage en dehors du centre, ruelles serrées dedans
        g.lineCap = "round";
        for (let gx = -half; gx <= half; gx += 2) {
            const pts = []; for (let gy = -half; gy <= half; gy++) pts.push([gx * step + Math.sin(gy * 0.7 + gx) * 18, gy * step]);
            line(pts, 1, rgba(ink, 0.22));
        }
        for (let gy = -half; gy <= half; gy += 2) {
            const pts = []; for (let gx = -half; gx <= half; gx++) pts.push([gx * step, gy * step + Math.cos(gx * 0.6 + gy) * 18]);
            line(pts, 1, rgba(ink, 0.22));
        }
        for (let k = 0; k < 120; k++) { // ruelles médiévales du bouchon
            let x = -560 + R() * 1100, y = -300 + R() * 600;
            if (!inCork(x, y)) continue;
            const a = R() * TAU, l = 60 + R() * 160;
            line([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 1, rgba(ink, 0.4));
        }
        // grands axes qui rayonnent depuis les boulevards
        [[-660, 0, -2600, 200], [-500, -330, -1900, -2000], [-300, 340, -1500, 2200], [490, 0, 2600, -200], [400, 230, 2100, 1900], [350, -260, 1600, -2200], [160, 330, 300, 2200], [-200, -350, -500, -2200]]
            .forEach(([a, b, c, d]) => smooth([[a, b], [(a + c) / 2 + 80, (b + d) / 2 - 60], [c, d]], 2.2, rgba(ink, 0.55)));

        // --- eau et voie ferrée
        smooth(seine, 18 * s + 6, "rgba(56,104,150,0.45)"); smooth(seine, 2, "rgba(140,190,235,0.35)");
        smooth(seine2, 12 * s + 4, "rgba(56,104,150,0.4)");
        line(canal, 8 * s + 3, "rgba(56,104,150,0.5)");
        line(rail, 3, rgba(ink, 0.55));
        g.setLineDash([2, 7]); line(rail, 7, rgba(ink, 0.35)); g.setLineDash([]);

        // --- boulevards du bouchon de champagne (élément signature)
        g.beginPath(); cork.forEach(([x, y], i) => { const [a, b] = P(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath();
        g.fillStyle = rgba(acc, 0.04); g.fill();
        g.save(); g.shadowColor = rgba(acc, 0.55); g.shadowBlur = 16; g.strokeStyle = rgba(acc, 0.75); g.lineWidth = 3; g.stroke(); g.restore();

        // --- repères nommés
        const label = (x, y, text, size = 10.5, col = "rgba(255,255,255,0.45)", rot = 0, spacing = 0.12) => {
            const [a, b] = P(x, y); g.save(); g.translate(a, b); g.rotate(rot);
            g.font = `600 ${size}px Inter, sans-serif`; g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "middle";
            if ("letterSpacing" in g) g.letterSpacing = `${spacing}em`;
            g.fillText(text.toUpperCase(), 0, 0); g.restore();
        };
        const poi = (x, y) => { const [a, b] = P(x, y); g.beginPath(); g.arc(a, b, 3, 0, TAU); g.fillStyle = "rgba(255,255,255,0.7)"; g.fill(); };
        label(-250, 20, "Bouchon de Troyes", 11, rgba(acc, 0.8));
        poi(330, -40); label(330, -80, "Cathédrale", 9.5);
        poi(-180, 120); label(-180, 160, "Hôtel de Ville", 9.5);
        poi(-950, 40); label(-950, 0, "Gare", 9.5);
        label(185, 700, "Canal de la Haute-Seine", 9, "rgba(150,195,235,0.5)", -Math.PI / 2);
        label(-300, -1080, "La Seine", 10, "rgba(150,195,235,0.55)", 0.12);
        label(W > 900 ? -1550 : -900, -800, "Bd Gambetta", 8.5, "rgba(255,255,255,0.3)", -0.9);

        // --- clubs : un point lumineux par club, reliés par la sortie collective
        const names = [...document.querySelectorAll(".club-card h2")].map((h) => h.childNodes[0].textContent.trim());
        const spots = [[-150, 880], [1300, 520], [-1250, 560], [900, -1250], [-1700, -300]];
        const pts = spots.map(([x, y]) => P(x, y));
        g.setLineDash([3, 6]);
        smooth([spots[0], [-650, 420], [-600, -360], [480, -260], spots[1], [800, 900], spots[0]], 2, rgba(acc, 0.55));
        g.setLineDash([]);
        names.slice(0, spots.length).forEach((name, i) => {
            const [x, y] = pts[i];
            [26, 14].forEach((r, j) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = rgba(acc, j ? 0.24 : 0.09); g.fill(); });
            pin(x, y + 5, name, i === 0);
        });
        // lumière urbaine + fondu sous l'en-tête
        for (let i = 0; i < 380; i++) { g.fillStyle = `rgba(255,226,170,${0.1 + R() * 0.25})`; g.fillRect(R() * W, H * 0.3 + R() * H * 0.7, 1.3, 1.3); }
        const fade = g.createLinearGradient(0, 0, 0, H * 0.5);
        fade.addColorStop(0, rgba(bg, 0.94)); fade.addColorStop(1, rgba(bg, 0));
        g.fillStyle = fade; g.fillRect(0, 0, W, H * 0.5);
        const fx = g.createLinearGradient(W * 0.72, 0, W, 0);
        fx.addColorStop(0, rgba(bg, 0)); fx.addColorStop(1, rgba(bg, 0.6));
        g.fillStyle = fx; g.fillRect(W * 0.72, 0, W * 0.28, H);
        grain(g, 0.35);
    }

    function pin(x, y, label, strong, side) {
        const p = document.createElement("div");
        p.className = "map-pin" + (strong ? " strong" : "") + (side ? " " + side : "");
        p.style.left = x + "px"; p.style.top = y + "px";
        const tag = document.createElement("span"); tag.className = "map-pin-tag";
        const dot = document.createElement("em"), b = document.createElement("b"); b.textContent = label;
        tag.append(dot, b);
        p.append(tag, document.createElement("i"));
        pinsLayer.appendChild(p);
    }

    function draw() {
        if (!cv) return;
        cancelAnimationFrame(raf);
        size();
        pinsLayer.replaceChildren();
        if (kind === "settings") drawSettings();
        else if (kind === "clubs") drawCity();
        else if (kind === "coach") raf = requestAnimationFrame(auroraLoop);
    }

    function init(pageKind) {
        app = document.getElementById("app");
        if (!app) return;
        kind = pageKind;
        cv = document.createElement("canvas"); cv.className = "page-bg"; cv.setAttribute("aria-hidden", "true");
        document.body.classList.add(`fond-${kind === "coach" ? "aurore" : kind}`);
        pinsLayer = document.createElement("div"); pinsLayer.className = "map-pins page-pins"; pinsLayer.setAttribute("aria-hidden", "true");
        ctx = cv.getContext("2d");
        app.prepend(cv, pinsLayer);
        let t;
        global.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 160); });
        if (global.AltarunTheme) global.AltarunTheme.onChange(draw);
        draw();
    }

    global.AltarunPageBg = { init, redraw: draw };
})(window);
