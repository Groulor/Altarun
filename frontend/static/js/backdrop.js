/* ==========================================================================
   Altarun : fond « vue aérienne »
   --------------------------------------------------------------------------
   Relief procédural ombré (bruit fractal + éclairage nord-ouest) avec
   couvert forestier, lac et chemins, rendu une fois puis recoloré selon le
   thème. Par-dessus : le tracé GPS de la dernière sortie longue (ou le lieu
   de pratique pour les autres sports) et des étiquettes façon carte.
   Tout est dessiné dans l'élément hôte (#app), en coordonnées de cet élément.
   ========================================================================== */
(function (global) {
    "use strict";

    const SCALE = 0.5; // le relief est calculé en demi-résolution puis lissé
    let host, terrainCv, overlayCv, pinsLayer;
    let field = null;            // { w, h, shade, forest, tree, water, contour }
    let theme = null;            // palette du thème courant
    let scene = { route: null, venue: null, kind: "trail" };
    let sceneGeo = null, paintedKey = null;
    const paintCache = new Map(); // décors déjà peints (changement de sport instantané)
    let area = null;
    let lastPts = null, lastFocus = null;
    const seed = 11;

    // ---------------------------------------------------------------- bruit
    function hash(x, y) {
        let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }
    function vnoise(x, y) {
        const xi = Math.floor(x), yi = Math.floor(y);
        const xf = x - xi, yf = y - yi;
        const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
        const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    function fbm(x, y, oct) {
        let s = 0, amp = 0.5, f = 1, norm = 0;
        for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.03; }
        return s / norm;
    }
    const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

    /** Calcule les canaux du relief pour une surface w × h (px logiques). */
    function buildField(W, H) {
        const w = Math.ceil(W * SCALE), h = Math.ceil(H * SCALE);
        const n = w * h;
        const height = new Float32Array(n), forest = new Float32Array(n), tree = new Float32Array(n);
        const k = 1 / 520; // taille des reliefs : ~520 px logiques
        for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
                const x = (i / SCALE) * k, y = (j / SCALE) * k;
                // déformation de domaine : formes organiques
                const qx = fbm(x + 1.7, y + 9.2, 3), qy = fbm(x + 8.3, y + 2.8, 3);
                const e = fbm(x + 0.7 * qx, y + 0.7 * qy, 6);
                const ridge = 1 - Math.abs(2 * fbm(x * 1.9 + 4.1, y * 1.9 + 1.3, 4) - 1);
                const idx = j * w + i;
                height[idx] = e * 0.78 + ridge * ridge * 0.22;
                forest[idx] = smooth(0.42, 0.6, fbm(x * 1.4 + 20, y * 1.4 + 3, 3) + (e - 0.5) * 0.25);
                // grain du sol (texture fine, façon photo aérienne)
                tree[idx] = vnoise(i * 0.9 + 100, j * 0.9) * 0.6 + vnoise(i * 0.31, j * 0.31 + 50) * 0.4;
            }
        }
        // ombrage (lumière nord-ouest) + lac + courbes de niveau
        const shade = new Float32Array(n), water = new Float32Array(n), contour = new Float32Array(n);
        const L = [-0.62, -0.62, 0.48];
        for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
                const idx = j * w + i;
                const hx = height[j * w + Math.min(w - 1, i + 1)] - height[j * w + Math.max(0, i - 1)];
                const hy = height[Math.min(h - 1, j + 1) * w + i] - height[Math.max(0, j - 1) * w + i];
                const nx = -hx * 26, ny = -hy * 26, nz = 1;
                const len = Math.hypot(nx, ny, nz);
                shade[idx] = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / len);
                water[idx] = smooth(0.34, 0.31, height[idx]);
                const c = (height[idx] * 22) % 1;
                contour[idx] = c < 0.06 ? 1 : 0;
            }
        }
        return { W, H, w, h, height, shade, forest, tree, water, contour };
    }

    // ---------------------------------------------------------------- couleurs
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

    const SC = () => global.AltarunScenery;
    function sceneKind() { return SC() && SC().KINDS.includes(scene.kind) ? scene.kind : "trail"; }
    function paintKey() {
        const a = currentArea();
        return [sceneKind(), theme && theme.label, field.W, field.H, Math.round(a.x), Math.round(a.y), Math.round(a.w), Math.round(a.h)].join("|");
    }
    /** Repeint le fond seulement si le décor, l'ambiance, la taille ou la zone ont changé. */
    function ensurePainted() {
        if (!field || !theme) return;
        const key = paintKey();
        if (key === paintedKey) return;
        const hit = paintCache.get(key);
        if (hit) {
            terrainCv.width = hit.cv.width; terrainCv.height = hit.cv.height;
            terrainCv.style.width = field.W + "px"; terrainCv.style.height = field.H + "px";
            terrainCv.getContext("2d").drawImage(hit.cv, 0, 0);
            sceneGeo = hit.geo; paintedKey = key;
            return;
        }
        paintTerrain();
        paintedKey = key;
        const copy = document.createElement("canvas");
        copy.width = terrainCv.width; copy.height = terrainCv.height;
        copy.getContext("2d").drawImage(terrainCv, 0, 0);
        paintCache.set(key, { cv: copy, geo: sceneGeo });
        if (paintCache.size > 10) paintCache.delete(paintCache.keys().next().value);
    }

    function paintTerrain() {
        if (!field || !theme) return;
        const kind = sceneKind();
        if (kind !== "trail") return paintScenery(kind);
        sceneGeo = null;
        const { w, h, shade, forest, tree, water, contour, height } = field;
        const T = theme.terrain;
        const off = document.createElement("canvas");
        off.width = w; off.height = h;
        const ctx = off.getContext("2d");
        const img = ctx.createImageData(w, h);
        const d = img.data;
        for (let idx = 0; idx < w * h; idx++) {
            const s = shade[idx];
            // sol : de l'ombre à la lumière
            let c = mix(T.low, T.high, Math.pow(s, 1.35));
            c = mix(c, T.peak, smooth(0.6, 0.85, height[idx]) * 0.35);
            // grain + sous-bois plus sombre sous le couvert forestier
            c = mix(c, T.low, (tree[idx] - 0.5) * 0.18);
            const f = forest[idx];
            if (f > 0.01) c = mix(c, mix(T.under, T.low, s * 0.6), f * 0.85);
            // lac
            const wv = water[idx];
            if (wv > 0) c = mix(c, mix(T.water, T.waterHi, s * 0.5), wv);
            // courbes de niveau, à peine visibles
            if (contour[idx] && wv < 0.5) c = mix(c, T.high, 0.08);
            const o = idx * 4;
            d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const W = field.W, H = field.H;
        const dpr = Math.min(2, global.devicePixelRatio || 1);
        terrainCv.width = W * dpr; terrainCv.height = H * dpr;
        terrainCv.style.width = W + "px"; terrainCv.style.height = H + "px";
        const g = terrainCv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
        g.drawImage(off, 0, 0, W, H);
        const mask = pathMask(W, H);
        drawTrees(g, W, H, mask);
        drawPaths(g, W, H);
    }

    /** Décor d'un sport (golf, tennis, piscine, bloc) : pelouse ombrée, décor, arbres autour. */
    function paintScenery(kind) {
        const { w, h, shade, tree } = field;
        const sc = theme.scenery;
        const lo = sc.grass.map((x) => x * 0.72), hi = sc.grassHi;
        const off = document.createElement("canvas");
        off.width = w; off.height = h;
        const ctx = off.getContext("2d");
        const img = ctx.createImageData(w, h);
        const d = img.data;
        for (let idx = 0; idx < w * h; idx++) {
            let c = mix(lo, hi, Math.pow(shade[idx], 1.3));
            c = mix(c, lo, (tree[idx] - 0.5) * 0.3);
            const o = idx * 4;
            d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const W = field.W, H = field.H;
        const dpr = Math.min(2, global.devicePixelRatio || 1);
        terrainCv.width = W * dpr; terrainCv.height = H * dpr;
        terrainCv.style.width = W + "px"; terrainCv.style.height = H + "px";
        const g = terrainCv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
        g.drawImage(off, 0, 0, W, H);
        g.save();
        sceneGeo = SC()[kind](g, { a: currentArea(), sc, W, H, theme });
        g.restore();
        // arbres partout sauf sur le décor
        const mcv = document.createElement("canvas");
        mcv.width = Math.ceil(W / 2); mcv.height = Math.ceil(H / 2);
        const m = mcv.getContext("2d");
        m.scale(0.5, 0.5); m.fillStyle = "#000"; m.strokeStyle = "#000";
        sceneGeo.mask(m);
        drawTrees(g, W, H, m.getImageData(0, 0, mcv.width, mcv.height));
        if (sceneGeo.post) sceneGeo.post(g);
    }

    /** Sprites d'arbres vus du ciel (couronne éclairée au nord-ouest, ombre portée au sud-est). */
    function treeSprites() {
        const T = theme.terrain;
        const out = [];
        const rgba = (c, a) => `rgba(${c.map(Math.round).join(",")},${a})`;
        const tones = T.crowns || [T.crown, T.crown2 || T.crown];
        const n = tones.length * 4;
        for (let v = 0; v < n; v++) {
            const tone = tones[v % tones.length];
            const r = 4.6 + (Math.floor(v / tones.length) % 4) * 1.5, size = Math.ceil(r * 2 + 8);
            const cv = document.createElement("canvas");
            cv.width = cv.height = size * 2;
            const g = cv.getContext("2d");
            g.scale(2, 2);
            const c = size / 2;
            // ombre portée
            const sh = g.createRadialGradient(c + r * 0.45, c + r * 0.45, 0, c + r * 0.45, c + r * 0.45, r * 1.15);
            sh.addColorStop(0, rgba(T.under, 0.75)); sh.addColorStop(1, rgba(T.under, 0));
            g.fillStyle = sh; g.beginPath(); g.arc(c + r * 0.45, c + r * 0.45, r * 1.15, 0, Math.PI * 2); g.fill();
            // couronne
            const spikes = T.spiky ? 9 + (v % 3) : 0;
            g.beginPath();
            if (spikes) {
                for (let k = 0; k <= spikes * 2; k++) {
                    const a = (k / (spikes * 2)) * Math.PI * 2 + v;
                    const rr = k % 2 ? r * 0.55 : r;
                    g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
                }
            } else {
                for (let k = 0; k <= 14; k++) {
                    const a = (k / 14) * Math.PI * 2;
                    const rr = r * (0.86 + 0.14 * Math.sin(a * 5 + v));
                    g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
                }
            }
            g.closePath();
            const cg = g.createRadialGradient(c - r * 0.35, c - r * 0.35, 0, c, c, r);
            cg.addColorStop(0, rgba(mix(tone, T.frost, T.spiky ? 0.25 : T.frostAmount), 1));
            cg.addColorStop(0.6, rgba(tone, 1));
            cg.addColorStop(1, rgba(mix(tone, T.under, 0.75), 1));
            g.fillStyle = cg; g.fill();
            if (T.spiky) {
                // givre sur les branches
                g.lineCap = "round";
                for (let k = 0; k < spikes; k++) {
                    const a = (k / spikes) * Math.PI * 2 + v;
                    const lit = 0.55 + 0.45 * Math.max(0, -Math.cos(a - Math.PI / 4)); // côté nord-ouest plus enneigé
                    g.strokeStyle = rgba(T.frost, lit * T.frostAmount); g.lineWidth = 1.05;
                    g.beginPath(); g.moveTo(c + Math.cos(a) * r * 0.3, c + Math.sin(a) * r * 0.3); g.lineTo(c + Math.cos(a) * r * 0.98, c + Math.sin(a) * r * 0.98); g.stroke();
                }
            }
            out.push({ cv, size, r });
        }
        return out;
    }

    /** Couvert forestier : arbres semés sur une grille perturbée, densité = masque forêt. */
    function drawTrees(g, W, H, mask) {
        const sprites = treeSprites();
        const r = rand(seed + 3);
        const step = theme.terrain.treeStep || 9;
        const mw = mask.width, md = mask.data;
        for (let y = -step; y < H + step; y += step * 0.86) {
            for (let x = -step; x < W + step; x += step) {
                const px = x + (r() - 0.5) * step * 0.9, py = y + (r() - 0.5) * step * 0.9;
                const i = Math.max(0, Math.min(field.w - 1, Math.round(px * SCALE)));
                const j = Math.max(0, Math.min(field.h - 1, Math.round(py * SCALE)));
                const idx = j * field.w + i;
                const f = field.forest[idx] * (1 - field.water[idx]);
                if (r() > f * 1.05) continue;
                const mi = (Math.max(0, Math.min(mask.height - 1, Math.round(py / 2))) * mw + Math.max(0, Math.min(mw - 1, Math.round(px / 2)))) * 4 + 3;
                if (md[mi] > 40) continue; // pas d'arbre sur les chemins
                const sp = sprites[Math.floor(r() * sprites.length)] || sprites[0];
                if (f < 0.5 && sp.r > 8 && r() < 0.6) continue; // lisières plus clairsemées
                const light = 0.75 + field.shade[idx] * 0.4;
                g.globalAlpha = Math.min(1, light);
                g.drawImage(sp.cv, px - sp.size / 2, py - sp.size / 2, sp.size, sp.size);
            }
        }
        g.globalAlpha = 1;
    }

    const PATHS = [
            [[-0.05, 0.62], [0.22, 0.5], [0.42, 0.66], [0.66, 0.46], [1.05, 0.52]],
            [[0.36, -0.05], [0.4, 0.2], [0.5, 0.38], [0.46, 0.62], [0.58, 1.05]],
            [[0.7, -0.05], [0.78, 0.22], [0.9, 0.3], [1.05, 0.28]],
    ];
    function tracePath(g, pts) {
        g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
            const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
            g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
        }
        const last = pts[pts.length - 1]; g.lineTo(last[0], last[1]);
    }
    /** Masque des chemins (demi-résolution) pour ne pas planter d'arbres dessus. */
    function pathMask(W, H) {
        const cv = document.createElement("canvas");
        cv.width = Math.ceil(W / 2); cv.height = Math.ceil(H / 2);
        const g = cv.getContext("2d");
        g.scale(0.5, 0.5); g.lineCap = "round"; g.lineWidth = 18; g.strokeStyle = "#000";
        PATHS.forEach((p) => { tracePath(g, p.map(([x, y]) => [x * W, y * H])); g.stroke(); });
        return g.getImageData(0, 0, cv.width, cv.height);
    }
    /** Chemins forestiers (courbes claires, légèrement bordées). */
    function drawPaths(g, W, H) {
        const T = theme.terrain;
        PATHS.forEach((p, k) => {
            const pts = p.map(([x, y]) => [x * W, y * H]);
            const trace = () => tracePath(g, pts);
            g.lineCap = "round"; g.lineJoin = "round";
            trace(); g.strokeStyle = `rgba(${T.under.join(",")},0.55)`; g.lineWidth = k === 0 ? 9 : 6; g.stroke();
            trace(); g.strokeStyle = `rgba(${T.path.join(",")},${k === 0 ? 0.5 : 0.36})`; g.lineWidth = k === 0 ? 5 : 3; g.stroke();
        });
    }

    // ---------------------------------------------------------------- tracé
    function rand(s) { return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }
    function currentArea() {
        const a = area && area();
        return a || { x: field.W * 0.3, y: field.H * 0.25, w: field.W * 0.35, h: field.H * 0.35 };
    }
    function routePoints() {
        const r = rand(seed + 7);
        const a = currentArea();
        const cx = a.x + a.w * 0.46, cy = a.y + a.h * 0.52;
        const rx = Math.min(a.w * 0.34, 290), ry = Math.min(a.h * 0.32, 150);
        const n = 260, pts = [];
        const k = Array.from({ length: 4 }, () => [r() * 0.15, r() * 6.28]);
        for (let t = 0; t <= n; t++) {
            const ang = (t / n) * Math.PI * 2 - 2.4;
            let m = 1;
            k.forEach(([amp, ph], i) => (m += amp * Math.sin(ang * (i + 2) + ph)));
            pts.push([cx + Math.cos(ang) * rx * m, cy + Math.sin(ang) * ry * m * 1.08]);
        }
        return pts;
    }

    function drawOverlay() {
        if (!field) return;
        const W = field.W, H = field.H;
        const dpr = Math.min(2, global.devicePixelRatio || 1);
        overlayCv.width = W * dpr; overlayCv.height = H * dpr;
        overlayCv.style.width = W + "px"; overlayCv.style.height = H + "px";
        const g = overlayCv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, W, H);
        pinsLayer.replaceChildren();
        lastPts = null; lastFocus = null;
        const acc = hexToRgb(theme ? theme.accent : "#a8d5ff");
        if (scene.route) {
            const pts = routePoints();
            lastPts = pts;
            const path = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
            g.lineJoin = "round"; g.lineCap = "round";
            path(); g.strokeStyle = "rgba(6,9,12,0.45)"; g.lineWidth = 6; g.stroke();
            g.save(); g.shadowColor = `rgba(${acc.join(",")},0.35)`; g.shadowBlur = 8;
            path(); g.strokeStyle = `rgba(${acc.join(",")},0.95)`; g.lineWidth = 2.6; g.stroke();
            g.restore();
            const marks = [
                { at: 0, label: scene.route.name, sub: scene.route.distance, strong: true },
                { at: 0.3, label: "km 10", sub: scene.route.pace10 },
                { at: 0.62, label: "Côte", sub: scene.route.climb },
            ];
            marks.forEach((m) => {
                const [x, y] = pts[Math.round(m.at * (pts.length - 1))];
                addPin(x, y, m);
                if (m.strong) lastFocus = { x, y };
            });
        } else if (sceneGeo && scene.venue) {
            const G = sceneGeo, v = scene.venue, o = v.others || [], L = G.labels || {};
            G.highlight(g, acc);
            if (o[0]) addPin(G.a1[0], G.a1[1], L.a1 ? { label: L.a1 } : o[0]);
            if (o[1]) addPin(G.a2[0], G.a2[1], L.a2 ? { label: L.a2 } : o[1]);
            (G.extraPins || []).forEach((p) => addPin(p.x, p.y, p));
            addPin(G.main[0], G.main[1], L.main ? { label: L.main.split(" · ")[0], sub: L.main.split(" · ")[1], strong: true } : { label: v.name, sub: v.sub, strong: true });
            lastFocus = { x: G.focus[0], y: G.focus[1] };
        } else if (scene.venue) {
            const a = currentArea();
            const x = a.x + a.w * 0.42, y = a.y + a.h * 0.56;
            // zone mise en avant + cercles concentriques
            g.save();
            g.beginPath(); g.ellipse(x, y, Math.min(140, a.w * 0.2), Math.min(92, a.h * 0.2), -0.25, 0, Math.PI * 2);
            g.fillStyle = `rgba(${acc.join(",")},0.14)`; g.fill();
            g.strokeStyle = `rgba(${acc.join(",")},0.75)`; g.lineWidth = 1.6; g.stroke();
            g.restore();
            [26, 44].forEach((rr, i) => { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.strokeStyle = `rgba(255,255,255,${0.32 - i * 0.12})`; g.lineWidth = 1; g.stroke(); });
            addPin(x, y, { label: scene.venue.name, sub: scene.venue.sub, strong: true });
            lastFocus = { x, y };
            (scene.venue.others || []).forEach((o, i) => {
                const px = a.x + a.w * [0.2, 0.8, 0.64][i % 3], py = a.y + a.h * [0.2, 0.16, 0.9][i % 3];
                addPin(px, py, o);
            });
        }
        // échelle
        if (scene.route || scene.venue) {
            const a = currentArea();
            const sc = document.createElement("div");
            sc.className = "map-scale";
            sc.style.left = a.x + 8 + "px"; sc.style.top = a.y + a.h - 18 + "px";
            sc.innerHTML = "<i></i><span></span>";
            sc.querySelector("span").textContent = scene.route ? "500 m" : sceneGeo ? sceneGeo.scale : "50 m";
            pinsLayer.appendChild(sc);
        }
    }

    function addPin(x, y, m) {
        const pin = document.createElement("div");
        pin.className = "map-pin" + (m.strong ? " strong" : "") + (m.flat ? " flat" : "");
        pin.style.left = x + "px"; pin.style.top = y + "px";
        const tag = document.createElement("span");
        tag.className = "map-pin-tag";
        const dot = document.createElement("em");
        const b = document.createElement("b"); b.textContent = m.label;
        tag.append(dot, b);
        if (m.sub) { const s = document.createElement("small"); s.textContent = " · " + m.sub; tag.appendChild(s); }
        const stem = document.createElement("i");
        pin.append(tag, stem);
        pinsLayer.appendChild(pin);
    }

    function hexToRgb(hex) {
        const n = parseInt(hex.replace("#", ""), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    // ---------------------------------------------------------------- météo animée
    // Pluie, neige ou feuilles, dessinées à 30 i/s sur la seule zone carte
    // (pas sous les panneaux de verre, pour ménager le flou d'arrière-plan).
    let fxCv, fxCtx, fxKind = null, fxParts = [], fxRaf = 0, fxLast = 0, fxArea = null, fxRect = null;
    const reduced = () => global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function fxSetup() {
        // pas de pluie, de neige ni de feuilles dans un lieu couvert (piscine, halle, salle de bloc)
        const kind = theme && theme.particles && !(sceneGeo && sceneGeo.indoor) ? theme.particles : null;
        if (host) host.classList.toggle("scene-indoor", !!(sceneGeo && sceneGeo.indoor));
        if (!fxCv) return;
        const a = (fxArea && fxArea()) || null;
        // Même zone, même météo : on laisse l'animation continuer sans à-coup
        if (a && fxRect && kind === fxKind && fxRaf && Math.abs(a.w - fxRect.w) < 1 && Math.abs(a.h - fxRect.h) < 1 && Math.abs(a.x - fxRect.x) < 1 && Math.abs(a.y - fxRect.y) < 1) return;
        cancelAnimationFrame(fxRaf); fxRaf = 0;
        fxKind = kind;
        if (!fxKind || !a) { fxCv.style.display = "none"; return; }
        fxRect = a;
        const k = Math.min(1.5, global.devicePixelRatio || 1);
        fxCv.style.display = "block";
        fxCv.style.left = a.x + "px"; fxCv.style.top = a.y + "px";
        fxCv.style.width = a.w + "px"; fxCv.style.height = a.h + "px";
        fxCv.width = Math.round(a.w * k); fxCv.height = Math.round(a.h * k);
        fxCtx = fxCv.getContext("2d");
        fxCtx.setTransform(k, 0, 0, k, 0, 0);
        const r = rand(seed + 21);
        const area = a.w * a.h;
        const count = fxKind === "rain" ? Math.round(area / 2600) : fxKind === "snow" ? Math.round(area / 5200) : Math.round(area / 26000);
        const tones = (theme.terrain.crowns || [theme.terrain.crown]).map((c) => c.map((x) => Math.min(255, Math.round(x * 1.25))));
        fxParts = Array.from({ length: count }, () => ({
            x: r() * a.w, y: r() * a.h, z: 0.4 + r() * 0.6, ph: r() * 6.28,
            rot: r() * 6.28, vr: (r() - 0.5) * 0.06, c: tones[Math.floor(r() * tones.length)],
        }));
        fxLast = 0;
        if (reduced()) { fxDraw(0, true); return; }
        fxRaf = requestAnimationFrame(fxLoop);
    }
    function fxLoop(t) {
        fxRaf = requestAnimationFrame(fxLoop);
        if (t - fxLast < 32) return;
        const dt = fxLast ? Math.min(3, (t - fxLast) / 16.7) : 1;
        fxLast = t;
        fxDraw(t, false, dt);
    }
    function fxDraw(t, still, dt = 1) {
        const g = fxCtx, W = fxRect.w, H = fxRect.h;
        g.clearRect(0, 0, W, H);
        if (fxKind === "rain") {
            g.lineCap = "round";
            g.strokeStyle = "rgba(214, 232, 244, 0.26)"; g.lineWidth = 1;
            g.beginPath();
            fxParts.forEach((p) => {
                const v = (14 + p.z * 10) * dt, len = 9 + p.z * 13;
                if (!still) { p.y += v; p.x += v * 0.16; if (p.y > H + 20) { p.y = -20 - p.z * 40; p.x = (p.x + W * 0.37) % W; } if (p.x > W) p.x -= W; }
                g.moveTo(p.x, p.y); g.lineTo(p.x - len * 0.16, p.y - len);
            });
            g.stroke();
        } else if (fxKind === "snow") {
            g.fillStyle = "rgba(255, 255, 255, 0.75)";
            fxParts.forEach((p) => {
                if (!still) { p.y += (0.35 + p.z * 0.7) * dt; p.ph += 0.02 * dt; p.x += Math.sin(p.ph) * 0.35 * dt; if (p.y > H + 4) { p.y = -4; p.x = Math.random() * W; } }
                g.globalAlpha = 0.35 + p.z * 0.5;
                g.beginPath(); g.arc(p.x, p.y, 0.7 + p.z * 1.5, 0, Math.PI * 2); g.fill();
            });
            g.globalAlpha = 1;
        } else if (fxKind === "leaves") {
            fxParts.forEach((p) => {
                if (!still) { p.y += (0.45 + p.z * 0.6) * dt; p.ph += 0.025 * dt; p.x += Math.sin(p.ph) * 0.9 * dt; p.rot += p.vr * dt; if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; } }
                g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
                g.globalAlpha = 0.55 + p.z * 0.35;
                g.fillStyle = `rgb(${p.c.join(",")})`;
                const s = 3 + p.z * 3.5;
                g.beginPath(); g.ellipse(0, 0, s, s * 0.48, 0, 0, Math.PI * 2); g.fill();
                g.restore();
            });
            g.globalAlpha = 1;
        }
    }

    // ---------------------------------------------------------------- API
    function size() { return { W: Math.max(320, host.clientWidth), H: Math.max(320, host.clientHeight) }; }
    function rebuild() {
        const { W, H } = size();
        if (!field || field.W !== W || field.H !== H) { field = buildField(W, H); paintCache.clear(); }
        paintedKey = null;
        ensurePainted();
        drawOverlay();
        fxSetup();
    }

    function init(el) {
        if (host) return;
        host = el || document.body;
        terrainCv = document.createElement("canvas"); terrainCv.className = "map-terrain"; terrainCv.setAttribute("aria-hidden", "true");
        overlayCv = document.createElement("canvas"); overlayCv.className = "map-overlay"; overlayCv.setAttribute("aria-hidden", "true");
        const shade = document.createElement("div"); shade.className = "map-shade"; shade.setAttribute("aria-hidden", "true");
        pinsLayer = document.createElement("div"); pinsLayer.className = "map-pins"; pinsLayer.setAttribute("aria-hidden", "true");
        fxCv = document.createElement("canvas"); fxCv.className = "map-fx"; fxCv.setAttribute("aria-hidden", "true");
        host.prepend(terrainCv, overlayCv, shade, fxCv, pinsLayer);
        let t;
        global.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(rebuild, 180); });
    }
    function setTheme(th) { theme = th; if (host) rebuild(); }
    function setScene(s) {
        scene = { route: s.route || null, venue: s.venue || null, kind: s.kind || "trail" };
        if (host && field) { ensurePainted(); drawOverlay(); fxSetup(); }
    }
    /** fn() => { x, y, w, h } : rectangle (px, coordonnées de l'hôte) où poser le tracé. */
    function setArea(fn) { area = fn; if (host && field) { ensurePainted(); drawOverlay(); } }
    /** fn() => { x, y, w, h } : zone où tombent pluie, neige ou feuilles. */
    function setFxArea(fn) { fxArea = fn; if (host && field) fxSetup(); }
    function refresh() { if (host) rebuild(); }

    /** Vignette (canvas) centrée sur le tracé ou le lieu : utilisée comme « photo » de la carte détail. */
    function thumbnail(tw, th) {
        if (!field || !lastFocus) return null;
        const cv = document.createElement("canvas");
        const dpr = Math.min(2, global.devicePixelRatio || 1);
        cv.width = tw * dpr; cv.height = th * dpr;
        const g = cv.getContext("2d");
        let sx, sy, sw, sh;
        if (lastPts) {
            const xs = lastPts.map((p) => p[0]), ys = lastPts.map((p) => p[1]);
            const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
            sw = (maxX - minX) * 1.15; sh = sw * (th / tw);
            if (sh < (maxY - minY) * 1.15) { sh = (maxY - minY) * 1.15; sw = sh * (tw / th); }
            sx = (minX + maxX) / 2 - sw / 2; sy = (minY + maxY) / 2 - sh / 2;
        } else {
            sw = tw * 1.1; sh = th * 1.1; sx = lastFocus.x - sw / 2; sy = lastFocus.y - sh / 2;
        }
        const k = terrainCv.width / field.W;
        g.drawImage(terrainCv, sx * k, sy * k, sw * k, sh * k, 0, 0, cv.width, cv.height);
        g.drawImage(overlayCv, sx * k, sy * k, sw * k, sh * k, 0, 0, cv.width, cv.height);
        cv.style.width = tw + "px"; cv.style.height = th + "px";
        return cv;
    }
    function focusPoint() { return lastFocus; }

    global.AltarunBackdrop = { init, setTheme, setScene, setArea, setFxArea, refresh, thumbnail, focusPoint };
})(window);
