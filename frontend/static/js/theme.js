/* ==========================================================================
   Altarun : thèmes visuels
   --------------------------------------------------------------------------
   Un thème = une ambiance de carte (relief, forêt, eau), une teinte de verre
   et un seul accent. Les couleurs des sports sont fixes à l'intérieur d'un
   thème (ordre de SPORTS conservé, voisins bien séparés pour le daltonisme).
   Le choix est mémorisé dans le navigateur (préférence d'affichage).
   ========================================================================== */
(function (global) {
    "use strict";

    const KEY = "altarun-theme-v1";

    const THEMES = {
        glacier: {
            label: "Hiver",
            hint: "Forêt enneigée, accent bleu glace",
            particles: "snow",
            covered: true, // tennis en salle
            accent: "#a9d4fb",
            ui: {
                bg: "#0a1016", glass: "rgba(30, 40, 52, 0.58)", glassStrong: "rgba(26, 35, 46, 0.82)",
                tile: "rgba(255, 255, 255, 0.045)", line: "rgba(220, 235, 255, 0.10)", hi: "rgba(220, 235, 255, 0.18)",
                ink: "#eef3f8", ink2: "rgba(226, 234, 243, 0.66)", ink3: "rgba(226, 234, 243, 0.42)", accentInk: "#0c1a28",
                poster: "#8796a8", posterInk: "#e9eef4",
            },
            sports: { Run: "#a9d4fb", Swim: "#5f86c9", Tennis: "#e8edf3", RockClimbing: "#b6a7ec", Golf: "#7fc0b0" },
            scenery: { grass: [86, 100, 102], grassHi: [158, 174, 180], fairway: [126, 144, 146], green: [138, 160, 156], sand: [214, 222, 230], clay: [148, 104, 90], hard: [72, 100, 136], concrete: [168, 178, 188], water: [24, 46, 68], waterHi: [86, 142, 184], rock: [176, 182, 190], roof: [120, 128, 138] },
            terrain: {
                low: [16, 24, 33], high: [110, 130, 150], peak: [188, 203, 218], under: [7, 11, 17],
                crown: [30, 41, 54], crown2: [42, 55, 70], frost: [214, 226, 240], frostAmount: 0.62, spiky: true, treeStep: 11,
                water: [8, 13, 19], waterHi: [34, 48, 62], path: [190, 203, 217],
            },
        },
        foret: {
            label: "Été",
            hint: "Forêt en plein été, accent vert lime",
            accent: "#cdee70",
            ui: {
                bg: "#0a0f09", glass: "rgba(28, 36, 24, 0.60)", glassStrong: "rgba(24, 31, 21, 0.84)",
                tile: "rgba(255, 255, 255, 0.045)", line: "rgba(235, 245, 220, 0.10)", hi: "rgba(235, 245, 220, 0.18)",
                ink: "#f1f4ea", ink2: "rgba(234, 240, 224, 0.66)", ink3: "rgba(234, 240, 224, 0.42)", accentInk: "#18210a",
                poster: "#8e9a82", posterInk: "#eef2e6",
            },
            sports: { Run: "#cdee70", Swim: "#79b7ab", Tennis: "#eef0e6", RockClimbing: "#c2ad86", Golf: "#6e9c56" },
            scenery: { grass: [50, 88, 38], grassHi: [104, 146, 66], fairway: [88, 134, 56], green: [104, 156, 70], sand: [218, 200, 156], clay: [190, 98, 60], hard: [48, 98, 150], concrete: [196, 196, 188], water: [22, 76, 106], waterHi: [88, 168, 198], rock: [186, 174, 152], roof: [150, 84, 64] },
            terrain: {
                low: [18, 24, 16], high: [92, 104, 70], peak: [140, 148, 104], under: [8, 12, 7],
                crown: [40, 62, 30], crown2: [57, 79, 38], frost: [150, 176, 98], frostAmount: 0.45, treeStep: 9,
                water: [12, 20, 18], waterHi: [40, 58, 50], path: [170, 164, 142],
            },
        },
        automne: {
            label: "Automne",
            hint: "Feuillage roux, accent ambre",
            particles: "leaves",
            covered: true, // tennis en salle
            accent: "#efb27c",
            ui: {
                bg: "#100b08", glass: "rgba(44, 31, 23, 0.60)", glassStrong: "rgba(38, 27, 20, 0.84)",
                tile: "rgba(255, 255, 255, 0.05)", line: "rgba(255, 230, 205, 0.10)", hi: "rgba(255, 230, 205, 0.18)",
                ink: "#f7f0e8", ink2: "rgba(247, 236, 224, 0.66)", ink3: "rgba(247, 236, 224, 0.42)", accentInk: "#2b1608",
                poster: "#9a8270", posterInk: "#f6eee6",
            },
            sports: { Run: "#efb27c", Swim: "#86aec4", Tennis: "#f4ece3", RockClimbing: "#c4a3d4", Golf: "#a9b67e" },
            scenery: { grass: [92, 94, 46], grassHi: [146, 138, 74], fairway: [118, 122, 60], green: [120, 140, 66], sand: [212, 186, 140], clay: [180, 94, 56], hard: [60, 92, 128], concrete: [186, 178, 164], water: [28, 56, 68], waterHi: [92, 130, 140], rock: [180, 162, 138], roof: [140, 78, 58] },
            terrain: {
                low: [34, 27, 20], high: [128, 110, 86], peak: [176, 158, 130], under: [14, 10, 7],
                crown: [132, 66, 30], crowns: [[132, 66, 30], [156, 98, 38], [104, 46, 28], [168, 128, 56], [84, 66, 34], [142, 80, 40]],
                frost: [222, 172, 108], frostAmount: 0.32, treeStep: 9,
                water: [16, 18, 20], waterHi: [52, 58, 62], path: [196, 176, 148],
            },
        },
        pluie: {
            label: "Pluie",
            hint: "Sous-bois mouillé, pluie qui tombe",
            particles: "rain",
            covered: true, // tennis en salle
            accent: "#9fcfe4",
            ui: {
                bg: "#090d0f", glass: "rgba(26, 34, 38, 0.62)", glassStrong: "rgba(22, 29, 33, 0.86)",
                tile: "rgba(255, 255, 255, 0.045)", line: "rgba(210, 235, 245, 0.10)", hi: "rgba(210, 235, 245, 0.18)",
                ink: "#eef4f6", ink2: "rgba(228, 238, 242, 0.66)", ink3: "rgba(228, 238, 242, 0.42)", accentInk: "#0a1c24",
                poster: "#6f7f87", posterInk: "#eaf1f4",
            },
            sports: { Run: "#9fcfe4", Swim: "#6d8fd0", Tennis: "#e9eff2", RockClimbing: "#b2a5e0", Golf: "#86b89a" },
            scenery: { grass: [38, 64, 44], grassHi: [74, 102, 78], fairway: [58, 90, 62], green: [66, 102, 70], sand: [156, 148, 126], clay: [132, 72, 52], hard: [40, 72, 102], concrete: [124, 130, 132], water: [18, 44, 58], waterHi: [72, 112, 132], rock: [126, 130, 128], roof: [92, 70, 62] },
            terrain: {
                low: [13, 19, 19], high: [66, 82, 82], peak: [110, 124, 124], under: [5, 9, 9],
                crown: [26, 42, 38], crown2: [35, 54, 47], frost: [118, 150, 140], frostAmount: 0.3, treeStep: 9,
                water: [8, 14, 18], waterHi: [34, 50, 60], path: [112, 124, 124],
            },
        },
        sable: {
            label: "Sable",
            hint: "Garrigue au soleil, accent abricot",
            accent: "#f1c39a",
            ui: {
                bg: "#110d09", glass: "rgba(44, 36, 28, 0.60)", glassStrong: "rgba(38, 31, 24, 0.84)",
                tile: "rgba(255, 255, 255, 0.05)", line: "rgba(255, 238, 220, 0.10)", hi: "rgba(255, 238, 220, 0.18)",
                ink: "#f6f1ea", ink2: "rgba(246, 238, 228, 0.66)", ink3: "rgba(246, 238, 228, 0.42)", accentInk: "#2a1a0c",
                poster: "#a8968a", posterInk: "#f6f0e8",
            },
            sports: { Run: "#f1c39a", Swim: "#86afc6", Tennis: "#f5efe6", RockClimbing: "#c4a3d6", Golf: "#a6bb86" },
            scenery: { grass: [118, 116, 60], grassHi: [176, 164, 98], fairway: [130, 142, 70], green: [112, 146, 72], sand: [230, 210, 168], clay: [202, 112, 66], hard: [56, 112, 162], concrete: [218, 208, 190], water: [34, 112, 142], waterHi: [124, 204, 224], rock: [210, 190, 154], roof: [176, 98, 66] },
            terrain: {
                low: [40, 31, 23], high: [168, 142, 112], peak: [212, 192, 164], under: [22, 17, 12],
                crown: [70, 74, 46], crown2: [92, 94, 58], frost: [176, 170, 120], frostAmount: 0.4, treeStep: 15,
                water: [20, 30, 34], waterHi: [60, 82, 88], path: [226, 210, 186],
            },
        },
        graphite: {
            label: "Graphite",
            hint: "Relief de nuit, accent menthe",
            covered: true, // tennis en salle
            accent: "#9fe5c1",
            ui: {
                bg: "#08090b", glass: "rgba(28, 30, 34, 0.62)", glassStrong: "rgba(22, 24, 28, 0.86)",
                tile: "rgba(255, 255, 255, 0.045)", line: "rgba(255, 255, 255, 0.09)", hi: "rgba(255, 255, 255, 0.17)",
                ink: "#f2f3f5", ink2: "rgba(240, 242, 245, 0.64)", ink3: "rgba(240, 242, 245, 0.40)", accentInk: "#0b1d14",
                poster: "#6f747b", posterInk: "#eef0f2",
            },
            sports: { Run: "#9fe5c1", Swim: "#7aa3da", Tennis: "#ececee", RockClimbing: "#b4a4e6", Golf: "#d9bd7c" },
            scenery: { grass: [60, 64, 62], grassHi: [108, 112, 110], fairway: [82, 88, 86], green: [92, 100, 96], sand: [156, 156, 154], clay: [122, 98, 90], hard: [72, 84, 102], concrete: [136, 138, 140], water: [24, 32, 40], waterHi: [84, 100, 114], rock: [146, 148, 150], roof: [90, 92, 96] },
            terrain: {
                low: [14, 15, 17], high: [86, 90, 96], peak: [146, 150, 156], under: [6, 7, 8],
                crown: [32, 35, 38], crown2: [44, 47, 51], frost: [150, 156, 162], frostAmount: 0.5, spiky: true, treeStep: 10,
                water: [9, 11, 13], waterHi: [36, 40, 46], path: [150, 154, 160],
            },
        },
    };
    const DEFAULT = "glacier";
    const listeners = [];
    let active = null;  // thème réellement appliqué
    let mode = null;    // "auto" (selon la météo) ou une clé de thème

    function getMode() {
        if (mode) return mode;
        try {
            const q = new URLSearchParams(location.search).get("theme");
            if (q && (q === "auto" || THEMES[q])) return (mode = q);
            const k = localStorage.getItem(KEY);
            if (k && (k === "auto" || THEMES[k])) return (mode = k);
        } catch (e) { /* stockage indisponible */ }
        return (mode = "auto");
    }
    /** Thème à afficher : en mode auto, l'ambiance découle de la météo (weather.js). */
    function resolve() {
        const m = getMode();
        if (m !== "auto") return m;
        const W = global.AltarunWeather;
        const k = W ? W.ambiance() : DEFAULT;
        return THEMES[k] ? k : DEFAULT;
    }
    function current() { return active || resolve(); }

    function apply(key) {
        if (!THEMES[key]) key = DEFAULT;
        const t = THEMES[key];
        active = key;
        const root = document.documentElement;
        root.dataset.theme = key;
        const u = t.ui;
        const vars = {
            "--bg": u.bg, "--glass": u.glass, "--glass-strong": u.glassStrong, "--tile": u.tile,
            "--line": u.line, "--hi": u.hi, "--ink": u.ink, "--ink-2": u.ink2, "--ink-3": u.ink3,
            "--accent": t.accent, "--accent-ink": u.accentInk, "--poster": u.poster, "--poster-ink": u.posterInk,
        };
        Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v));
        const M = global.AltarunMetrics;
        if (M) M.SPORTS.forEach((s) => { if (t.sports[s.key]) s.color = t.sports[s.key]; });
        if (global.AltarunBackdrop) global.AltarunBackdrop.setTheme(t);
        return t;
    }

    function set(key) {
        if (key !== "auto" && !THEMES[key]) return;
        mode = key;
        try { localStorage.setItem(KEY, key); } catch (e) { /* préférence non mémorisée */ }
        apply(resolve());
        listeners.forEach((fn) => fn(active));
    }
    /** À appeler quand la météo change : ne fait rien si l'utilisateur a fixé un thème. */
    function refreshAuto() {
        if (getMode() !== "auto") return;
        const k = resolve();
        if (k === active) return;
        apply(k);
        listeners.forEach((fn) => fn(active));
    }

    global.AltarunTheme = {
        THEMES, DEFAULT, current, apply, set, resolve, refreshAuto,
        mode: getMode,
        get: () => THEMES[current()],
        onChange: (fn) => listeners.push(fn),
    };
})(window);
