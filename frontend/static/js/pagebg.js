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
        const water = [98, 168, 232];
        // Tracé relevé sur un plan de Troyes (repère 1400 × 1100, nord en haut, 1 unité ≈ 1 m).
        // Vue rapprochée : le bouchon occupe le cœur de l'écran, l'agglomération file jusqu'aux bords.
        const s = Math.min(W / 2050, H / 1320);
        const ox = W * 0.5 - 715 * s, oy = H * 0.6 - 560 * s;
        const P = ([x, y]) => [ox + x * s, oy + y * s];
        const U = { x0: -ox / s - 40, x1: (W - ox) / s + 40, y0: -oy / s - 40, y1: (H - oy) / s + 40 };
        function trace(pts, closed) {
            const q = pts.map(P);
            g.moveTo(q[0][0], q[0][1]);
            for (let i = 1; i < q.length - 1; i++) g.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
            g.lineTo(q[q.length - 1][0], q[q.length - 1][1]);
            if (closed) g.closePath();
        }
        const path = (pts, closed) => { g.beginPath(); trace(pts, closed); };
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
        const inRing = (x, y) => {
            let c = false;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const [xi, yi] = ring[i], [xj, yj] = ring[j];
                if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
            }
            return c;
        };
        // --- eau : la Seine traverse toute l'agglomération (du sud-est vers le nord-ouest)
        const seine = [[560, -700], [640, -420], [740, -200], [800, -40], [835, 40], [880, 72], [1010, 58], [1120, 64], [1210, 96], [1252, 160], [1262, 300], [1240, 450], [1180, 620], [1105, 702], [1046, 766], [1036, 830], [1074, 884], [1124, 942], [1180, 1004], [1214, 1120], [1260, 1300], [1350, 1520], [1420, 1800]];
        const branch = [[880, 72], [800, 96], [716, 128], [655, 185], [638, 262], [660, 336]];
        const bassin = [[660, 336], [705, 408], [770, 470], [835, 560], [880, 650], [918, 742]];
        const canal = [[1214, 1120], [1100, 1240], [980, 1330], [860, 1460], [760, 1640], [700, 1900]];
        const vieille = [[1262, 300], [1400, 260], [1560, 250], [1760, 210], [2000, 180]];
        // --- axes principaux du bouchon (pas toutes les rues)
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
        // --- grandes avenues qui sortent du bouchon jusqu'aux communes voisines
        const radials = [
            [[560, 392], [520, 250], [490, 120], [460, -200], [430, -700]],                 // av. Pierre Brossolette, vers Paris
            [[330, 490], [230, 400], [120, 320], [-120, 200], [-600, 40]],                  // av. Gallieni, vers Provins
            [[182, 650], [80, 700], [-200, 740], [-700, 780]],                              // av. Anatole France, Sainte-Savine
            [[200, 780], [90, 800], [-200, 850], [-700, 930]],                              // av. du Général Leclerc, vers Sens
            [[395, 1010], [330, 1090], [240, 1240], [100, 1500], [-80, 1900]],              // av. Edouard Herriot, Saint-André
            [[600, 910], [630, 1020], [660, 1250], [690, 1600], [720, 1900]],               // av. Chomedey de Maisonneuve, vers Auxerre
            [[905, 762], [960, 900], [1010, 1180], [1060, 1500], [1100, 1900]],             // bd Jules Guesde, Rosières
            [[1200, 104], [1300, 70], [1500, 20], [1800, -60], [2200, -160]],               // vers Pont-Sainte-Marie, l'A26
            [[1222, 430], [1340, 400], [1560, 380], [1850, 360], [2200, 340]],              // av. du 1er Mai, vers Nancy
            [[1046, 766], [1180, 790], [1300, 830], [1560, 900], [1900, 980], [2200, 1040]], // vers Saint-Julien
            [[1010, 72], [990, -100], [960, -360], [920, -700]],                            // vers La Chapelle-Saint-Luc
        ];
        // --- ceinture extérieure : boulevards de faubourg et rocade
        const scaleRing = (k, wob, seed) => {
            const r2 = rand(seed);
            return ring.slice(0, -1).map(([x, y]) => [715 + (x - 715) * k + (r2() - 0.5) * wob, 560 + (y - 560) * k + (r2() - 0.5) * wob]);
        };
        const ring2 = scaleRing(1.42, 50, 5), ring3 = scaleRing(2.05, 90, 9);
        const rail = [[200, 1900], [150, 1400], [120, 1180], [110, 900], [95, 700], [80, 500], [50, 300], [10, 100], [-60, -200], [-160, -700]];

        // 1. trame des quartiers : partout hors du bouchon, jusqu'aux bords
        g.save(); g.beginPath(); g.rect(0, 0, W, H); trace(ring, true); g.clip("evenodd");
        const cell = 210;
        for (let cy = Math.floor(U.y0 / cell) * cell; cy < U.y1 + cell; cy += cell) {
            for (let cx = Math.floor(U.x0 / cell) * cell; cx < U.x1 + cell; cx += cell) {
                const x = cx + (R() - 0.5) * 90, y = cy + (R() - 0.5) * 90;
                if (inRing(x, y)) continue;
                const d = Math.hypot(x - 715, y - 560);
                const ang = Math.atan2(y - 560, x - 715) + (R() - 0.5) * 0.5;   // rues orientées vers le centre
                const ca = Math.cos(ang), sa = Math.sin(ang), n = 3 + Math.floor(R() * 3), step = cell / n;
                const a = Math.max(0.12, 0.24 - d / 9000);
                for (let i = 0; i <= n; i++) {
                    const o = -cell / 2 + i * step;
                    if (R() < 0.82) stroke([[x + ca * -cell * 0.55 - sa * o, y + sa * -cell * 0.55 + ca * o], [x + ca * cell * 0.55 - sa * o, y + sa * cell * 0.55 + ca * o]], 1, rgba(ink, a));
                    if (R() < 0.7) stroke([[x - sa * -cell * 0.5 + ca * o, y + ca * -cell * 0.5 + sa * o], [x - sa * cell * 0.5 + ca * o, y + ca * cell * 0.5 + sa * o]], 1, rgba(ink, a * 0.85));
                }
            }
        }
        g.restore();
        // intérieur du bouchon légèrement teinté et ruelles du centre ancien
        path(ring, true); g.fillStyle = rgba(acc, 0.06); g.fill();
        g.save(); path(ring, true); g.clip();
        for (let k = 0; k < 140; k++) {
            const x = 190 + R() * 1060, y = 70 + R() * 940, a = 0.55 + (R() < 0.5 ? 0 : Math.PI / 2) + (R() - 0.5) * 0.4, l = 40 + R() * 100;
            stroke([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 1, rgba(ink, 0.16));
        }
        g.restore();
        // 2. ceintures, avenues et rues principales
        stroke(ring3, 1.8, rgba(ink, 0.3), true);
        stroke(ring2, 2.2, rgba(ink, 0.38), true);
        radials.forEach((r) => stroke(r, 2.4, rgba(ink, 0.42)));
        streets.forEach((r) => stroke(r, 1.8, rgba(ink, 0.46)));
        // voie ferrée
        stroke(rail, 2, rgba(ink, 0.42)); g.setLineDash([1.5, 6]); stroke(rail, 6, rgba(ink, 0.3)); g.setLineDash([]);
        // 3. l'eau en bleu : la Seine, ses bras, le bassin de la Préfecture et le canal
        stroke(seine, 16, rgba(water, 0.12)); stroke(seine, 9, rgba(water, 0.5)); stroke(seine, 2, rgba(water, 0.95));
        stroke(vieille, 5, rgba(water, 0.32)); stroke(vieille, 1.2, rgba(water, 0.6));
        stroke(canal, 4, rgba(water, 0.32)); stroke(canal, 1.2, rgba(water, 0.6));
        stroke(branch, 5, rgba(water, 0.48)); stroke(branch, 1.4, rgba(water, 0.85));
        stroke(bassin, 7, rgba(water, 0.55)); stroke(bassin, 1.6, rgba(water, 0.9));
        // 4. le bord du bouchon en jaune vif, élément signature
        stroke(ring, 14, rgba(acc, 0.1), true);
        g.save(); g.shadowColor = rgba(acc, 0.85); g.shadowBlur = 26;
        stroke(ring, 4.2, rgba(acc, 1), true); g.restore();
        stroke(ring, 1.2, "rgba(255,255,255,0.45)", true);

        // repères
        const label = (pt, text, opts = {}) => {
            let [a, b] = P(pt); g.save();
            g.font = `${opts.weight || 600} ${opts.size || 10}px Inter, sans-serif`; g.fillStyle = opts.col || "rgba(255,255,255,0.5)";
            g.textAlign = "center"; g.textBaseline = "middle"; if ("letterSpacing" in g) g.letterSpacing = "0.14em";
            const txt = text.toUpperCase();
            if (opts.clamp) {                       // reste lisible en entier près des bords
                const hw = g.measureText(txt).width / 2 + 18;
                if (a < -hw || a > W + hw || b < 0 || b > H) { g.restore(); return; }
                a = Math.min(W - hw, Math.max(hw, a)); b = Math.min(H - 16, Math.max(16, b));
            }
            g.translate(a, b); g.rotate(opts.rot || 0);
            g.fillText(txt, 0, 0); g.restore();
        };
        const poi = (pt) => { const [a, b] = P(pt); g.beginPath(); g.arc(a, b, 3.4, 0, TAU); g.fillStyle = "rgba(255,255,255,0.85)"; g.fill(); g.beginPath(); g.arc(a, b, 7.5, 0, TAU); g.strokeStyle = "rgba(255,255,255,0.22)"; g.lineWidth = 1; g.stroke(); };
        poi([985, 330]); label([985, 300], "Cathédrale");
        poi([545, 565]); label([545, 598], "Hôtel de Ville");
        poi([775, 565]); label([700, 640], "Préfecture", { size: 8.5, col: "rgba(255,255,255,0.38)" });
        poi([80, 660]); label([80, 630], "Gare");
        label([848, 600], "Bassin de la Préfecture", { size: 8, col: rgba(water, 0.85), rot: 1.05 });
        label([1295, 380], "La Seine", { size: 9.5, col: rgba(water, 0.95), rot: -1.45 });
        label([1300, 1330], "La Seine", { size: 9, col: rgba(water, 0.8), rot: 1.15 });
        label([420, 470], "Bd Gambetta", { size: 8, col: "rgba(255,255,255,0.36)", rot: -0.4 });
        label([600, 935], "Bd du 14 Juillet", { size: 8, col: "rgba(255,255,255,0.36)", rot: -0.42 });
        label([560, 770], "Bouchon de Troyes", { size: 11, col: rgba(acc, 0.95), weight: 700 });
        // communes et quartiers autour du bouchon
        const quartier = (pt, t) => label(pt, t, { size: 8.5, col: "rgba(255,255,255,0.34)", weight: 600, clamp: true });
        quartier([-260, 560], "Sainte-Savine");
        quartier([380, -160], "La Chapelle-Saint-Luc");
        quartier([1560, 120], "Pont-Sainte-Marie");
        quartier([1640, 640], "Saint-Parres-aux-Tertres");
        quartier([1520, 1180], "Saint-Julien-les-Villas");
        quartier([860, 1300], "Rosières");
        quartier([120, 1260], "Saint-André-les-Vergers");
        quartier([-300, 1000], "Les Noës-près-Troyes");
        quartier([960, 940], "Quartier Jaillard");
        quartier([60, 420], "Vouldy");

        // clubs : un point lumineux par club + parcours de la sortie collective
        const names = [...document.querySelectorAll(".club-card h2")].map((h) => h.childNodes[0].textContent.trim());
        const spots = [[700, 1010], [1390, 700], [40, 905], [380, 260], [1150, 1000]];
        g.setLineDash([3, 6]);
        stroke([spots[0], [600, 905], [520, 636], [650, 470], [770, 470], [980, 420], [1222, 430], [1340, 400], spots[1], [1180, 790], [905, 762], spots[0]], 2.2, rgba(acc, 0.6));
        g.setLineDash([]);
        names.slice(0, spots.length).forEach((name, i) => {
            const [x, y] = P(spots[i]);
            [26, 13].forEach((r, j) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = rgba(acc, j ? 0.28 : 0.1); g.fill(); });
            pin(x, y + 5, name, i === 0);
        });
        // fondu léger sous l'en-tête, vignette discrète : la carte va jusqu'aux bords
        const fade = g.createLinearGradient(0, 0, 0, H * 0.3);
        fade.addColorStop(0, rgba(bg, 0.85)); fade.addColorStop(1, rgba(bg, 0));
        g.fillStyle = fade; g.fillRect(0, 0, W, H * 0.3);
        const vg = g.createRadialGradient(W * 0.5, H * 0.62, H * 0.4, W * 0.5, H * 0.62, W * 0.8);
        vg.addColorStop(0, rgba(bg, 0)); vg.addColorStop(1, rgba(bg, 0.35));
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
