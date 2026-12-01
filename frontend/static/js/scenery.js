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
    // Tennis : 6 courts (4 terre battue, 2 dur), club house, parking
    // =====================================================================
    function tennis(g, c) {
        const { a, sc } = c;
        const N = 6, cw = 18.3, ch = 36.6;
        const s = Math.min((a.w * 0.84) / (N * cw), (a.h * 0.6) / ch);
        const rot = -0.1;
        const C = [a.x + a.w * 0.5, a.y + a.h * 0.56];
        const W2 = toWorld(C[0], C[1], rot);
        const bw = N * cw * s, bh = ch * s;
        const lw = Math.max(1, s * 0.09);
        g.save(); g.translate(C[0], C[1]); g.rotate(rot);
        // dallage + ombre
        g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(-bw / 2 - 3 * s + 5, -bh / 2 - 3 * s + 6, bw + 6 * s, bh + 6 * s);
        g.fillStyle = rgb(sc.concrete); g.fillRect(-bw / 2 - 3 * s, -bh / 2 - 3 * s, bw + 6 * s, bh + 6 * s);
        g.beginPath(); g.rect(-bw / 2 - 3 * s, -bh / 2 - 3 * s, bw + 6 * s, bh + 6 * s); grainFill(g, 0.7);
        const cells = [];
        for (let i = 0; i < N; i++) {
            const x0 = -bw / 2 + i * cw * s, y0 = -bh / 2;
            const clay = i < 4;
            g.fillStyle = rgb(clay ? sc.clay : shade(sc.hard, 0.7)); g.fillRect(x0, y0, cw * s, bh);
            g.beginPath(); g.rect(x0, y0, cw * s, bh); grainFill(g, clay ? 1 : 0.5);
            const cx = x0 + (cw * s) / 2, cy = 0;
            const dw = 10.97 * s, dl = 23.77 * s, sw = 8.23 * s, sl = 6.4 * s;
            if (!clay) { g.fillStyle = rgb(sc.hard); g.fillRect(cx - dw / 2, cy - dl / 2, dw, dl); }
            else {
                // usure claire derrière les lignes de fond
                [-1, 1].forEach((k) => { const eg = g.createRadialGradient(cx, cy + k * (dl / 2 + 1.2 * s), 1, cx, cy + k * (dl / 2 + 1.2 * s), dw * 0.55); eg.addColorStop(0, "rgba(255,235,210,0.16)"); eg.addColorStop(1, "rgba(255,235,210,0)"); g.fillStyle = eg; g.fillRect(x0, y0, cw * s, bh); });
            }
            g.strokeStyle = "rgba(255,255,255,0.88)"; g.lineWidth = lw;
            g.strokeRect(cx - dw / 2, cy - dl / 2, dw, dl);
            g.beginPath();
            g.moveTo(cx - sw / 2, cy - dl / 2); g.lineTo(cx - sw / 2, cy + dl / 2);
            g.moveTo(cx + sw / 2, cy - dl / 2); g.lineTo(cx + sw / 2, cy + dl / 2);
            g.moveTo(cx - sw / 2, cy - sl); g.lineTo(cx + sw / 2, cy - sl);
            g.moveTo(cx - sw / 2, cy + sl); g.lineTo(cx + sw / 2, cy + sl);
            g.moveTo(cx, cy - sl); g.lineTo(cx, cy + sl);
            g.moveTo(cx, cy - dl / 2); g.lineTo(cx, cy - dl / 2 + 0.4 * s);
            g.moveTo(cx, cy + dl / 2); g.lineTo(cx, cy + dl / 2 - 0.4 * s);
            g.stroke();
            // filet et son ombre
            g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = s * 0.35; g.beginPath(); g.moveTo(cx - dw / 2 - 0.9 * s + 2, 3); g.lineTo(cx + dw / 2 + 0.9 * s + 2, 3); g.stroke();
            g.strokeStyle = "rgba(245,245,245,0.9)"; g.lineWidth = Math.max(1.2, s * 0.14); g.beginPath(); g.moveTo(cx - dw / 2 - 0.9 * s, 0); g.lineTo(cx + dw / 2 + 0.9 * s, 0); g.stroke();
            cells.push({ x0, y0, cx, cy });
        }
        // grillages entre les courts
        g.strokeStyle = "rgba(15,18,20,0.55)"; g.lineWidth = 1.2;
        for (let i = 0; i <= N; i++) { const x = -bw / 2 + i * cw * s; g.beginPath(); g.moveTo(x, -bh / 2); g.lineTo(x, bh / 2); g.stroke(); }
        g.strokeRect(-bw / 2, -bh / 2, bw, bh);
        // joueurs sur le court 3
        const p3 = cells[2];
        [[-2.2, -9.5], [1.6, 10.4]].forEach(([dx, dy]) => {
            g.fillStyle = "rgba(0,0,0,0.35)"; g.beginPath(); g.arc(p3.cx + dx * s + 2, dy * s + 2, s * 0.55, 0, TAU); g.fill();
            g.fillStyle = "#fff"; g.beginPath(); g.arc(p3.cx + dx * s, dy * s, s * 0.5, 0, TAU); g.fill();
        });
        // club house
        const hw = 46 * s, hh = 15 * s, hx = -bw / 2 + 8 * s, hy = -bh / 2 - 3 * s - 9 * s - hh;
        g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(hx + 6, hy + 7, hw, hh);
        g.fillStyle = rgb(shade(sc.concrete, 0.82)); g.fillRect(hx - 4 * s, hy + hh, hw + 8 * s, 6 * s); // terrasse
        g.fillStyle = rgb(mix(sc.roof, [255, 255, 255], 0.12)); g.fillRect(hx, hy, hw, hh / 2);
        g.fillStyle = rgb(shade(sc.roof, 0.72)); g.fillRect(hx, hy + hh / 2, hw, hh / 2);
        g.strokeStyle = "rgba(255,255,255,0.18)"; g.lineWidth = 1; g.beginPath(); g.moveTo(hx, hy + hh / 2); g.lineTo(hx + hw, hy + hh / 2); g.stroke();
        // parking
        const py = bh / 2 + 3 * s + 6 * s, pw = 64 * s;
        g.fillStyle = rgb(shade(sc.concrete, 0.55)); g.fillRect(-bw / 2 + 4 * s, py, pw, 12 * s);
        const R = rand(17);
        const carCols = [[200, 204, 210], [40, 44, 50], [150, 154, 160], [120, 40, 40], [220, 222, 224], [60, 80, 110]];
        for (let k = 0; k < 13; k++) {
            const x = -bw / 2 + 5 * s + k * 4.8 * s;
            g.strokeStyle = "rgba(255,255,255,0.25)"; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, py); g.lineTo(x, py + 5 * s); g.stroke();
            if (R() < 0.6) { const col = carCols[Math.floor(R() * carCols.length)]; g.fillStyle = rgb(col); g.beginPath(); g.roundRect(x + 0.7 * s, py + 0.5 * s, 3.4 * s, 4.4 * s, s * 0.8); g.fill(); g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x + 1.1 * s, py + 1.6 * s, 2.6 * s, 1.2 * s); }
        }
        g.restore();
        const corners = (cell) => [[cell.x0, cell.y0], [cell.x0 + cw * s, cell.y0], [cell.x0 + cw * s, cell.y0 + bh], [cell.x0, cell.y0 + bh]].map(([x, y]) => W2(x, y));
        const hl = corners(cells[2]);
        return {
            mask: (m) => {
                m.save(); m.translate(C[0], C[1]); m.rotate(rot);
                m.fillRect(-bw / 2 - 12 * s, hy - 6 * s, bw + 24 * s, bh / 2 + 3 * s - hy + 6 * s + 6 * s + 22 * s);
                m.restore();
            },
            main: W2(cells[2].cx, -bh / 2), a1: W2(cells[0].cx, -bh * 0.18), a2: W2(hx + hw / 2, hy), scale: "20 m",
            focus: W2(cells[2].cx, 0),
            highlight: (o, acc) => {
                o.save(); o.beginPath(); hl.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y))); o.closePath();
                o.fillStyle = rgb(acc, 0.14); o.fill(); o.strokeStyle = rgb(acc, 0.9); o.lineWidth = 2; o.stroke(); o.restore();
            },
        };
    }

    // =====================================================================
    // Natation : bassin de 50 m (10 lignes), plage, bassin d'apprentissage
    // =====================================================================
    function swim(g, c) {
        const { a, sc } = c;
        const s = Math.min((a.w * 0.86) / 90, (a.h * 0.6) / 25);
        const rot = 0.04;
        // centre du grand bassin, décalé pour que la plage et le petit bassin restent dans la zone
        const C = [a.x + a.w * 0.5 - 13 * s, a.y + a.h * 0.56];
        const W2 = toWorld(C[0], C[1], rot);
        const L = 50 * s, Wd = 25 * s, m = 6 * s;
        g.save(); g.translate(C[0], C[1]); g.rotate(rot);
        // plage + bassin d'apprentissage
        const deck = () => { g.beginPath(); g.roundRect(-L / 2 - m, -Wd / 2 - m * 1.6, L + 2 * m + 26 * s, Wd + m * 2.6, 3 * s); };
        dropShadow(g, deck, 5, 6, 0.25);
        deck(); g.fillStyle = rgb(sc.concrete); g.fill(); grainFill(g, 0.8);
        g.save(); deck(); g.clip(); g.strokeStyle = "rgba(0,0,0,0.05)"; g.lineWidth = 1;
        for (let x = -L / 2 - m; x < L / 2 + 30 * s; x += 2 * s) { g.beginPath(); g.moveTo(x, -Wd); g.lineTo(x, Wd); g.stroke(); }
        g.restore();
        const water = (x, y, w, h) => {
            g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(x - 0.35 * s, y - 0.35 * s, w + 0.7 * s, h + 0.7 * s);
            const wg = g.createLinearGradient(x, y, x, y + h);
            wg.addColorStop(0, rgb(sc.waterHi)); wg.addColorStop(0.5, rgb(mix(sc.water, sc.waterHi, 0.35))); wg.addColorStop(1, rgb(sc.waterHi));
            g.fillStyle = wg; g.fillRect(x, y, w, h);
            // reflets (caustiques)
            g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
            g.strokeStyle = "rgba(255,255,255,0.10)"; g.lineWidth = 1;
            const R = rand(Math.round(x * 7 + y));
            for (let k = 0; k < (w * h) / 260; k++) {
                const px = x + R() * w, py = y + R() * h, r = 3 + R() * 6;
                g.beginPath(); g.ellipse(px, py, r, r * 0.55, R() * 3, 0, Math.PI * (1 + R())); g.stroke();
            }
            g.restore();
        };
        water(-L / 2, -Wd / 2, L, Wd);
        water(L / 2 + m + 3 * s, -Wd / 2 + 2 * s, 16 * s, 10 * s);
        // lignes de fond et lignes d'eau
        const lane = 2.5 * s;
        for (let i = 0; i < 10; i++) {
            const y = -Wd / 2 + lane * (i + 0.5);
            g.strokeStyle = "rgba(8,28,56,0.45)"; g.lineWidth = 0.25 * s;
            g.beginPath(); g.moveTo(-L / 2 + 2 * s, y); g.lineTo(L / 2 - 2 * s, y); g.stroke();
            g.beginPath(); g.moveTo(-L / 2 + 2 * s, y - 0.5 * s); g.lineTo(-L / 2 + 2 * s, y + 0.5 * s); g.moveTo(L / 2 - 2 * s, y - 0.5 * s); g.lineTo(L / 2 - 2 * s, y + 0.5 * s); g.stroke();
        }
        for (let k = 1; k < 10; k++) {
            const y = -Wd / 2 + lane * k;
            const seg = 0.5 * s;
            for (let x = -L / 2; x < L / 2; x += seg) {
                const end = x < -L / 2 + 5 * s || x > L / 2 - 5 * s;
                g.fillStyle = end ? "rgba(214,80,80,0.75)" : Math.floor((x + L) / seg) % 2 ? "rgba(255,255,255,0.6)" : "rgba(60,120,200,0.6)";
                g.fillRect(x, y - 0.09 * s, seg * 0.9, 0.18 * s);
            }
        }
        // plots de départ
        for (let i = 0; i < 10; i++) { const y = -Wd / 2 + lane * (i + 0.5); g.fillStyle = "rgba(255,255,255,0.92)"; g.fillRect(-L / 2 - 1.1 * s, y - 0.5 * s, 0.9 * s, 1 * s); }
        // nageurs (ligne 4 : la tienne) et transats
        const swimmer = (x, i) => {
            const y = -Wd / 2 + lane * (i + 0.5);
            g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 1;
            g.beginPath(); g.moveTo(x - 0.3 * s, y); g.lineTo(x - 3 * s, y - 0.8 * s); g.moveTo(x - 0.3 * s, y); g.lineTo(x - 3 * s, y + 0.8 * s); g.stroke();
            g.fillStyle = "rgba(255,255,255,0.95)"; g.beginPath(); g.ellipse(x, y, 0.45 * s, 0.32 * s, 0, 0, TAU); g.fill();
        };
        swimmer(8 * s, 3); swimmer(-12 * s, 5); swimmer(15 * s, 7);
        for (let k = 0; k < 9; k++) {
            const x = -L / 2 + 3 * s + k * 5 * s, y = -Wd / 2 - m * 1.3;
            g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(x + 1, y + 1, 1.4 * s, 3.6 * s);
            g.fillStyle = "rgba(250,250,250,0.85)"; g.fillRect(x, y, 1.4 * s, 3.6 * s);
        }
        g.restore();
        const y4 = -Wd / 2 + lane * 3;
        const hl = [[-L / 2, y4], [L / 2, y4], [L / 2, y4 + lane], [-L / 2, y4 + lane]].map(([x, y]) => W2(x, y));
        return {
            mask: (mk) => { mk.save(); mk.translate(C[0], C[1]); mk.rotate(rot); mk.beginPath(); mk.roundRect(-L / 2 - m - 14 * s, -Wd / 2 - m * 1.6 - 10 * s, L + 2 * m + 54 * s, Wd + m * 2.6 + 20 * s, 4 * s); mk.fill(); mk.restore(); },
            main: W2(8 * s, y4 + lane / 2), a1: W2(-L * 0.3, -Wd / 2), a2: W2(L / 2 + m + 11 * s, -Wd / 2 + 2 * s), scale: "20 m",
            focus: W2(0, y4),
            highlight: (o, acc) => {
                o.save(); o.beginPath(); hl.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y))); o.closePath();
                o.fillStyle = rgb(acc, 0.16); o.fill(); o.strokeStyle = rgb(acc, 0.9); o.lineWidth = 1.8; o.stroke(); o.restore();
            },
        };
    }

    // =====================================================================
    // Bloc : clairière sableuse et blocs de grès en forêt
    // =====================================================================
    function climb(g, c) {
        const { a, sc } = c;
        const C = [a.x + a.w * 0.48, a.y + a.h * 0.55];
        const rc = Math.min(a.w, a.h) * 0.44;
        // clairière de sable, bords fondus
        const clearing = blob(C[0], C[1], rc, 0.1, 23, 72, 0.74, 0.2);
        g.save(); trace(g, clearing); g.clip();
        const cg = g.createRadialGradient(C[0], C[1], rc * 0.2, C[0], C[1], rc * 1.1);
        cg.addColorStop(0, rgb(sc.sand, 0.92)); cg.addColorStop(1, rgb(mix(sc.sand, sc.grass, 0.5), 0.6));
        g.fillStyle = cg; g.fillRect(C[0] - rc * 1.3, C[1] - rc * 1.3, rc * 2.6, rc * 2.6);
        g.beginPath(); g.rect(C[0] - rc * 1.3, C[1] - rc * 1.3, rc * 2.6, rc * 2.6); grainFill(g, 1);
        g.restore();
        // sentiers
        const trails = [
            [[C[0] - rc * 2, C[1] + rc * 0.9], [C[0] - rc * 0.8, C[1] + rc * 0.5], [C[0], C[1] + rc * 0.1], [C[0] + rc * 0.9, C[1] - rc * 0.4], [C[0] + rc * 2.2, C[1] - rc * 0.6]],
            [[C[0] - rc * 0.2, C[1] - rc * 1.8], [C[0] - rc * 0.1, C[1] - rc * 0.6], [C[0] + rc * 0.2, C[1] + rc * 0.4], [C[0] + rc * 0.1, C[1] + rc * 1.8]],
        ];
        trails.forEach((t) => { trace(g, t, false); g.lineCap = "round"; g.strokeStyle = rgb(mix(sc.sand, [255, 255, 255], 0.08), 0.75); g.lineWidth = 7; g.stroke(); });
        // blocs de grès
        const R = rand(31);
        const rocks = [];
        const main = { x: C[0] - rc * 0.12, y: C[1] + rc * 0.02, r: Math.max(34, rc * 0.24) };
        rocks.push(main);
        for (let k = 0; k < 40 && rocks.length < 16; k++) {
            const ang = R() * TAU, d = rc * (0.28 + R() * 0.6);
            const x = C[0] + Math.cos(ang) * d, y = C[1] + Math.sin(ang) * d * 0.74;
            const r = 12 + R() * Math.min(30, rc * 0.15);
            if (rocks.some((q) => Math.hypot(q.x - x, q.y - y) < q.r + r + 6)) continue;
            rocks.push({ x, y, r });
        }
        rocks.forEach((rk, i) => {
            rk.pts = blob(rk.x, rk.y, rk.r, 0.09, 40 + i * 7, 40, 0.8, R() * 3);
            dropShadow(g, () => trace(g, rk.pts), rk.r * 0.18, rk.r * 0.22, 0.38);
            trace(g, rk.pts);
            const rg2 = g.createRadialGradient(rk.x - rk.r * 0.35, rk.y - rk.r * 0.4, 1, rk.x, rk.y, rk.r * 1.15);
            rg2.addColorStop(0, rgb(mix(sc.rock, [255, 255, 255], 0.22))); rg2.addColorStop(0.6, rgb(sc.rock)); rg2.addColorStop(1, rgb(shade(sc.rock, 0.62)));
            g.fillStyle = rg2; g.fill(); grainFill(g, 0.8);
            // fissures et lichen
            g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 0.8;
            g.beginPath(); g.moveTo(rk.x - rk.r * 0.5, rk.y - rk.r * 0.1); g.quadraticCurveTo(rk.x, rk.y + rk.r * 0.2, rk.x + rk.r * 0.4, rk.y - rk.r * 0.3); g.stroke();
            g.fillStyle = "rgba(120,140,90,0.25)";
            for (let q = 0; q < 3; q++) { g.beginPath(); g.arc(rk.x + (R() - 0.5) * rk.r, rk.y + (R() - 0.2) * rk.r * 0.6, 1 + R() * 2.4, 0, TAU); g.fill(); }
        });
        // magnésie sur le bloc principal
        g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 1.2; g.lineCap = "round";
        [[-0.3, -0.2], [-0.05, -0.35], [0.2, -0.15], [0.32, 0.12]].forEach(([dx, dy]) => { g.beginPath(); g.moveTo(main.x + dx * main.r, main.y + dy * main.r); g.lineTo(main.x + dx * main.r + 2, main.y + dy * main.r + 3); g.stroke(); });
        const others = rocks.slice(1).sort((p, q) => q.r - p.r);
        return {
            mask: (m) => { trace(m, clearing); m.fill(); trails.forEach((t) => { trace(m, t, false); m.lineWidth = 16; m.stroke(); }); },
            main: [main.x, main.y - main.r * 0.7], a1: others[0] ? [others[0].x, others[0].y - others[0].r * 0.6] : C, a2: others[1] ? [others[1].x, others[1].y - others[1].r * 0.6] : C, scale: "20 m",
            focus: [main.x, main.y],
            highlight: (o, acc) => {
                o.save(); trace(o, main.pts); o.strokeStyle = rgb(acc, 0.95); o.lineWidth = 2; o.stroke(); o.fillStyle = rgb(acc, 0.12); o.fill();
                [main.r + 14, main.r + 28].forEach((r, i) => { o.beginPath(); o.arc(main.x, main.y, r, 0, TAU); o.strokeStyle = `rgba(255,255,255,${0.3 - i * 0.1})`; o.lineWidth = 1; o.stroke(); });
                o.restore();
            },
        };
    }

    global.AltarunScenery = { golf, tennis, swim, climb, KINDS: ["golf", "tennis", "swim", "climb"] };
})(window);
