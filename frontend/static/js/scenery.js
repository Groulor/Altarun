/* ==========================================================================
   Altarun : décors aériens par sport
   --------------------------------------------------------------------------
   Dessine, par-dessus le relief de backdrop.js, la vue du ciel du lieu de
   pratique : parcours de golf (fairway, green, bunkers, plan d'eau), club de
   tennis (courts en terre battue et en dur, club house, parking), bassin
   olympique (lignes d'eau, plots, reflets) ou site de bloc en forêt.
   Les couleurs viennent de `theme.scenery` (elles suivent l'ambiance météo).
   Chaque décor renvoie ses points d'ancrage pour poser les étiquettes et la
   mise en avant exactement sur les éléments dessinés.
   ========================================================================== */
(function (global) {
    "use strict";

    const TAU = Math.PI * 2;
    const rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(",")},${a})`;
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const shade = (c, k) => c.map((x) => Math.max(0, Math.min(255, x * k)));
    function rand(s) { s = (Math.abs(Math.floor(s)) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

    /** Contour organique : renvoie les points (réutilisés pour la mise en avant). */
    function blob(cx, cy, r, irr, seed, n = 48, squash = 1, rot = 0) {
        const R = rand(seed);
        const k = Array.from({ length: 4 }, () => [R() * irr, R() * TAU]);
        const pts = [];
        for (let i = 0; i < n; i++) {
            const t = (i / n) * TAU;
            let m = 1;
            k.forEach(([amp, ph], j) => (m += amp * Math.sin(t * (j + 2) + ph)));
            const x = Math.cos(t) * r * m, y = Math.sin(t) * r * m * squash;
            pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
        }
        return pts;
    }
    function trace(g, pts, closed = true) {
        g.beginPath();
        const n = pts.length;
        const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (closed) {
            let m = mid(pts[n - 1], pts[0]);
            g.moveTo(m[0], m[1]);
            for (let i = 0; i < n; i++) { const p = pts[i], q = mid(p, pts[(i + 1) % n]); g.quadraticCurveTo(p[0], p[1], q[0], q[1]); }
            g.closePath();
        } else {
            g.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < n - 1; i++) { const q = mid(pts[i], pts[i + 1]); g.quadraticCurveTo(pts[i][0], pts[i][1], q[0], q[1]); }
            g.lineTo(pts[n - 1][0], pts[n - 1][1]);
        }
    }
    /** Texture de grain (motif réutilisable) pour terre battue, sable, béton. */
    let grainCv = null;
    function grain(g) {
        if (!grainCv) {
            grainCv = document.createElement("canvas");
            grainCv.width = grainCv.height = 128;
            const c = grainCv.getContext("2d"), R = rand(91), img = c.createImageData(128, 128);
            for (let i = 0; i < img.data.length; i += 4) {
                const v = R() < 0.5 ? 0 : 255;
                img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 10 + R() * 22;
            }
            c.putImageData(img, 0, 0);
        }
        return g.createPattern(grainCv, "repeat");
    }
    function grainFill(g, alpha = 1) { g.save(); g.globalAlpha = alpha; g.fillStyle = grain(g); g.fill(); g.restore(); }
    /** Ombre portée douce (lumière nord-ouest). */
    function dropShadow(g, draw, dx = 4, dy = 5, a = 0.28) {
        g.save(); g.translate(dx, dy); g.fillStyle = `rgba(0,0,0,${a})`; draw(); g.fill(); g.restore();
    }
    /** Palette des lieux couverts : ni la météo ni la saison ne changent une piscine ou une halle. */
    const INDOOR = {
        grass: [50, 88, 38], grassHi: [104, 146, 66], fairway: [88, 134, 56], green: [104, 156, 70], sand: [218, 200, 156],
        clay: [190, 98, 60], hard: [48, 98, 150], concrete: [196, 196, 188], water: [22, 76, 106], waterHi: [88, 168, 198],
        rock: [186, 174, 152], roof: [150, 84, 64],
    };
    const toWorld = (cx, cy, rot) => (x, y) => [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];

    // =====================================================================
    // Golf : fin de trou avec green, bunkers, plan d'eau, départ suivant
    // =====================================================================
    function golf(g, c) {
        const { a, sc, W, H } = c;
        const rg = Math.max(56, Math.min(118, a.w * 0.13));
        const G = [a.x + a.w * 0.6, a.y + a.h * 0.42];
        const fw = rg * 1.2;
        const line = [[a.x - a.w * 0.2, a.y + a.h * 1.5], [a.x + a.w * 0.12, a.y + a.h * 0.95], [a.x + a.w * 0.36, a.y + a.h * 0.64], [G[0] - rg * 0.4, G[1] + rg * 0.25], G];
        // semi-rough puis fairway, tondu en bandes
        const band = document.createElement("canvas"); band.width = W; band.height = H;
        const b = band.getContext("2d");
        b.lineCap = "round"; b.lineJoin = "round";
        trace(b, line, false); b.strokeStyle = rgb(mix(sc.grassHi, sc.fairway, 0.4)); b.lineWidth = fw * 1.45; b.stroke();
        trace(b, line, false); b.strokeStyle = rgb(sc.fairway); b.lineWidth = fw; b.stroke();
        b.globalCompositeOperation = "source-atop";
        b.save(); b.translate(G[0], G[1]); b.rotate(-0.62);
        for (let i = -40; i < 40; i++) { b.fillStyle = i % 2 ? "rgba(255,255,255,0.055)" : "rgba(0,0,0,0.035)"; b.fillRect(i * 22, -2000, 22, 4000); }
        b.restore();
        g.drawImage(band, 0, 0, W, H);

        // plan d'eau
        const pond = blob(a.x + a.w * 0.88, a.y + a.h * 0.84, rg * 0.9, 0.12, 7, 64, 0.66, 0.3);
        dropShadow(g, () => trace(g, pond), -2, -2, 0.25);
        trace(g, pond);
        const wg = g.createRadialGradient(pond[0][0] - rg, pond[0][1], 4, pond[0][0] - rg, pond[0][1], rg * 1.6);
        wg.addColorStop(0, rgb(sc.waterHi)); wg.addColorStop(1, rgb(sc.water));
        g.fillStyle = wg; g.fill();
        g.strokeStyle = rgb(shade(sc.grass, 0.6), 0.8); g.lineWidth = 2; g.stroke();

        // chemin de voiturettes
        const off = fw * 1.0;
        const path = line.slice(1).map(([x, y], i) => [x + off * 0.9, y + off * (i < 2 ? 0.4 : 0.6)]);
        trace(g, path, false); g.lineCap = "round"; g.strokeStyle = rgb(shade(sc.concrete, 0.7), 0.7); g.lineWidth = 7; g.stroke();
        trace(g, path, false); g.strokeStyle = rgb(sc.concrete, 0.9); g.lineWidth = 4.5; g.stroke();

        // green : avant-green, surface rase, bandes croisées
        g.save();
        g.beginPath(); g.ellipse(G[0], G[1], rg + 12, rg * 0.74 + 10, -0.35, 0, TAU);
        g.fillStyle = rgb(mix(sc.fairway, sc.green, 0.45)); g.fill();
        g.beginPath(); g.ellipse(G[0], G[1], rg, rg * 0.74, -0.35, 0, TAU);
        const gg = g.createRadialGradient(G[0] - rg * 0.3, G[1] - rg * 0.3, 4, G[0], G[1], rg * 1.1);
        gg.addColorStop(0, rgb(mix(sc.green, [255, 255, 255], 0.12))); gg.addColorStop(1, rgb(sc.green));
        g.fillStyle = gg; g.fill();
        g.clip();
        g.translate(G[0], G[1]); g.rotate(0.5);
        for (let i = -12; i < 12; i++) { g.fillStyle = i % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)"; g.fillRect(i * 14, -400, 14, 800); }
        g.restore();

        // bunkers : lèvre ombrée, sable ratissé
        const bunkers = [
            blob(G[0] - rg * 1.22, G[1] + rg * 0.62, rg * 0.42, 0.34, 3, 48, 0.62, -0.5),
            blob(G[0] + rg * 1.18, G[1] - rg * 0.42, rg * 0.3, 0.3, 5, 40, 0.7, 0.4),
            blob(line[2][0] + fw * 0.78, line[2][1] + fw * 0.1, rg * 0.36, 0.28, 11, 44, 0.55, -0.9),
        ];
        bunkers.forEach((pts) => {
            dropShadow(g, () => trace(g, pts), -2, -3, 0.3);
            trace(g, pts);
            const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
            const sg = g.createRadialGradient(cx + 6, cy + 6, 2, cx, cy, rg * 0.5);
            sg.addColorStop(0, rgb(mix(sc.sand, [255, 255, 255], 0.18))); sg.addColorStop(1, rgb(shade(sc.sand, 0.9)));
            g.fillStyle = sg; g.fill(); grainFill(g, 0.6);
            g.save(); g.clip();
            g.strokeStyle = "rgba(0,0,0,0.06)"; g.lineWidth = 1;
            for (let k = -6; k < 7; k++) { g.beginPath(); g.ellipse(cx, cy + k * 5, rg * 0.6, 8, 0.1, 0, Math.PI); g.stroke(); }
            g.restore();
        });

        // départ du trou suivant
        const tee = [a.x + a.w * 0.16, a.y + a.h * 0.2];
        g.save(); g.translate(tee[0], tee[1]); g.rotate(-0.5);
        g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(-17, -7, 38, 18);
        g.fillStyle = rgb(sc.fairway); g.fillRect(-19, -9, 38, 18);
        g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(-19, -9, 38, 6);
        g.restore();

        const ball = [line[2][0] + (line[3][0] - line[2][0]) * 0.1, line[2][1] + (line[3][1] - line[2][1]) * 0.1];
        return {
            mask: (m) => {
                m.lineCap = "round"; trace(m, line, false); m.lineWidth = fw * 1.9; m.stroke();
                m.beginPath(); m.ellipse(G[0], G[1], rg + 34, rg * 0.74 + 30, -0.35, 0, TAU); m.fill();
                [...bunkers, pond].forEach((p) => { trace(m, p); m.lineWidth = 26; m.stroke(); m.fill(); });
                trace(m, path, false); m.lineWidth = 16; m.stroke();
                m.fillRect(tee[0] - 30, tee[1] - 22, 60, 44);
            },
            main: G, a1: bunkers[1][36], a2: tee, scale: "50 m",
            focus: G,
            highlight: (o, acc) => {
                o.save();
                o.beginPath(); o.ellipse(G[0], G[1], rg + 6, rg * 0.74 + 5, -0.35, 0, TAU);
                o.fillStyle = rgb(acc, 0.13); o.fill(); o.strokeStyle = rgb(acc, 0.85); o.lineWidth = 1.8; o.stroke();
                [16, 30, 46].forEach((r, i) => { o.beginPath(); o.arc(G[0], G[1], r, 0, TAU); o.strokeStyle = `rgba(255,255,255,${0.36 - i * 0.1})`; o.lineWidth = 1; o.stroke(); });
                // trajectoire du dernier coup
                o.setLineDash([3, 5]); o.beginPath(); o.moveTo(ball[0], ball[1]); o.lineTo(G[0], G[1]); o.strokeStyle = "rgba(255,255,255,0.45)"; o.lineWidth = 1.2; o.stroke(); o.setLineDash([]);
                const mx = (ball[0] + G[0]) / 2 - rg * 0.9, my = (ball[1] + G[1]) / 2 - rg * 0.5;
                o.beginPath(); o.moveTo(ball[0], ball[1]); o.quadraticCurveTo(mx, my, G[0], G[1]);
                o.shadowColor = rgb(acc, 0.5); o.shadowBlur = 8; o.strokeStyle = rgb(acc, 0.95); o.lineWidth = 2.6; o.lineCap = "round"; o.stroke();
                o.shadowBlur = 0;
                o.beginPath(); o.arc(ball[0], ball[1], 4.5, 0, TAU); o.fillStyle = "#fff"; o.fill();
                o.beginPath(); o.arc(G[0], G[1], 4, 0, TAU); o.fillStyle = "#fff"; o.fill();
                o.restore();
            },
            extraPins: [{ x: (ball[0] + G[0]) / 2 + rg * 0.35, y: (ball[1] + G[1]) / 2 + rg * 0.25, label: "128 m", flat: true }],
        };
    }

    // =====================================================================
    // Tennis : court en terre battue au soleil rasant (ombres longues)
    // =====================================================================
    function tennis(g, c) {
        const { a, W, H } = c;
        // Couvert quand il pleut ou hors saison (thème « covered ») ; ?tennis=couvert|exterieur pour la démo
        let indoor = !!(c.theme && c.theme.covered);
        try { const q = new URLSearchParams(location.search).get("tennis"); if (q) indoor = q === "couvert"; } catch (e) { /* ignoré */ }
        const sc = indoor ? INDOOR : c.sc;
        const EL = 36.58, EW = 18.29, DL = 23.77, DW = 10.97, SW = 8.23, SL = 6.4;
        const R = rand(57);
        // dehors : le court entier ; en salle : gros plan lumineux, comme la piscine
        const k = indoor ? { rot: -0.03, s: (a.h * 1.0) / EW, cy: 0.55 } : { rot: -0.05, s: (a.h * 0.84) / (EW + 4), cy: 0.54 };
        const s = k.s, rot = k.rot;
        const C = indoor ? [a.x + a.w * 0.62, a.y + a.h * k.cy] : [a.x + (EL / 2 + 2) * s + a.w * 0.02, a.y + a.h * k.cy];
        const W2 = toWorld(C[0], C[1], rot);
        const lw = Math.max(1.3, 0.06 * s);
        const clayBase = sc.clay;
        const clayHi = mix(clayBase, [255, 228, 200], 0.16), clayLo = shade(clayBase, 0.86);
        const sun = indoor ? [0, 0] : [5.2, 2.4]; // ombre portée (m) : soleil bas à l'ouest-nord-ouest
        // dehors : une ombre longue ; dans la halle : quatre ombres courtes (éclairage zénithal)
        const shadows = indoor ? [[0.45, 0.45], [-0.45, 0.45], [0.45, -0.45], [-0.45, -0.45]] : [sun];

        const box = (x, y, w, h) => { g.beginPath(); g.rect(x, y, w, h); };
        function surfaceFill(x, y, w, h, col, gr) { g.fillStyle = rgb(col); g.fillRect(x, y, w, h); box(x, y, w, h); grainFill(g, gr); }

        function courtLines() {
            g.strokeStyle = "rgba(255,255,255,0.92)"; g.lineWidth = lw; g.lineCap = "butt";
            g.strokeRect(-DL / 2 * s, -DW / 2 * s, DL * s, DW * s);
            g.beginPath();
            g.moveTo(-DL / 2 * s, -SW / 2 * s); g.lineTo(DL / 2 * s, -SW / 2 * s);
            g.moveTo(-DL / 2 * s, SW / 2 * s); g.lineTo(DL / 2 * s, SW / 2 * s);
            g.moveTo(-SL * s, -SW / 2 * s); g.lineTo(-SL * s, SW / 2 * s);
            g.moveTo(SL * s, -SW / 2 * s); g.lineTo(SL * s, SW / 2 * s);
            g.moveTo(-SL * s, 0); g.lineTo(SL * s, 0);
            g.moveTo(-DL / 2 * s, 0); g.lineTo(-DL / 2 * s + 0.3 * s, 0);
            g.moveTo(DL / 2 * s, 0); g.lineTo(DL / 2 * s - 0.3 * s, 0);
            g.stroke();
        }
        function net() {
            const ny = DW / 2 + 0.92;
            g.fillStyle = "rgba(0,0,0,0.3)";
            g.beginPath(); g.moveTo(0, -ny * s); g.lineTo(0, ny * s); g.lineTo(sun[0] * 0.25 * s, ny * s + sun[1] * 0.25 * s); g.lineTo(sun[0] * 0.25 * s, -ny * s + sun[1] * 0.25 * s); g.closePath(); g.fill();
            g.strokeStyle = "rgba(30,32,34,0.7)"; g.lineWidth = 0.14 * s; g.beginPath(); g.moveTo(0, -ny * s); g.lineTo(0, ny * s); g.stroke();
            g.strokeStyle = "rgba(250,250,250,0.96)"; g.lineWidth = Math.max(1.6, 0.08 * s); g.beginPath(); g.moveTo(0, -ny * s); g.lineTo(0, ny * s); g.stroke();
            [-1, 1].forEach((q) => { g.fillStyle = "#26292c"; g.beginPath(); g.arc(0, q * ny * s, 0.18 * s, 0, TAU); g.fill(); });
        }
        function shadowOf(x, y, len, width, vec) {
            const ang = Math.atan2(vec[1], vec[0]), L = Math.hypot(vec[0], vec[1]) * s * len;
            g.save(); g.translate(x, y); g.rotate(ang);
            const sg = g.createLinearGradient(0, 0, L, 0);
            sg.addColorStop(0, "rgba(0,0,0,0.42)"); sg.addColorStop(1, "rgba(0,0,0,0.16)");
            g.fillStyle = sg; g.beginPath(); g.ellipse(L / 2, 0, L / 2, width * s, 0, 0, TAU); g.fill();
            g.restore();
        }
        function player(x, y, shirt, facing, shadows) {
            (shadows || [sun]).forEach((vec) => shadowOf(x, y, indoor ? 0.8 : 1, 0.22, vec));
            g.save(); g.translate(x, y); g.rotate(facing);
            // bras et raquette (cadre + tamis)
            g.strokeStyle = "#d9b49a"; g.lineWidth = 0.09 * s; g.lineCap = "round";
            g.beginPath(); g.moveTo(0.02 * s, 0.24 * s); g.lineTo(0.36 * s, 0.46 * s); g.stroke();
            g.beginPath(); g.moveTo(0.02 * s, -0.24 * s); g.lineTo(0.22 * s, -0.3 * s); g.stroke();
            g.strokeStyle = "#1e2226"; g.lineWidth = 0.05 * s; g.beginPath(); g.moveTo(0.36 * s, 0.46 * s); g.lineTo(0.52 * s, 0.58 * s); g.stroke();
            g.save(); g.translate(0.68 * s, 0.7 * s); g.rotate(0.65);
            g.fillStyle = "rgba(255,255,255,0.18)"; g.beginPath(); g.ellipse(0, 0, 0.17 * s, 0.13 * s, 0, 0, TAU); g.fill();
            g.strokeStyle = "#1e2226"; g.lineWidth = 0.035 * s; g.stroke();
            g.restore();
            // épaules (ombrées) puis tête et casquette
            const tg = g.createLinearGradient(-0.2 * s, -0.3 * s, 0.2 * s, 0.3 * s);
            tg.addColorStop(0, rgb(mix(shirt, [255, 255, 255], 0.25))); tg.addColorStop(1, rgb(shade(shirt, 0.75)));
            g.fillStyle = tg; g.beginPath(); g.ellipse(0, 0, 0.17 * s, 0.31 * s, 0, 0, TAU); g.fill();
            g.fillStyle = "#3b2b21"; g.beginPath(); g.arc(0.02 * s, 0, 0.12 * s, 0, TAU); g.fill();
            g.fillStyle = "rgba(255,255,255,0.85)"; g.beginPath(); g.ellipse(0.1 * s, 0, 0.07 * s, 0.1 * s, 0, 0, TAU); g.fill();
            g.restore();
        }
        function ballDot(x, y, r) {
            const bg = g.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
            bg.addColorStop(0, "#f6ff9e"); bg.addColorStop(1, "#b5cc32");
            g.fillStyle = bg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        }
        function bench(x, y, towel) {
            const w = 2 * s, d = 0.5 * s;
            shadows.forEach((v) => { g.fillStyle = `rgba(0,0,0,${indoor ? 0.12 : 0.28})`; g.beginPath(); g.roundRect(x - w / 2 + v[0] * 0.3 * s, y + v[1] * 0.3 * s, w, d, 0.08 * s); g.fill(); });
            g.fillStyle = "#f3f4f6"; g.beginPath(); g.roundRect(x - w / 2, y, w, d, 0.08 * s); g.fill();
            g.fillStyle = "rgba(0,0,0,0.08)"; for (let q = 1; q < 4; q++) g.fillRect(x - w / 2, y + (q * d) / 4, w, 0.02 * s + 0.5);
            g.fillStyle = rgb(towel); g.beginPath(); g.roundRect(x - w * 0.36, y - 0.04 * s, 0.6 * s, d + 0.1 * s, 0.05 * s); g.fill();
            g.fillStyle = "#24282d"; g.beginPath(); g.roundRect(x + w * 0.1, y + d + 0.15 * s, 0.9 * s, 0.38 * s, 0.12 * s); g.fill(); // sac
            g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(x + w * 0.1 + 0.1 * s, y + d + 0.2 * s, 0.7 * s, 0.05 * s);
            [[-0.15, 0.95], [0.02, 0.95]].forEach(([dx, dy]) => { g.fillStyle = "#6fb4e6"; g.beginPath(); g.arc(x + dx * s, y + dy * s, 0.09 * s, 0, TAU); g.fill(); });
        }
        function umpire(x, y) {
            shadows.forEach((v) => { g.fillStyle = `rgba(0,0,0,${indoor ? 0.14 : 0.3})`; g.fillRect(x - 0.5 * s + v[0] * 0.9 * s, y - 0.5 * s + v[1] * 0.9 * s, 1 * s, 1 * s); });
            g.fillStyle = "#e6e9ec"; g.beginPath(); g.roundRect(x - 0.5 * s, y - 0.5 * s, 1 * s, 1 * s, 0.1 * s); g.fill();
            g.fillStyle = "#c9ced3"; g.fillRect(x - 0.5 * s, y + 0.15 * s, 1 * s, 0.35 * s); // marches
            g.fillStyle = "rgba(0,0,0,0.12)"; for (let q = 0; q < 3; q++) g.fillRect(x - 0.5 * s, y + 0.18 * s + q * 0.11 * s, 1 * s, 0.02 * s + 0.4);
            g.fillStyle = "#2c3238"; g.beginPath(); g.roundRect(x - 0.32 * s, y - 0.4 * s, 0.64 * s, 0.42 * s, 0.08 * s); g.fill(); // siège
        }
        function clayWear() {
            for (let q = 0; q < 26; q++) { g.fillStyle = q % 2 ? rgb(clayHi, 0.05) : rgb(clayLo, 0.06); g.fillRect(-EL / 2 * s, -EW / 2 * s + (q / 26) * EW * s, EL * s, (EW * s) / 26); }
            [-1, 1].forEach((side) => {
                const bx = side * (DL / 2 + 1.4) * s;
                const eg = g.createRadialGradient(bx, 0, 2, bx, 0, DW * 0.6 * s);
                eg.addColorStop(0, rgb(clayHi, 0.32)); eg.addColorStop(1, rgb(clayHi, 0));
                g.fillStyle = eg; g.fillRect(-EL / 2 * s, -EW / 2 * s, EL * s, EW * s);
                g.strokeStyle = rgb(clayHi, 0.35); g.lineCap = "round";
                for (let q = 0; q < 9; q++) {
                    const px = bx + (R() - 0.5) * 3 * s, py = (R() - 0.5) * DW * 0.9 * s, len = (0.6 + R()) * s;
                    g.lineWidth = 0.18 * s; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + len * 0.4 * side, py + len * 0.3, px + len * side * 0.2, py + len); g.stroke();
                }
            });
        }

        g.save(); g.translate(C[0], C[1]); g.rotate(rot);
        let mask, labels;
        const E = { x: -EL / 2 * s, y: -EW / 2 * s, w: EL * s, h: EW * s };
        const ap = 2 * s;
        if (indoor) {
            // ---- Halle couverte : courts voisins, filets de séparation, résine satinée
            // palette « tournoi en salle » : court bleu profond, pourtour bleu nuit
            const BLUE = [34, 82, 160], GREEN = [20, 42, 86], SEP = 3.4; // GREEN = pourtour (m : écart entre enclos)
            surfaceFill(-6000, -6000, 12000, 12000, shade(GREEN, 0.92), 0.25);
            const courtSurface = (oy, main) => {
                g.save(); g.translate(0, oy);
                surfaceFill(E.x, E.y, E.w, E.h, GREEN, 0.25);
                surfaceFill(-DL / 2 * s, -DW / 2 * s, DL * s, DW * s, BLUE, 0.25);
                // marbrure discrète de la résine
                g.save(); box(E.x, E.y, E.w, E.h); g.clip();
                const RM = rand(main ? 11 : 13);
                for (let q = 0; q < 70; q++) {
                    const px = E.x + RM() * E.w, py = E.y + RM() * E.h, r = (1 + RM() * 3) * s;
                    const mg = g.createRadialGradient(px, py, 0, px, py, r);
                    const c0 = RM() < 0.5 ? "255,255,255" : "0,20,40";
                    mg.addColorStop(0, `rgba(${c0},0.035)`); mg.addColorStop(1, `rgba(${c0},0)`);
                    g.fillStyle = mg; g.fillRect(px - r, py - r, 2 * r, 2 * r);
                }
                g.restore();
                // lignes : léger halo puis trait net
                g.save(); g.globalAlpha = 0.25; const lw0 = lw; g.lineWidth = lw0 * 2.6; courtLines(); g.restore();
                courtLines();
                g.restore();
            };
            courtSurface((EW + SEP) * s, false);
            courtSurface(0, true);
            // usure : traces de semelles et marques de balles derrière les lignes de fond
            [-1, 1].forEach((side) => {
                const bx = side * (DL / 2 + 0.9) * s;
                const ug = g.createRadialGradient(bx, 0, 0, bx, 0, DW * 0.55 * s);
                ug.addColorStop(0, "rgba(255,255,255,0.07)"); ug.addColorStop(1, "rgba(255,255,255,0)");
                g.fillStyle = ug; g.fillRect(bx - DW * s, -DW * s, 2 * DW * s, 2 * DW * s);
                for (let q = 0; q < 26; q++) {
                    const px = bx + (R() - 0.5) * 3.2 * s, py = (R() - 0.5) * DW * 0.85 * s;
                    g.fillStyle = R() < 0.75 ? "rgba(12,28,40,0.12)" : "rgba(228,245,120,0.18)";
                    g.beginPath(); g.ellipse(px, py, (0.1 + R() * 0.28) * s, (0.04 + R() * 0.06) * s, R() * 3, 0, TAU); g.fill();
                }
            });
            net();
            // filets de séparation entre les courts (toile vert foncé suspendue, ombre douce)
            [1].forEach((side) => {
                const y = side * (EW / 2 + SEP / 2) * s;
                const og = g.createLinearGradient(0, y - 1.4 * s, 0, y + 1.4 * s);
                og.addColorStop(0, "rgba(0,0,0,0)"); og.addColorStop(0.5, "rgba(0,0,0,0.28)"); og.addColorStop(1, "rgba(0,0,0,0)");
                g.fillStyle = og; g.fillRect(-60 * s, y - 1.4 * s, 120 * s, 2.8 * s);
                g.fillStyle = "#0e1b36"; g.fillRect(-60 * s, y - 0.12 * s, 120 * s, 0.24 * s);
                g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(-60 * s, y - 0.12 * s, 120 * s, 0.05 * s);
            });
            // rideaux de fond de court (vert foncé, plis)
            [-1, 1].forEach((side) => {
                const x0 = side < 0 ? E.x - 0.6 * s : E.x + E.w;
                const og = g.createLinearGradient(x0 - side * 2 * s, 0, x0, 0);
                og.addColorStop(0, "rgba(0,0,0,0)"); og.addColorStop(1, "rgba(0,0,0,0.22)");
                const y0 = E.y - 0.4 * s, h0 = E.h + 0.8 * s;
                g.fillStyle = og; g.fillRect(Math.min(x0, x0 - side * 2 * s), y0, 2 * s, h0);
                g.fillStyle = "#0f1e3c"; g.fillRect(x0, y0, 0.6 * s, h0);
                for (let y = y0; y < y0 + h0; y += 0.55 * s) { g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(x0, y, 0.6 * s, 0.18 * s); }
            });
            // marquage peint sur le pourtour : nom du tournoi derrière chaque ligne de fond
            g.save();
            g.fillStyle = "rgba(255,255,255,0.16)"; g.textAlign = "center"; g.textBaseline = "middle";
            g.font = `700 ${Math.round(1.25 * s)}px Inter, sans-serif`;
            [-1, 1].forEach((side) => {
                g.save(); g.translate(side * (DL / 2 + 3.3) * s, 0); g.rotate(side * Math.PI / 2);
                g.fillText("ALTARUN", 0, 0); g.restore();
            });
            g.font = `600 ${Math.round(0.55 * s)}px Inter, sans-serif`; g.fillStyle = "rgba(255,255,255,0.22)";
            g.fillText("TROYES  INDOOR  ·  2026", -DL / 4 * s, (DW / 2 + 1.55) * s);
            g.restore();
            // juges de ligne aux quatre coins + boîtes à serviettes
            const corner = (x, y) => {
                shadows.forEach((v) => { g.fillStyle = "rgba(0,0,0,0.18)"; g.beginPath(); g.roundRect(x - 0.3 * s + v[0] * 0.4 * s, y - 0.3 * s + v[1] * 0.4 * s, 0.6 * s, 0.6 * s, 0.1 * s); g.fill(); });
                g.fillStyle = "#1b2433"; g.beginPath(); g.roundRect(x - 0.3 * s, y - 0.3 * s, 0.6 * s, 0.6 * s, 0.1 * s); g.fill();
                g.fillStyle = "#e9edf2"; g.beginPath(); g.arc(x, y, 0.17 * s, 0, TAU); g.fill();
            };
            [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([qx, qy]) => {
                corner(qx * (DL / 2 + 2.6) * s, qy * (DW / 2 + 1.3) * s);
                const tb = [qx * (DL / 2 + 1.4) * s, qy * (EW / 2 - 0.9) * s];
                g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(tb[0] - 0.25 * s + 2, tb[1] - 0.25 * s + 2, 0.5 * s, 0.5 * s);
                g.fillStyle = "#cfd6df"; g.fillRect(tb[0] - 0.25 * s, tb[1] - 0.25 * s, 0.5 * s, 0.5 * s);
                g.fillStyle = "#f2f4f7"; g.fillRect(tb[0] - 0.2 * s, tb[1] - 0.2 * s, 0.4 * s, 0.14 * s);
            });
            // boîtier du capteur de filet
            g.fillStyle = "#11161d"; g.fillRect(-0.18 * s, -(DW / 2 + 0.92) * s - 0.5 * s, 0.36 * s, 0.32 * s);
            g.fillStyle = "#7fd0ff"; g.beginPath(); g.arc(0, -(DW / 2 + 0.92) * s - 0.34 * s, 0.05 * s, 0, TAU); g.fill();
            // panier de balles au fond du court
            const bk = [-(DL / 2 + 3.4) * s, -(DW / 2 - 0.4) * s];
            g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.arc(bk[0] + 0.15 * s, bk[1] + 0.2 * s, 0.42 * s, 0, TAU); g.fill();
            g.strokeStyle = "#2a2f35"; g.lineWidth = 0.06 * s; g.beginPath(); g.arc(bk[0], bk[1], 0.42 * s, 0, TAU); g.stroke();
            for (let q = 0; q < 16; q++) { const ang = R() * TAU, rr = R() * 0.32 * s; ballDot(bk[0] + Math.cos(ang) * rr, bk[1] + Math.sin(ang) * rr, 0.07 * s); }
            mask = (m) => m.fillRect(0, 0, W, H);
            labels = { main: "Court couvert · Résine", a1: "Banc des joueurs", a2: "Chaise d'arbitre" };
        } else {
            // ---- Court extérieur : allée béton, brise-vue, ombres longues du soleil rasant
            g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(E.x - ap + 8, E.y - ap + 10, E.w + 2 * ap, E.h + 2 * ap);
            surfaceFill(E.x - ap, E.y - ap, E.w + 2 * ap, E.h + 2 * ap, sc.concrete, 0.8);
            surfaceFill(E.x, E.y, E.w, E.h, sc.clay, 1.3); clayWear();
            courtLines(); net();
            g.strokeStyle = "rgba(14,40,30,0.95)"; g.lineWidth = 0.3 * s; g.strokeRect(E.x, E.y, E.w, E.h);
            g.fillStyle = "rgba(0,0,0,0.22)";
            g.beginPath(); g.moveTo(E.x, E.y); g.lineTo(E.x + E.w, E.y); g.lineTo(E.x + E.w + sun[0] * 0.5 * s, E.y + sun[1] * 0.5 * s); g.lineTo(E.x + sun[0] * 0.5 * s, E.y + sun[1] * 0.5 * s); g.closePath(); g.fill();
            g.beginPath(); g.moveTo(E.x, E.y); g.lineTo(E.x, E.y + E.h); g.lineTo(E.x + sun[0] * 0.5 * s, E.y + E.h + sun[1] * 0.5 * s); g.lineTo(E.x + sun[0] * 0.5 * s, E.y + sun[1] * 0.5 * s); g.closePath(); g.fill();
            mask = (m) => { m.save(); m.translate(C[0], C[1]); m.rotate(rot); m.fillRect(E.x - ap - 1.5 * s, E.y - ap - 1.5 * s, E.w + 2 * ap + 3 * s, E.h + 2 * ap + 3 * s); m.restore(); };
            labels = { main: "Court 3 · Terre battue", a1: "Banc des joueurs", a2: "Chaise d'arbitre" };
        }
        // mobilier
        const benchY = (EW / 2 - 1.3) * s;
        bench(-2.6 * s, benchY, [232, 236, 240]);
        bench(2.6 * s, benchY, [214, 92, 74]);
        const chair = [0, -(DW / 2 + 1.9) * s];
        umpire(chair[0], chair[1]);
        const p1 = [-(DL / 2 + 0.8) * s, 1.6 * s], p2 = [(DL / 2 - 2.4) * s, -2.2 * s];
        player(p1[0], p1[1], [244, 244, 246], 0.15, shadows);
        player(p2[0], p2[1], [52, 66, 92], Math.PI - 0.3, shadows);
        const bounce = [(SL + 1.2) * s, -2.6 * s];
        g.restore();

        const P1 = W2(...p1), P2 = W2(...p2), B = W2(...bounce), CH = W2(...chair), BE = W2(2.6 * s, benchY);
        const hl = [[-DL / 2 * s, -DW / 2 * s], [DL / 2 * s, -DW / 2 * s], [DL / 2 * s, DW / 2 * s], [-DL / 2 * s, DW / 2 * s]].map(([x, y]) => W2(x, y));

        // Retouche finale (après les arbres) : lumière dorée dehors, rampes de LED dans la halle
        const post = (gg) => {
            gg.save();
            if (indoor) {
                // projecteurs de la halle : zones éclairées / zones plus sourdes
                gg.globalCompositeOperation = "multiply";
                const dim = gg.createLinearGradient(...W2(0, -EW * 0.9 * s), ...W2(0, EW * 0.9 * s));
                dim.addColorStop(0, "rgba(120,135,170,1)"); dim.addColorStop(0.32, "rgba(255,255,255,1)"); dim.addColorStop(0.68, "rgba(255,255,255,1)"); dim.addColorStop(1, "rgba(120,135,170,1)");
                gg.fillStyle = dim; gg.fillRect(0, 0, W, H);
                // reflets des rampes lumineuses sur la résine satinée (traînées floues)
                gg.globalCompositeOperation = "screen";
                gg.filter = `blur(${Math.round(s * 0.9)}px)`;
                for (const j of [-0.32, 0.32]) {
                    for (const i of [-1, 1]) {
                        const [x, y] = W2(i * 7 * s, j * DW * s);
                        gg.save(); gg.translate(x, y); gg.rotate(rot);
                        gg.fillStyle = "rgba(200,222,255,0.2)";
                        gg.beginPath(); gg.ellipse(0, 0, 6 * s, 0.5 * s, 0, 0, TAU); gg.fill();
                        gg.restore();
                    }
                }
                gg.filter = "none";
                gg.globalCompositeOperation = "soft-light";
                for (const i of [-1, 1]) {
                    const [x, y] = W2(i * 7 * s, 0);
                    const lg = gg.createRadialGradient(x, y, 0, x, y, 12 * s);
                    lg.addColorStop(0, "rgba(255,253,246,0.75)"); lg.addColorStop(1, "rgba(255,253,246,0)");
                    gg.fillStyle = lg; gg.fillRect(x - 12 * s, y - 12 * s, 24 * s, 24 * s);
                }
            } else {
                gg.globalCompositeOperation = "soft-light";
                const wg = gg.createLinearGradient(a.x, a.y, a.x + a.w, a.y + a.h);
                wg.addColorStop(0, "rgba(255,190,110,0.55)"); wg.addColorStop(1, "rgba(60,30,80,0.3)");
                gg.fillStyle = wg; gg.fillRect(0, 0, W, H);
            }
            gg.restore();
        };

        return {
            mask, post, labels, scale: "5 m", indoor,
            main: W2(-(DL / 2 - 2.5) * s, (DW / 2) * s),
            a1: BE, a2: CH,
            focus: W2(0, 0),
            highlight: (o, acc) => {
                o.save();
                o.beginPath(); hl.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y))); o.closePath();
                o.strokeStyle = rgb(acc, 0.7); o.lineWidth = 1.4; o.setLineDash([6, 6]); o.stroke(); o.setLineDash([]);
                const traj = () => { o.beginPath(); o.moveTo(P1[0], P1[1]); o.quadraticCurveTo((P1[0] + B[0]) / 2, Math.min(P1[1], B[1]) - s * 3, B[0], B[1]); };
                // liseré sombre : la trajectoire reste lisible sur la résine bleue
                traj(); o.strokeStyle = "rgba(6,20,36,0.45)"; o.lineWidth = 5; o.lineCap = "round"; o.stroke();
                traj();
                o.shadowColor = rgb(acc, 0.5); o.shadowBlur = 8; o.strokeStyle = rgb(acc, 0.95); o.lineWidth = 2.4; o.lineCap = "round"; o.stroke();
                o.shadowBlur = 0; o.setLineDash([3, 5]);
                o.beginPath(); o.moveTo(B[0], B[1]); o.lineTo(P2[0], P2[1]); o.strokeStyle = rgb(acc, 0.6); o.lineWidth = 1.6; o.stroke(); o.setLineDash([]);
                [10, 18].forEach((r, i) => { o.beginPath(); o.arc(B[0], B[1], r, 0, TAU); o.strokeStyle = `rgba(255,255,255,${0.4 - i * 0.15})`; o.lineWidth = 1; o.stroke(); });
                o.beginPath(); o.arc(B[0], B[1], 3.6, 0, TAU); o.fillStyle = "#e4f56a"; o.fill();
                o.restore();
            },
            extraPins: [{ x: (P1[0] + B[0]) / 2 + s * 0.5, y: (P1[1] + B[1]) / 2 + s * 1.6, label: "142 km/h", flat: true }],
        };
    }

    // =====================================================================
    // Natation : gros plan sur le départ du bassin (plots, lignes d'eau)
    // =====================================================================
    function swim(g, c) {
        const { a, W, H } = c;
        const sc = INDOOR; // piscine couverte : identique quel que soit le temps
        const Lw = Math.max(48, Math.min(84, (a.h * 0.86) / 5)); // largeur d'une ligne (2,5 m)
        const m = Lw / 2.5;                                        // pixels par mètre
        const wall = a.x + a.w * 0.14;                             // mur de départ
        const y4 = a.y + a.h * 0.56;                               // centre de la ligne 4
        const laneY = (k) => y4 + (k - 4) * Lw;                    // centre de la ligne k (1 à 10)
        const top = laneY(1) - Lw / 2, bot = laneY(10) + Lw / 2;
        const gut = 0.35 * m;
        const R = rand(73);

        // plage carrelée
        g.fillStyle = rgb(sc.concrete); g.fillRect(0, 0, W, H);
        g.beginPath(); g.rect(0, 0, W, H); grainFill(g, 0.7);
        g.strokeStyle = "rgba(0,0,0,0.06)"; g.lineWidth = 1;
        const tile = 0.5 * m;
        for (let x = wall; x > -tile; x -= tile) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
        for (let y = top - gut; y > -tile; y -= tile) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
        for (let y = bot + gut; y < H + tile; y += tile) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
        for (let y = top; y < bot; y += tile) { g.beginPath(); g.moveTo(0, y); g.lineTo(wall - gut, y); g.stroke(); }

        // goulottes (grilles de débordement)
        const grate = (x, y, w, h, vertical) => {
            g.fillStyle = "rgba(240,242,244,0.95)"; g.fillRect(x, y, w, h);
            g.fillStyle = "rgba(0,0,0,0.22)";
            if (vertical) for (let yy = y; yy < y + h; yy += 3) g.fillRect(x + 1, yy, w - 2, 1);
            else for (let xx = x; xx < x + w; xx += 3) g.fillRect(xx, y + 1, 1, h - 2);
        };
        grate(wall - gut, top - gut, gut, bot - top + 2 * gut, true);
        grate(wall, top - gut, W - wall, gut, false);
        grate(wall, bot, W - wall, gut, false);

        // eau : dégradé + caustiques calculées (réseau de reflets)
        const ww = W - wall, wh = bot - top;
        const wg = g.createLinearGradient(0, top, 0, bot);
        wg.addColorStop(0, rgb(sc.waterHi)); wg.addColorStop(0.5, rgb(mix(sc.water, sc.waterHi, 0.5))); wg.addColorStop(1, rgb(sc.waterHi));
        g.fillStyle = wg; g.fillRect(wall, top, ww, wh);
        const cw = Math.ceil(ww / 3), chh = Math.ceil(wh / 3);
        const cc = document.createElement("canvas"); cc.width = cw; cc.height = chh;
        const cx = cc.getContext("2d"), img = cx.createImageData(cw, chh);
        const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
        const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const p = hash(xi, yi), q = hash(xi + 1, yi), r = hash(xi, yi + 1), t = hash(xi + 1, yi + 1); return p + (q - p) * u + (r - p) * v + (p - q - r + t) * u * v; };
        for (let j = 0; j < chh; j++) for (let i = 0; i < cw; i++) {
            const n = vn(i / 9, j / 9) * 0.65 + vn(i / 4.5 + 30, j / 4.5) * 0.35;
            const v = Math.max(0, 1 - Math.abs(n - 0.5) * 9);
            const o = (j * cw + i) * 4;
            img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = v * v * 150;
        }
        cx.putImageData(img, 0, 0);
        g.save(); g.globalAlpha = 0.34; g.imageSmoothingEnabled = true; g.drawImage(cc, wall, top, ww, wh); g.restore();

        // repères au fond : bande sombre au centre de chaque ligne, T à 2 m du mur
        for (let k = 1; k <= 10; k++) {
            const y = laneY(k), bw = 0.25 * m;
            g.fillStyle = "rgba(10,30,62,0.42)";
            g.fillRect(wall + 2 * m, y - bw / 2, W - wall, bw);
            g.fillRect(wall + 2 * m - bw / 2, y - 0.5 * m, bw, 1 * m);
            g.fillRect(wall, y - bw / 2, 0.3 * m, bw); // cible au mur
        }

        // fanions de dos à 5 m
        const fx = wall + 5 * m;
        g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 1; g.beginPath(); g.moveTo(fx + 3, top - gut); g.lineTo(fx + 3, bot + gut); g.stroke();
        g.strokeStyle = "rgba(255,255,255,0.7)"; g.beginPath(); g.moveTo(fx, top - gut); g.lineTo(fx, bot + gut); g.stroke();
        const flagCols = ["#d84a4a", "#f2f2f2", "#2f6fd0"];
        for (let y = top, k = 0; y < bot; y += 0.32 * m, k++) { g.fillStyle = flagCols[k % 3]; g.beginPath(); g.moveTo(fx, y); g.lineTo(fx + 0.28 * m, y + 0.14 * m); g.lineTo(fx, y + 0.28 * m); g.closePath(); g.fill(); }

        // lignes d'eau : flotteurs en disques (rouges sur les 5 premiers mètres)
        for (let k = 1; k < 10; k++) {
            const y = laneY(k) + Lw / 2, r = 0.075 * m;
            for (let x = wall + r; x < W; x += r * 2.2) {
                const red = x < wall + 5 * m, alt = Math.floor((x - wall) / (r * 2.2)) % 2;
                const col = red ? [214, 72, 72] : alt ? [242, 244, 246] : [52, 116, 206];
                g.fillStyle = "rgba(0,0,0,0.18)"; g.beginPath(); g.arc(x + 1.5, y + 2, r, 0, TAU); g.fill();
                const dg = g.createRadialGradient(x - r * 0.4, y - r * 0.4, 0.5, x, y, r);
                dg.addColorStop(0, rgb(mix(col, [255, 255, 255], 0.35))); dg.addColorStop(1, rgb(shade(col, 0.8)));
                g.fillStyle = dg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
            }
        }

        // nageurs : corps sous l'eau, bonnet, bras, écume
        function swimmer(x, y, cap, phase) {
            g.save(); g.translate(x, y); g.scale(1.3, 1.3);
            g.fillStyle = "rgba(255,255,255,0.16)";
            for (let k = 0; k < 14; k++) { g.beginPath(); g.arc(-1.9 * m + R() * 0.6 * m, (R() - 0.5) * 0.5 * m, 0.06 * m + R() * 0.1 * m, 0, TAU); g.fill(); }
            g.fillStyle = "rgba(235,215,200,0.32)";
            g.beginPath(); g.ellipse(-0.55 * m, 0, 0.75 * m, 0.2 * m, 0, 0, TAU); g.fill();
            g.beginPath(); g.ellipse(-1.25 * m, -0.08 * m, 0.4 * m, 0.06 * m, 0.05, 0, TAU); g.ellipse(-1.25 * m, 0.08 * m, 0.4 * m, 0.06 * m, -0.05, 0, TAU); g.fill();
            g.fillStyle = "rgba(240,224,212,0.55)";
            g.beginPath(); g.ellipse(0.55 * m, phase * 0.18 * m, 0.45 * m, 0.06 * m, phase * 0.12, 0, TAU); g.fill();
            g.fillStyle = "rgba(255,255,255,0.55)";
            for (let k = 0; k < 10; k++) { g.beginPath(); g.arc((R() - 0.2) * 0.4 * m, (R() - 0.5) * 0.45 * m, 0.04 * m + R() * 0.07 * m, 0, TAU); g.fill(); }
            g.fillStyle = cap; g.beginPath(); g.ellipse(0.08 * m, 0, 0.13 * m, 0.11 * m, 0, 0, TAU); g.fill();
            g.strokeStyle = "rgba(255,255,255,0.3)"; g.lineWidth = 1;
            g.beginPath(); g.moveTo(-0.2 * m, -0.18 * m); g.lineTo(-2.2 * m, -0.55 * m); g.moveTo(-0.2 * m, 0.18 * m); g.lineTo(-2.2 * m, 0.55 * m); g.stroke();
            g.restore();
        }
        const sx = a.x + a.w * 0.58;
        swimmer(sx, laneY(4), "#f4f6f8", 1);
        swimmer(a.x + a.w * 0.9, laneY(6), "#22262b", -1);
        swimmer(a.x + a.w * 0.34, laneY(2), "#d84a4a", 1);

        // plots de départ numérotés
        for (let k = 1; k <= 10; k++) {
            const y = laneY(k), bw = 0.52 * m, bd = 0.62 * m, bx = wall - gut - bd - 0.1 * m;
            g.fillStyle = "rgba(0,0,0,0.26)"; g.beginPath(); g.roundRect(bx + 0.2 * m, y - bw / 2 + 0.25 * m, bd, bw, 3); g.fill();
            const bg2 = g.createLinearGradient(bx, 0, bx + bd, 0);
            bg2.addColorStop(0, "#d7dbe0"); bg2.addColorStop(1, "#f7f8fa");
            g.fillStyle = bg2; g.beginPath(); g.roundRect(bx, y - bw / 2, bd, bw, 3); g.fill();
            g.fillStyle = "rgba(60,64,70,0.75)"; g.fillRect(bx + bd - 0.12 * m, y - bw / 2, 0.12 * m, bw);
            g.fillStyle = "#2b2f35"; g.font = `600 ${Math.round(0.26 * m)}px Inter, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
            g.fillText(String(k), bx + bd * 0.42, y + 0.5);
        }

        const blockX = wall - gut - 0.62 * m * 0.6;
        return {
            mask: (mk) => mk.fillRect(0, 0, W, H), indoor: true,
            main: [sx + 0.1 * m, laneY(4) - 0.15 * m], a1: [blockX, laneY(4) - 0.3 * m], a2: [a.x + a.w * 0.78, laneY(2) + Lw / 2], scale: "2 m",
            focus: [sx - 0.5 * m, laneY(4)],
            highlight: (o, acc) => {
                o.save();
                const x1 = Math.min(W, a.x + a.w + 40);
                o.beginPath(); o.rect(wall, laneY(4) - Lw / 2, x1 - wall, Lw);
                o.fillStyle = rgb(acc, 0.1); o.fill();
                o.strokeStyle = rgb(acc, 0.85); o.lineWidth = 1.6; o.stroke();
                o.restore();
            },
        };
    }
    // =====================================================================
    // Escalade : mur de bloc en salle vu de face (topo du bloc du jour)
    // =====================================================================
    const HOLD_COLS = { violet: [150, 110, 220], jaune: [236, 196, 70], bleu: [70, 140, 220], rose: [232, 110, 160], vert: [90, 180, 120], noir: [36, 38, 42], blanc: [236, 238, 240], orange: [236, 136, 64] };
    function hold(g, x, y, r, col, seed, kind) {
        const pts = blob(x, y, r, kind === "sloper" ? 0.08 : 0.28, seed, 18, kind === "crimp" ? 0.45 : 0.8, seed);
        g.save(); g.translate(r * 0.16, r * 0.22); trace(g, pts); g.fillStyle = "rgba(0,0,0,0.38)"; g.fill(); g.restore();
        trace(g, pts);
        const hg = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r * 1.1);
        hg.addColorStop(0, rgb(mix(col, [255, 255, 255], 0.35))); hg.addColorStop(0.65, rgb(col)); hg.addColorStop(1, rgb(shade(col, 0.6)));
        g.fillStyle = hg; g.fill();
        g.fillStyle = "rgba(255,255,255,0.35)"; g.beginPath(); g.arc(x + r * 0.15, y + r * 0.2, Math.max(0.6, r * 0.09), 0, TAU); g.fill();
        return pts;
    }
    function volume(g, poly, base) {
        // facettes éclairées différemment autour d'un sommet
        const cx = poly.reduce((s2, p) => s2 + p[0], 0) / poly.length, cy = poly.reduce((s2, p) => s2 + p[1], 0) / poly.length;
        const apex = [cx - 4, cy - 6];
        g.save(); g.translate(6, 9); g.beginPath(); poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = "rgba(0,0,0,0.35)"; g.fill(); g.restore();
        poly.forEach((p, i) => {
            const q = poly[(i + 1) % poly.length];
            const nx = (p[1] + q[1]) / 2 - cy, ny = -((p[0] + q[0]) / 2 - cx);
            const lit = 0.65 + 0.35 * Math.max(-1, Math.min(1, (-nx - ny) / (Math.hypot(nx, ny) || 1)));
            g.beginPath(); g.moveTo(apex[0], apex[1]); g.lineTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.closePath();
            g.fillStyle = rgb(shade(base, lit)); g.fill();
            g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 1; g.stroke();
        });
    }

    function climbWall(g, c) {
        const { a, W, H } = c;
        const R = rand(83);
        const m = Math.max(22, Math.min(40, a.h / 11)); // px par mètre
        // panneaux de contreplaqué peints, inserts tous les 20 cm
        g.fillStyle = "#3a3e45"; g.fillRect(0, 0, W, H);
        g.beginPath(); g.rect(0, 0, W, H); grainFill(g, 0.6);
        const pw = 1.22 * m, ph = 2.44 * m;
        for (let x = 0; x < W; x += pw) for (let y = a.y - ph * 3; y < H; y += ph) {
            const t = R() * 0.08;
            g.fillStyle = `rgba(255,255,255,${0.02 + t * 0.4})`; g.fillRect(x, y, pw, ph);
            g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = 1; g.strokeRect(x, y, pw, ph);
        }
        g.fillStyle = "rgba(0,0,0,0.45)";
        for (let x = 0.1 * m; x < W; x += 0.2 * m) for (let y = 0.1 * m; y < H; y += 0.2 * m) { g.beginPath(); g.arc(x, y, 0.9, 0, TAU); g.fill(); }
        // dévers : le haut du mur est plus sombre, la lumière vient d'en bas
        const dv = g.createLinearGradient(0, a.y, 0, a.y + a.h);
        dv.addColorStop(0, "rgba(0,0,0,0.35)"); dv.addColorStop(0.7, "rgba(0,0,0,0)"); dv.addColorStop(1, "rgba(255,255,255,0.04)");
        g.fillStyle = dv; g.fillRect(0, 0, W, H);
        // volumes
        const V = (cx, cy, r, n, rot2) => Array.from({ length: n }, (_, i) => [cx + Math.cos(rot2 + (i / n) * TAU) * r, cy + Math.sin(rot2 + (i / n) * TAU) * r * 0.8]);
        volume(g, V(a.x + a.w * 0.62, a.y + a.h * 0.34, 1.3 * m, 3, -0.4), [150, 156, 166]);
        volume(g, V(a.x + a.w * 0.2, a.y + a.h * 0.6, 1.1 * m, 4, 0.3), [196, 120, 90]);
        volume(g, V(a.x + a.w * 0.86, a.y + a.h * 0.66, 1.2 * m, 5, 0.1), [120, 150, 140]);
        // prises de tous les circuits
        const cols = Object.entries(HOLD_COLS);
        for (let k2 = 0; k2 < Math.round((a.w * 1.3 * a.h) / (m * m * 2.4)); k2++) {
            const [, col] = cols[Math.floor(R() * cols.length)];
            if (col === HOLD_COLS.violet) continue;
            const x = a.x - 0.15 * a.w + R() * a.w * 1.3, y = a.y + R() * a.h * 0.95;
            g.save(); g.globalAlpha = 0.55 + R() * 0.25;
            hold(g, x, y, (0.09 + R() * 0.13) * m, mix(col, [70, 74, 82], 0.35), k2 + 3, R() < 0.3 ? "crimp" : R() < 0.5 ? "sloper" : "jug");
            g.restore();
        }
        // le bloc du jour : circuit violet, de bas en haut
        const path = [[0.16, 0.88], [0.24, 0.76], [0.36, 0.67], [0.33, 0.54], [0.47, 0.47], [0.56, 0.36], [0.68, 0.28], [0.74, 0.17]].map(([x, y]) => [a.x + a.w * x, a.y + a.h * y]);
        path.forEach(([x, y], i) => hold(g, x, y, (i === 0 || i === path.length - 1 ? 0.24 : 0.17 + R() * 0.08) * m, HOLD_COLS.violet, 200 + i, i % 3 === 1 ? "sloper" : "jug"));
        // tapis en bas
        const my = a.y + a.h * 0.97;
        g.fillStyle = "#1f2c3c"; g.fillRect(0, my, W, H - my);
        g.fillStyle = "rgba(255,255,255,0.06)"; for (let x = 0; x < W; x += 2 * m) g.fillRect(x, my, 2, H - my);
        g.fillStyle = "rgba(0,0,0,0.4)"; g.fillRect(0, my, W, 3);
        return {
            mask: (mk) => mk.fillRect(0, 0, W, H), indoor: true, scale: "1 m",
            labels: { main: "Bloc violet · 6c", a1: "Départ", a2: "Top" },
            main: [path[4][0], path[4][1] - 0.25 * m], a1: [path[0][0], path[0][1] - 0.3 * m], a2: [path[7][0], path[7][1] - 0.3 * m], focus: path[3],
            highlight: (o, acc) => {
                o.save();
                o.setLineDash([4, 6]); o.strokeStyle = rgb(acc, 0.75); o.lineWidth = 1.6; o.lineCap = "round";
                o.beginPath(); path.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y))); o.stroke(); o.setLineDash([]);
                path.forEach(([x, y], i) => {
                    o.beginPath(); o.arc(x, y, (i === 0 || i === path.length - 1 ? 0.42 : 0.34) * m, 0, TAU);
                    o.strokeStyle = rgb(acc, 0.95); o.lineWidth = i === 0 || i === path.length - 1 ? 2.6 : 1.8; o.stroke();
                });
                o.restore();
            },
        };
    }

    const climb = climbWall;

    global.AltarunScenery = { golf, tennis, swim, climb, KINDS: ["golf", "tennis", "swim", "climb"] };
})(window);
