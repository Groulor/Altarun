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
        const ink = bg.map((v) => Math.min(255, v * 2.6 + 40));
        const water = [92, 150, 205];
        // Tracé relevé sur un plan de Troyes (repère 1400 × 1100, nord en haut, 1 unité ≈ 1 m)
        const s = Math.min(W / 2700, H / 1750);
        const ox = W * 0.38 - 715 * s, oy = H * 0.69 - 540 * s;
        const P = ([x, y]) => [ox + x * s, oy + y * s];
        function path(pts, closed) {
            const q = pts.map(P);
            g.beginPath(); g.moveTo(q[0][0], q[0][1]);
            for (let i = 1; i < q.length - 1; i++) g.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
            g.lineTo(q[q.length - 1][0], q[q.length - 1][1]);
            if (closed) g.closePath();
        }
        const stroke = (pts, w, col, closed) => { path(pts, closed); g.strokeStyle = col; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round"; g.stroke(); };

        // --- boulevards : le bouchon de champagne (corps au sud-ouest, tête au nord-est)
        const ring = [
            [190, 555], [330, 490], [450, 440], [560, 392], [640, 345],          // bd Gambetta
            [615, 262], [652, 175], [730, 118], [820, 94], [920, 84], [1010, 72], // bd Danton, quai de la Seine
            [1110, 78], [1200, 104], [1236, 160], [1244, 300], [1222, 430],       // cours Jacquin, bd Barbusse
            [1180, 560], [1120, 652], [1050, 720], [975, 752], [905, 762],
            [840, 800], [720, 858], [600, 910], [500, 960], [395, 1010],          // bd du 14 Juillet
            [300, 900], [232, 822], [200, 760],                                   // bd Victor Hugo
            [182, 650], [190, 555],                                               // bd Carnot
        ];
        // --- eau
        const seine = [[800, -40], [835, 40], [880, 72], [1010, 58], [1120, 64], [1210, 96], [1252, 160], [1262, 300], [1240, 450], [1180, 620], [1105, 702], [1046, 766], [1036, 830], [1074, 884], [1124, 942], [1180, 1004], [1214, 1120]];
        const branch = [[880, 72], [800, 96], [716, 128], [655, 185], [638, 262], [660, 336]];
        const bassin = [[660, 336], [705, 408], [770, 470], [835, 560], [880, 650], [918, 742]];
        // --- axes principaux (pas toutes les rues)
        const streets = [
            [[205, 640], [330, 600], [450, 560], [560, 515], [650, 470], [705, 438]],      // rue Émile Zola
            [[232, 722], [380, 680], [520, 636], [660, 575], [790, 515]],                  // rue Général de Gaulle / Monnaie
            [[450, 440], [490, 540], [530, 640], [570, 760], [600, 905]],                  // rue de la République
            [[330, 490], [370, 600], [400, 720], [430, 840], [460, 975]],                  // rue de la Paix / Turenne
            [[650, 470], [700, 560], [745, 660], [790, 790]],                              // rue Raymond Poincaré
            [[770, 470], [880, 440], [980, 420], [1090, 405], [1222, 410]],                // rue de la Cité
            [[690, 300], [800, 260], [900, 225], [1020, 195], [1150, 175]],                // rue de la Paix (tête)
            [[880, 650], [960, 600], [1060, 560], [1180, 540]],                            // rue de l'Isle
            [[900, 225], [930, 330], [960, 430], [1000, 560], [1030, 700]],                // rue Mitantier / Michelet
        ];
        const radials = [
            [[560, 392], [520, 250], [490, 120], [470, -60]],     // vers Paris (N19)
            [[330, 490], [230, 400], [120, 320], [-60, 240]],     // vers Provins
            [[182, 650], [80, 700], [-60, 720]],                  // quartier de la gare
            [[200, 780], [90, 800], [-60, 810]],                  // vers Sens
            [[395, 1010], [330, 1090], [260, 1180]],              // vers le sud-ouest
            [[600, 910], [630, 1020], [660, 1180]],               // vers Auxerre
            [[905, 762], [960, 900], [1010, 1180]],               // bd Jules Guesde
            [[1200, 104], [1300, 70], [1460, 30]],                // vers l'A26
            [[1222, 430], [1340, 400], [1460, 380]],              // vers Nancy
            [[1046, 766], [1180, 790], [1300, 830], [1460, 860]], // vers Saint-Julien
        ];
        const rail = [[120, 1180], [110, 900], [95, 700], [80, 500], [50, 300], [10, 100], [-40, -60]];

        // intérieur du bouchon légèrement teinté
        path(ring, true); g.fillStyle = rgba(acc, 0.045); g.fill();
        // rues secondaires très discrètes : uniquement dans le bouchon
        g.save(); path(ring, true); g.clip();
        for (let k = 0; k < 70; k++) {
            const x = 200 + R() * 1050, y = 80 + R() * 920, a = 0.55 + (R() < 0.5 ? 0 : Math.PI / 2) + (R() - 0.5) * 0.4, l = 50 + R() * 110;
            stroke([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 1, rgba(ink, 0.14));
        }
        g.restore();
        // radiales et rues principales
        radials.forEach((r) => stroke(r, 2, rgba(ink, 0.32)));
        streets.forEach((r) => stroke(r, 1.6, rgba(ink, 0.42)));
        // voie ferrée
        stroke(rail, 2, rgba(ink, 0.4)); g.setLineDash([1.5, 6]); stroke(rail, 6, rgba(ink, 0.3)); g.setLineDash([]);
        // la Seine, son bras et le bassin de la Préfecture
        stroke(seine, 7, rgba(water, 0.42)); stroke(seine, 1.5, rgba(water, 0.7));
        stroke(branch, 4, rgba(water, 0.38));
        stroke(bassin, 6, rgba(water, 0.45)); stroke(bassin, 1.2, rgba(water, 0.7));
        // les boulevards, élément signature
        g.save(); g.shadowColor = rgba(acc, 0.6); g.shadowBlur = 18;
        stroke(ring, 3.2, rgba(acc, 0.85), true); g.restore();
        stroke(ring, 1, "rgba(255,255,255,0.35)", true);

        // repères
        const label = (pt, text, opts = {}) => {
            const [a, b] = P(pt); g.save(); g.translate(a, b); g.rotate(opts.rot || 0);
            g.font = `${opts.weight || 600} ${opts.size || 10}px Inter, sans-serif`; g.fillStyle = opts.col || "rgba(255,255,255,0.5)";
            g.textAlign = "center"; g.textBaseline = "middle"; if ("letterSpacing" in g) g.letterSpacing = "0.14em";
            g.fillText(text.toUpperCase(), 0, 0); g.restore();
        };
        const poi = (pt) => { const [a, b] = P(pt); g.beginPath(); g.arc(a, b, 3.2, 0, TAU); g.fillStyle = "rgba(255,255,255,0.8)"; g.fill(); g.beginPath(); g.arc(a, b, 7, 0, TAU); g.strokeStyle = "rgba(255,255,255,0.2)"; g.lineWidth = 1; g.stroke(); };
        poi([985, 330]); label([985, 300], "Cathédrale");
        poi([545, 565]); label([545, 598], "Hôtel de Ville");
        poi([775, 565]); label([700, 640], "Préfecture", { size: 8.5, col: "rgba(255,255,255,0.35)" });
        poi([80, 660]); label([80, 630], "Gare");
        label([848, 600], "Bassin de la Préfecture", { size: 8, col: rgba(water, 0.75), rot: 1.05 });
        label([1290, 380], "La Seine", { size: 9, col: rgba(water, 0.8), rot: -1.45 });
        label([420, 470], "Bd Gambetta", { size: 8, col: "rgba(255,255,255,0.32)", rot: -0.4 });
        label([600, 935], "Bd du 14 Juillet", { size: 8, col: "rgba(255,255,255,0.32)", rot: -0.42 });
        label([560, 770], "Bouchon de Troyes", { size: 10.5, col: rgba(acc, 0.85), weight: 700 });

        // clubs : un point lumineux par club + parcours de la sortie collective
        const names = [...document.querySelectorAll(".club-card h2")].map((h) => h.childNodes[0].textContent.trim());
        const spots = [[700, 1010], [1390, 640], [30, 900], [380, 260], [1150, 1000]];
        g.setLineDash([3, 6]);
        stroke([spots[0], [600, 905], [520, 636], [650, 470], [770, 470], [980, 420], [1222, 430], spots[1], [1180, 790], [905, 762], spots[0]], 2, rgba(acc, 0.55));
        g.setLineDash([]);
        names.slice(0, spots.length).forEach((name, i) => {
            const [x, y] = P(spots[i]);
            [24, 12].forEach((r, j) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = rgba(acc, j ? 0.25 : 0.09); g.fill(); });
            pin(x, y + 5, name, i === 0);
        });
        // fondu sous l'en-tête et vers le panneau de droite
        const fade = g.createLinearGradient(0, 0, 0, H * 0.48);
        fade.addColorStop(0, rgba(bg, 0.95)); fade.addColorStop(1, rgba(bg, 0));
        g.fillStyle = fade; g.fillRect(0, 0, W, H * 0.48);
        const vg = g.createRadialGradient(W * 0.42, H * 0.7, H * 0.25, W * 0.42, H * 0.7, W * 0.75);
        vg.addColorStop(0, rgba(bg, 0)); vg.addColorStop(1, rgba(bg, 0.7));
        g.fillStyle = vg; g.fillRect(0, 0, W, H);
        grain(g, 0.3);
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
