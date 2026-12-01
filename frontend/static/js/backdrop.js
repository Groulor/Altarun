/* ==========================================================================
   Altarun : fond « carte topographique »
   --------------------------------------------------------------------------
   Courbes de niveau générées (relief procédural + marching squares) et tracé
   GPS de la dernière sortie longue, avec des étiquettes posées sur le tracé.
   La teinte suit l'accent du sport sélectionné (variable CSS --accent).
   ========================================================================== */
(function (global) {
    "use strict";

    let canvas, ctx, pinsLayer, accent = "#ff8a4c", route = null, seed = 7, area = null;

    // ---------------------------------------------------------------- relief
    function rand(s) { return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }
    function makeField() {
        const r = rand(seed);
        const hills = Array.from({ length: 9 }, () => ({ x: r(), y: r(), s: 0.08 + r() * 0.22, h: 0.4 + r() * 0.9 }));
        const waves = Array.from({ length: 4 }, () => ({ fx: 2 + r() * 5, fy: 2 + r() * 5, p: r() * 6.28, a: 0.05 + r() * 0.08 }));
        return (x, y) => {
            let v = 0;
            for (const k of hills) { const dx = x - k.x, dy = (y - k.y) * 1.3; v += k.h * Math.exp(-(dx * dx + dy * dy) / (2 * k.s * k.s)); }
            for (const w of waves) v += w.a * Math.sin(x * w.fx * 6.28 + w.p) * Math.cos(y * w.fy * 6.28 + w.p);
            return v;
        };
    }

    // Marching squares : segments de la courbe de niveau `level`
    function contour(grid, cols, rows, step, level, out) {
        const lerp = (a, b) => (level - a) / (b - a);
        for (let j = 0; j < rows - 1; j++) {
            for (let i = 0; i < cols - 1; i++) {
                const a = grid[j * cols + i], b = grid[j * cols + i + 1], c = grid[(j + 1) * cols + i + 1], d = grid[(j + 1) * cols + i];
                const idx = (a > level) | ((b > level) << 1) | ((c > level) << 2) | ((d > level) << 3);
                if (idx === 0 || idx === 15) continue;
                const x = i * step, y = j * step;
                const T = [x + step * lerp(a, b), y], R = [x + step, y + step * lerp(b, c)], B = [x + step * lerp(d, c), y + step], L = [x, y + step * lerp(a, d)];
                const segs = {
                    1: [[L, T]], 2: [[T, R]], 3: [[L, R]], 4: [[R, B]], 5: [[L, T], [R, B]], 6: [[T, B]], 7: [[L, B]],
                    8: [[B, L]], 9: [[B, T]], 10: [[T, R], [B, L]], 11: [[B, R]], 12: [[R, L]], 13: [[R, T]], 14: [[T, L]],
                }[idx];
                segs.forEach((s) => out.push(s));
            }
        }
    }

    function hexToRgb(hex) {
        const n = parseInt(hex.replace("#", ""), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    // ---------------------------------------------------------------- tracé
    /** Boucle lissée dans la zone libre de l'écran d'accueil (fournie par setArea). */
    function routePoints(w, h) {
        const r = rand(seed + 11);
        const a = (area && area()) || { x: w * 0.6, y: h * 0.12, w: w * 0.3, h: h * 0.3 };
        const cx = a.x + a.w * 0.5, cy = a.y + a.h * 0.56;
        const rx = Math.min(a.w * 0.34, 300), ry = Math.min(a.h * 0.3, 150);
        const n = 220, pts = [];
        const k = Array.from({ length: 4 }, () => [r() * 0.16, r() * 6.28]);
        for (let t = 0; t <= n; t++) {
            const a = (t / n) * Math.PI * 2;
            let m = 1;
            k.forEach(([amp, ph], i) => (m += amp * Math.sin(a * (i + 2) + ph)));
            pts.push([cx + Math.cos(a) * rx * m, cy + Math.sin(a) * ry * m * 1.1]);
        }
        return pts;
    }

    function draw() {
        if (!canvas) return;
        const dpr = Math.min(2, global.devicePixelRatio || 1);
        const w = global.innerWidth, h = global.innerHeight;
        canvas.width = w * dpr; canvas.height = h * dpr;
        canvas.style.width = w + "px"; canvas.style.height = h + "px";
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const [r, g, b] = hexToRgb(accent);
        const field = makeField();
        const step = 12, cols = Math.ceil(w / step) + 2, rows = Math.ceil(h / step) + 2;
        const grid = new Float32Array(cols * rows);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) grid[j * cols + i] = field((i * step) / w, (j * step) / w);

        // Courbes de niveau : une courbe maîtresse sur cinq, plus marquée
        for (let l = 0; l < 26; l++) {
            const level = 0.04 + l * 0.045;
            const segs = [];
            contour(grid, cols, rows, step, level, segs);
            const major = l % 5 === 0;
            ctx.strokeStyle = major ? `rgba(${r},${g},${b},0.20)` : "rgba(220,228,240,0.075)";
            ctx.lineWidth = major ? 1.1 : 0.8;
            ctx.beginPath();
            segs.forEach(([p, q]) => { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); });
            ctx.stroke();
        }

        // Tracé GPS lumineux
        const pts = routePoints(w, h);
        const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
        ctx.save();
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.shadowColor = `rgba(${r},${g},${b},0.9)`; ctx.shadowBlur = 18;
        ctx.strokeStyle = `rgba(${r},${g},${b},0.85)`; ctx.lineWidth = 2.6; path(); ctx.stroke();
        ctx.shadowBlur = 0; ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1; path(); ctx.stroke();
        ctx.restore();

        placePins(pts);
    }

    // ---------------------------------------------------------------- étiquettes
    function placePins(pts) {
        if (!pinsLayer) return;
        pinsLayer.replaceChildren();
        if (!route) return;
        const marks = [
            { at: 0, label: route.name, sub: route.distance, strong: true },
            { at: 0.36, label: "km 10", sub: route.pace10 },
            { at: 0.66, label: "Côte", sub: route.climb },
        ];
        marks.forEach((m) => {
            const [x, y] = pts[Math.round(m.at * (pts.length - 1))];
            const pin = document.createElement("div");
            pin.className = "map-pin" + (m.strong ? " strong" : "");
            pin.style.left = x + "px"; pin.style.top = y + "px";
            const tag = document.createElement("span");
            tag.className = "map-pin-tag";
            const b = document.createElement("b"); b.textContent = m.label;
            tag.append(b, document.createTextNode(m.sub ? " · " + m.sub : ""));
            const dot = document.createElement("i");
            pin.append(tag, dot);
            pinsLayer.appendChild(pin);
        });
    }

    // ---------------------------------------------------------------- API
    function init() {
        if (canvas) return;
        canvas = document.createElement("canvas");
        canvas.className = "backdrop-canvas";
        canvas.setAttribute("aria-hidden", "true");
        ctx = canvas.getContext("2d");
        const shade = document.createElement("div");
        shade.className = "backdrop-shade";
        pinsLayer = document.createElement("div");
        pinsLayer.className = "backdrop-pins";
        pinsLayer.setAttribute("aria-hidden", "true");
        document.body.prepend(canvas, shade, pinsLayer);
        let t;
        global.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 150); });
        draw();
    }
    function setAccent(color, silent) { accent = color; if (!silent) draw(); }
    function setRoute(r) { route = r; draw(); }
    /** fn() => { x, y, w, h } : rectangle (px, fenêtre) où poser le tracé. */
    function setArea(fn) { area = fn; draw(); }

    global.AltarunBackdrop = { init, setAccent, setRoute, setArea };
})(window);
