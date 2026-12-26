/* ==========================================================================
   Altarun : Dashboard multi-sport
   --------------------------------------------------------------------------
   Lit le contrat `fct_activities` (GET /dashboard/data), applique les filtres
   (sport × période), calcule les KPI via AltarunMetrics et dessine via
   AltarunCharts. Tout le rendu part d'un seul état => les chiffres de tous les
   blocs sont toujours cohérents entre eux.
   ========================================================================== */
(function () {
    "use strict";

    const M = window.AltarunMetrics;
    const V = window.AltarunCharts;
    const F = M.fmt;

    const PERIODS = [
        { weeks: 4, label: "4 sem.", long: "4 dernières semaines" },
        { weeks: 12, label: "12 sem.", long: "12 dernières semaines" },
        { weeks: 26, label: "6 mois", long: "6 derniers mois" },
        { weeks: 52, label: "12 mois", long: "12 derniers mois" },
    ];
    const ZONES = [
        // Rampe monochrome (thème Glass) : plus l'intensité monte, plus la barre est claire
        { name: "Z1 Récup", color: "rgba(255,255,255,0.10)" },
        { name: "Z2 Endurance", color: "rgba(255,255,255,0.22)" },
        { name: "Z3 Tempo", color: "rgba(255,255,255,0.40)" },
        { name: "Z4 Seuil", color: "rgba(255,255,255,0.66)", ink: "#0b0b0b" },
        { name: "Z5 VO2max", color: "rgba(255,255,255,0.92)", ink: "#0b0b0b" },
    ];
    const SEQ = ["rgba(255,255,255,0.045)", "rgba(255,255,255,0.13)", "rgba(255,255,255,0.24)", "rgba(255,255,255,0.40)", "rgba(255,255,255,0.62)", "rgba(255,255,255,0.86)"];
    const NEUTRAL_LINE = "#e8e8ec";
    // Un seul accent par thème (AltarunTheme) ; teinte « négative » douce pour les écarts défavorables
    const accent = () => (window.AltarunTheme ? window.AltarunTheme.get().accent : "#a9d4fb");
    const NEG = "#f3a093";
    const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const DOW = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
    const RUN_TYPES = { easy: "Footing", long: "Sortie longue", intervals: "Fractionné", tempo: "Tempo", race: "Compétition" };

    const state = { sport: "all", weeks: 12, sheet: null, pins: loadPins(), editIndex: null };

    // Mode de rendu : l'accueil ne garde que quelques tuiles et le graphe de volume,
    // chaque panneau latéral ne garde que ses cartes (les renderers par sport restent inchangés).
    let MODE = null;
    let tileIdx = 0;
    const chartH = (d) => (MODE && MODE.home ? Math.round(Math.max(110, Math.min(200, window.innerHeight * 0.36 - 140))) : d);

    // KPI épinglés depuis le Studio (préférence locale du navigateur ; à terme : table API)
    // Les analyses croisées par défaut sont elles-mêmes des KPI du Studio (visuel « Comparaison »).
    function defaultPins() {
        return JSON.parse(JSON.stringify((window.AltarunStudio && window.AltarunStudio.DEFAULT_INSIGHTS) || []));
    }
    function loadPins() {
        try {
            const raw = localStorage.getItem("altarun-pins-v2");
            return raw ? JSON.parse(raw) : defaultPins();
        } catch (e) { return defaultPins(); }
    }
    function savePins() {
        try { localStorage.setItem("altarun-pins-v2", JSON.stringify(state.pins)); } catch (e) { /* stockage indisponible */ }
    }
    function openStudio(pinIndex) {
        if (pinIndex != null) window.AltarunStudio.load(state.pins[pinIndex]);
        else window.AltarunStudio.reset("compare");
        state.editIndex = pinIndex;
        openSheet("studio");
    }
    let DATA = null;
    // Démo : séances prévues, messages de club et objectif calés sur le jeu de démo
    const DEMO = ((document.getElementById("app") || { dataset: {} }).dataset.demo || "on") !== "off";
    let PAYLOAD = null;
    const P = window.AltarunProfile;

    /** Applique le profil sportif (objectifs, FC) puis prépare les données. */
    function loadData() {
        const prof = P.get();
        PAYLOAD.meta.athlete = { ...PAYLOAD.meta.athlete, hr_max: prof.hrMax, hr_rest: prof.hrRest };
        M.SPORTS.forEach((s) => {
            s.target = prof.targets[s.key];
            s.targetLabel = s.key === "Golf" ? `Moyenne visée ${F.fr(s.target, 1)} h` : `Objectif ${F.fr(s.target, s.unit === "km" ? 0 : 1)} ${s.unit}`;
        });
        DATA = enrich(M.prepare(PAYLOAD));
    }

    // ------------------------------------------------------------- DOM utils
    function h(tag, attrs, ...children) {
        const n = document.createElement(tag);
        for (const k in attrs || {}) {
            if (k === "class") n.className = attrs[k];
            else if (k === "style") n.style.cssText = attrs[k];
            else if (k.startsWith("on")) n.addEventListener(k.slice(2), attrs[k]);
            else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k]);
        }
        children.flat().forEach((c) => c != null && n.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c));
        return n;
    }

    const seqColor = (v, max) => {
        if (!v) return SEQ[0];
        const i = Math.min(SEQ.length - 1, 1 + Math.floor((v / (max || 1)) * (SEQ.length - 1.01)));
        return SEQ[i];
    };
    const divColor = (r) => {
        // Divergent froid <-> chaud, neutre au centre (|r| < 0,1)
        const a = Math.abs(r);
        if (a < 0.1) return "rgba(255,255,255,0.05)";
        const alpha = [0.2, 0.38, 0.6, 0.85][Math.min(3, Math.floor(a / 0.2))];
        return r > 0 ? `rgba(156,196,255,${alpha})` : `rgba(255,154,138,${alpha})`;
    };
    const shortDate = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    const monthTick = (t) => { const d = new Date(t); return `${MONTHS[d.getMonth()]}${d.getMonth() === 0 ? " " + String(d.getFullYear()).slice(2) : ""}`; };

    function monthTicks(from, to) {
        const out = [];
        let d = new Date(from.getFullYear(), from.getMonth() + 1, 1);
        while (d <= to) { out.push(d.getTime()); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); }
        const step = Math.ceil(out.length / 6);
        const t = out.filter((_, i) => i % step === 0);
        return [from.getTime(), ...t, to.getTime()].filter((v, i, a) => i === 0 || i === a.length - 1 || (v - a[0] > 12 * M.DAY && a[a.length - 1] - v > 12 * M.DAY));
    }

    // ------------------------------------------------------------- composants
    function card(title, subtitle, opts = {}) {
        const body = h("div", { class: "dash-card-body" });
        const tableHost = h("div", { class: "dash-card-table", hidden: true });
        const btn = h("button", { class: "dash-link-btn", type: "button", hidden: true }, "Tableau");
        const legend = h("div", { class: "dash-legend" });
        const skip = MODE && MODE.cardOk && !MODE.cardOk(title);
        const root = h("section", { class: `dash-card ${opts.span ? "span-" + opts.span : ""}${skip ? " is-skip" : ""}` },
            h("header", { class: "dash-card-head" },
                h("div", {}, h("h3", {}, title), subtitle ? h("p", { class: "dash-card-sub" }, subtitle) : null),
                btn),
            legend, body, tableHost);
        let table = null;
        btn.addEventListener("click", () => {
            const showTable = tableHost.hidden;
            tableHost.hidden = !showTable;
            body.hidden = showTable;
            btn.textContent = showTable ? "Graphique" : "Tableau";
            if (showTable && table) renderTable(tableHost, table);
        });
        return {
            root, body,
            setTable(t) { table = t; btn.hidden = !t; },
            setLegend(items) {
                legend.replaceChildren(...items.map((it) => h("span", { class: "dash-legend-item" },
                    h("span", { class: `dash-legend-key ${it.line ? "line" : ""} ${it.dashed ? "dashed" : ""}`, style: `--c:${it.color}` }), it.name)));
            },
        };
    }

    function renderTable(host, t) {
        host.replaceChildren(h("div", { class: "dash-table-wrap" }, h("table", { class: "dash-table" },
            h("thead", {}, h("tr", {}, t.head.map((c) => h("th", {}, c)))),
            h("tbody", {}, t.rows.map((r) => h("tr", {}, r.map((c) => h("td", {}, String(c)))))))));
    }

    function statusBadge(st) {
        if (!st || st.key === "na") return null;
        const icon = { good: "✓", warning: "!", serious: "▲", critical: "✕" }[st.key];
        return h("span", { class: `dash-status ${st.key}` }, h("span", { class: "dash-status-icon", "aria-hidden": "true" }, icon), st.label);
    }

    /** delta: { value, unit, digits, goodWhenUp (true|false|null) } */
    function deltaChip(d) {
        if (!d || d.value == null || !isFinite(d.value)) return MODE && MODE.home ? null : h("span", { class: "dash-delta neutral" }, "- vs préc.");
        if (Number(d.value.toFixed(d.digits || 0)) === 0) return h("span", { class: "dash-delta neutral" }, "± 0", h("span", { class: "dash-delta-ctx" }, " vs préc."));
        const up = d.value > 0;
        const good = d.goodWhenUp == null || Math.abs(d.value) < 1e-9 ? null : up === d.goodWhenUp;
        return h("span", { class: `dash-delta ${good == null ? "neutral" : good ? "good" : "bad"}`, title: `Comparé aux ${state.weeks} semaines précédentes` },
            h("span", { "aria-hidden": "true" }, up ? "↑ " : d.value < 0 ? "↓ " : ""),
            F.fr(Math.abs(d.value), d.digits || 0) + (d.unit || ""), h("span", { class: "dash-delta-ctx" }, " vs préc."));
    }

    function tile(t) {
        const idx = tileIdx++;
        if (MODE && MODE.tileOk && !MODE.tileOk(idx)) return null;
        const sp = h("div", { class: "dash-spark" });
        const gauge = t.gauge ? h("div", { class: "dash-gauge" }) : null;
        const chip = t.status ? statusBadge(t.status) : deltaChip(t.delta);
        // Valeur + pastille sur une ligne qui passe à la ligne si la tuile est étroite
        const main = gauge ? null : h("div", { class: "dash-tile-main" },
            h("div", { class: "dash-tile-value" }, t.value, t.unit ? h("span", { class: "dash-tile-unit" }, t.unit) : null), chip);
        const node = h("article", { class: `dash-tile${String(t.value).length > 6 ? " long" : ""}${gauge ? " has-gauge" : ""}` },
            h("div", { class: "dash-tile-label" }, t.label, t.hint ? h("span", { class: "dash-hint", title: t.hint, tabindex: 0 }, "?") : null),
            gauge || main,
            gauge ? chip : null,
            t.sub ? h("div", { class: "dash-tile-sub" }, t.sub) : null,
            t.spark ? sp : null);
        if (t.spark) requestAnimationFrame(() => V.sparkline(sp, t.spark.values, t.spark.color));
        // Accueil : le statut passe dans la jauge (le badge est masqué en CSS)
        const compact = MODE && MODE.home && t.status;
        if (gauge) requestAnimationFrame(() => V.gauge(gauge, { color: accent(), ...t.gauge, ...(compact ? { caption: t.status.label } : {}) }));
        return node;
    }


    // ------------------------------------------------------------- dimensions dérivées
    /**
     * Colonnes calculées utilisées par le Studio (équivalent d'un modèle dbt intermédiaire) :
     * activité / charge de la veille, forme du jour (TSB), semaine avec golf, moment de la journée.
     */
    function enrich(data) {
        const byDay = new Map();
        data.acts.forEach((a) => {
            const d = byDay.get(a.day) || { load: 0, tennis: false, run: false };
            d.load += a.load; d.tennis = d.tennis || a.sport_type === "Tennis"; d.run = d.run || a.sport_type === "Run";
            byDay.set(a.day, d);
        });
        const tsb = new Map(M.pmc(M.dailyLoad(data.acts, data.first, data.last)).map((p) => [M.dayKey(p.date), p.tsb]));
        const golfWeeks = new Set(data.acts.filter((a) => a.sport_type === "Golf").map((a) => M.dayKey(M.mondayOf(a.date))));
        data.acts.forEach((a) => {
            const pv = byDay.get(M.dayKey(M.addDays(a.date, -1)));
            a.d_veille = !pv ? "Repos" : pv.tennis ? "Tennis" : pv.run ? "Course" : "Autre sport";
            a.d_chargeVeille = !pv ? "Repos" : pv.load < 80 ? "Légère (< 80)" : pv.load <= 150 ? "Modérée (80-150)" : "Forte (> 150)";
            const t = tsb.get(a.day) ?? 0;
            a.d_forme = t > 5 ? "Frais" : t >= -10 ? "Équilibré" : t >= -30 ? "Productif" : "Surcharge";
            a.d_golfWeek = golfWeeks.has(M.dayKey(M.mondayOf(a.date))) ? "Oui" : "Non";
            const hr = a.date.getHours();
            a.d_moment = hr < 11 ? "Matin" : hr < 15 ? "Midi" : hr < 18 ? "Après-midi" : "Soir";
        });
        return data;
    }

    // ------------------------------------------------------------- contexte
    function context() {
        // Période = N dernières semaines ISO complètes (lun → dim) : moyennes hebdo exactes.
        const end = M.addDays(M.mondayOf(DATA.last), DATA.last.getDay() === 0 ? 0 : -1);
        const from = M.addDays(end, -state.weeks * 7 + 1);
        const prevFrom = M.addDays(from, -state.weeks * 7);
        const prevTo = M.addDays(from, -1);
        const all = DATA.acts;
        const bySport = (arr) => (state.sport === "all" ? arr : arr.filter((a) => a.sport_type === state.sport));
        const cur = bySport(M.inRange(all, from, end));
        const prev = prevFrom >= M.mondayOf(DATA.first) ? bySport(M.inRange(all, prevFrom, prevTo)) : null;
        const grain = state.weeks <= 4 ? "day" : "week";
        const bks = M.buckets(from, end, grain);
        const wbks = M.buckets(from, end, "week");
        return { end, from, prevFrom, prevTo, all, cur, prev, grain, bks, wbks, weeks: state.weeks };
    }

    function bucketSeries(acts, bks, grain, f) {
        const idx = new Map(bks.map((b, i) => [b.key, i]));
        const out = new Array(bks.length).fill(0);
        acts.forEach((a) => { const i = idx.get(M.bucketOf(a.date, grain)); if (i != null) out[i] += f(a); });
        return out;
    }
    const bucketLabels = (bks, grain) => bks.map((b) => (grain === "day" ? `${b.start.getDate()}/${b.start.getMonth() + 1}` : shortDate(b.start)));
    const bucketTips = (bks, grain) => bks.map((b) => (grain === "day"
        ? b.start.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })
        : `Semaine ${M.isoWeek(b.start)} · du ${shortDate(b.start)} au ${shortDate(M.addDays(b.start, 6))}`));
    const pct = (a, b) => (b ? ((a - b) / b) * 100 : null);

    // =====================================================================
    // Vue « Tout »
    // =====================================================================
    function renderAll(root, ctx) {
        const { cur, prev, weeks, wbks } = ctx;
        const hours = M.sum(cur, (a) => a.hours);
        const loadW = M.sum(cur, (a) => a.load) / weeks;
        const daily = M.dailyLoad(ctx.all, DATA.first, ctx.end);
        const pm = M.pmc(daily);
        // « Forme du jour » : état au dernier jour synchronisé (comme le Coach IA), pas à la fin de la période
        const pmNow = M.pmc(M.dailyLoad(ctx.all, DATA.first, DATA.last));
        const today = pmNow[pmNow.length - 1];
        const weeklyHours = bucketSeries(cur, wbks, "week", (a) => a.hours);
        const weeklyCount = bucketSeries(cur, wbks, "week", () => 1);
        // Régularité = semaines où au moins 4 sports différents ont été pratiqués
        const sportsPerWeek = (acts, bks) => {
            const idx = new Map(bks.map((b, i) => [b.key, i]));
            const sets = bks.map(() => new Set());
            acts.forEach((a) => { const i = idx.get(M.bucketOf(a.date, "week")); if (i != null) sets[i].add(a.sport_type); });
            return sets.map((x) => x.size);
        };
        const regular = sportsPerWeek(cur, wbks).filter((c) => c >= 4).length / wbks.length;
        const allW = M.buckets(DATA.first, ctx.end, "week");
        const allSports = sportsPerWeek(ctx.all, allW);
        let streak = 0;
        for (let i = allSports.length - 1; i >= 0 && allSports[i] >= 4; i--) streak++;

        root.append(h("div", { class: "dash-tiles" },
            tile({
                label: "Volume", value: F.fr(hours / weeks, 1), unit: "h / sem.",
                delta: prev && { value: pct(hours, M.sum(prev, (a) => a.hours)), unit: " %", goodWhenUp: true },
                sub: `${F.fr(hours, 0)} h sur la période · 5 sports`, spark: { values: weeklyHours, color: accent() },
            }),
            tile({
                label: "Séances", value: F.fr(cur.length), unit: "",
                delta: prev && { value: pct(cur.length, prev.length), unit: " %", goodWhenUp: true },
                sub: `${F.fr(cur.length / weeks, 1)} séances / semaine`, spark: { values: weeklyCount, color: accent() },
            }),
            tile({
                label: "Charge hebdo", value: F.fr(loadW), unit: "TRIMP",
                hint: "TRIMP de Banister : durée × intensité cardiaque pondérée. Unité commune à tous les sports.",
                delta: prev && { value: pct(loadW, M.sum(prev, (a) => a.load) / weeks), unit: " %", goodWhenUp: null },
                sub: `Course ${F.fr((100 * M.sum(cur.filter((a) => a.sport_type === "Run"), (a) => a.load)) / (M.sum(cur, (a) => a.load) || 1))} % de la charge`,
                spark: { values: bucketSeries(cur, wbks, "week", (a) => a.load), color: accent() },
            }),
            tile({
                label: "Forme du jour (TSB)", value: F.signed(today.tsb, 0), unit: "",
                hint: "Fraîcheur = forme de fond (CTL, 42 j) − fatigue (ATL, 7 j).",
                status: M.tsbStatus(today.tsb),
                gauge: { value: today.tsb, min: -40, max: 25, zone: [-10, 5], format: (v) => F.signed(v, 0), caption: "fraîcheur" },
                sub: `Forme de fond ${F.fr(today.ctl)} · Fatigue ${F.fr(today.atl)}`,
            }),
            tile({
                label: "Ratio de charge", value: F.fr(today.acwr, 2), unit: "",
                hint: "ACWR (Gabbett) : charge moyenne 7 j / 28 j. Zone sûre de 0,8 à 1,3 ; > 1,5 = risque de blessure accru.",
                status: M.acwrStatus(today.acwr),
                gauge: { value: today.acwr, min: 0.4, max: 2, zone: [0.8, 1.3], format: (v) => F.fr(v, 2), caption: "7 j / 28 j" },
                sub: "Zone sûre de 0,8 à 1,3",
            }),
            tile({
                label: "Régularité", value: F.fr(regular * 100), unit: "%",
                hint: "Part des semaines où au moins 4 des 5 sports ont été pratiqués.",
                status: { key: regular >= 0.7 ? "good" : "warning", label: `Série en cours : ${streak} sem.` },
                sub: "des semaines avec ≥ 4 sports pratiqués",
            }),
        ));

        const grid = h("div", { class: "dash-grid" });
        root.append(grid);

        // --- Volume hebdo par sport (empilé)
        {
            const c = card("Volume hebdomadaire par sport", "Heures d'activité par semaine ISO · moyenne mobile 4 semaines", { span: 12 });
            grid.append(c.root);
            const bars = M.SPORTS.map((s) => ({ name: s.label, color: s.color, values: bucketSeries(cur.filter((a) => a.sport_type === s.key), wbks, "week", (a) => a.hours) }));
            const total = weeklyHours;
            const roll = M.rolling(bucketSeries(ctx.all, allW, "week", (a) => a.hours), 4).slice(-wbks.length);
            c.setLegend([...M.SPORTS.map((s) => ({ name: s.label, color: s.color })), { name: "Moyenne mobile 4 sem.", color: NEUTRAL_LINE, line: true }]);
            c.setTable(V.bandChart(c.body, {
                labels: bucketLabels(wbks, "week"), tipLabels: bucketTips(wbks, "week"),
                bars, capsule: true, lines: [{ name: "Moyenne mobile 4 sem.", color: NEUTRAL_LINE, values: roll, glow: true }],
                yFormat: (v) => F.fr(v, v % 1 ? 1 : 0) + " h", height: chartH(260),
            }));
            void total;
        }

        // --- PMC
        {
            const c = card("Forme, fatigue & fraîcheur", "Modèle impulsion-réponse (Banister) sur la charge TRIMP tous sports confondus", { span: 8 });
            grid.append(c.root);
            const win = pm.filter((p) => p.date >= ctx.from);
            const labels = win.map((p) => shortDate(p.date));
            const tips = win.map((p) => p.date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" }));
            c.setLegend([
                { name: "Forme de fond (CTL 42 j)", color: NEUTRAL_LINE, line: true },
                { name: "Fatigue (ATL 7 j)", color: "#efa3bd", line: true },
                { name: "Fraîcheur (TSB) +", color: accent() },
                { name: "Fraîcheur (TSB) −", color: NEG },
            ]);
            const top = h("div", {}), bottom = h("div", { class: "dash-subchart" });
            c.body.append(top, h("div", { class: "dash-subchart-label" }, "Fraîcheur (TSB)"), bottom);
            const t1 = V.bandChart(top, {
                labels, tipLabels: tips,
                lines: [
                    { name: "Forme de fond (CTL)", color: NEUTRAL_LINE, values: win.map((p) => p.ctl), area: true },
                    { name: "Fatigue (ATL)", color: "#efa3bd", values: win.map((p) => p.atl) },
                ],
                yMin: 0, yFormat: (v) => F.fr(v), height: 200,
            });
            V.bandChart(bottom, {
                labels, tipLabels: tips, stacked: false,
                bars: [
                    { name: "Fraîcheur +", color: accent(), values: win.map((p) => (p.tsb >= 0 ? p.tsb : 0)) },
                    { name: "Fraîcheur −", color: NEG, values: win.map((p) => (p.tsb < 0 ? p.tsb : 0)) },
                ],
                yFormat: (v) => F.signed(v), height: 110, tickCount: 2,
            });
            t1.table.head.push("Fraîcheur (TSB)");
            t1.table.rows.forEach((r, i) => r.push(F.signed(win[i].tsb)));
            c.setTable(t1.table);
        }

        // --- Répartition
        {
            const c = card("Répartition du temps", "Part de chaque sport dans le volume horaire", { span: 4 });
            grid.append(c.root);
            const rows = M.SPORTS.map((s) => {
                const a = cur.filter((x) => x.sport_type === s.key);
                const hh = M.sum(a, (x) => x.hours);
                return { label: s.label, value: hh, color: s.color, note: `${F.fr((100 * hh) / (hours || 1))} % · ${a.length} séance${a.length > 1 ? "s" : ""}` };
            });
            const ringHost = h("div", {});
            c.body.append(ringHost);
            c.setTable(V.rings(ringHost, {
                items: rows.map((r) => ({ label: r.label, value: r.value, color: r.color, note: `${F.fr(r.value, 0)} h` })),
                centerValue: `${F.fr(hours, 0)} h`, centerLabel: "au total",
            }));
            const loadRows = M.SPORTS.map((s) => ({ s, l: M.sum(cur.filter((x) => x.sport_type === s.key), (x) => x.load) }));
            const totalLoad = M.sum(loadRows, (r) => r.l) || 1;
            const ratio = loadRows.map((r) => ({ ...r, share: r.l / totalLoad, hshare: M.sum(cur.filter((x) => x.sport_type === r.s.key), (x) => x.hours) / (hours || 1) }));
            const intense = ratio.slice().sort((a, b) => b.share / (b.hshare || 1) - a.share / (a.hshare || 1))[0];
            c.body.append(h("p", { class: "dash-footnote" },
                `${intense.s.label} : ${F.fr(intense.hshare * 100)} % du temps mais ${F.fr(intense.share * 100)} % de la charge : le sport le plus « coûteux » par heure.`));
        }

        // --- Insights croisés
        renderInsights(grid, ctx, true);

        // --- Calendrier
        {
            const c = card("Calendrier de charge", "Charge TRIMP quotidienne, tous sports", { span: 7 });
            grid.append(c.root);
            const byDay = new Map();
            cur.forEach((a) => { const k = a.day; if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(a); });
            const days = daily.filter((d) => d.date >= ctx.from).map((d) => {
                const list = byDay.get(M.dayKey(d.date)) || [];
                return {
                    date: d.date, value: d.value,
                    label: d.date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }),
                    rows: list.length
                        ? [{ value: F.fr(d.value), label: "TRIMP" }, ...list.map((a) => ({ value: F.duration(a.moving_time_min), label: a.name, color: M.SPORT[a.sport_type].color }))]
                        : [{ value: "Repos", label: "" }],
                };
            });
            const max = Math.max(...days.map((d) => d.value));
            c.setTable(V.calendar(c.body, { days, color: (v) => seqColor(v, max * 0.8), format: (v) => F.fr(v), valueLabel: "TRIMP", monthLabel: (d) => MONTHS[d.getMonth()] }));
            const restDays = days.filter((d) => d.value === 0).length;
            c.body.append(h("div", { class: "dash-scale" },
                h("span", {}, "Repos"), ...SEQ.map((col) => h("span", { class: "dash-scale-swatch", style: `background:${col}` })), h("span", {}, "Charge élevée"),
                h("span", { class: "dash-scale-note" }, `${restDays} jours de repos sur ${days.length}`)));
        }

        // --- Matrice jour × sport
        {
            const c = card("Routine hebdomadaire", "Heures moyennes par jour de la semaine", { span: 5 });
            grid.append(c.root);
            const vals = M.SPORTS.map((s) => DOW.map((_, j) => M.sum(cur.filter((a) => a.sport_type === s.key && (a.date.getDay() + 6) % 7 === j), (a) => a.hours) / weeks));
            const max = Math.max(...vals.flat());
            c.setTable(V.matrix(c.body, {
                rows: M.SPORTS.map((s) => s.label), cols: DOW, values: vals.map((r) => r.map((v) => (v > 0 ? v : null))),
                color: (v) => seqColor(v, max), format: (v) => F.duration(v * 60), showValues: false, valueLabel: "en moyenne / semaine",
            }));
        }

        // --- Corrélations
        {
            // Minimum 26 semaines : en dessous, un r de Pearson n'a pas de sens statistique.
            const nW = Math.max(weeks, 26);
            const cFrom = M.addDays(ctx.end, -nW * 7 + 1);
            const cW = M.buckets(cFrom, ctx.end, "week");
            const cActs = M.inRange(ctx.all, cFrom, ctx.end);
            const c = card("Corrélations entre sports", `Pearson sur les volumes hebdomadaires · ${nW} sem. · bleu = vont ensemble, rouge = se substituent`, { span: 5 });
            grid.append(c.root);
            const series = M.SPORTS.map((s) => bucketSeries(cActs.filter((a) => a.sport_type === s.key), cW, "week", (a) => a.hours));
            const labs = M.SPORTS.map((s) => s.label);
            const vals = series.map((x, i) => series.map((y, j) => (i === j ? null : M.pearson(x, y))));
            c.setTable(V.matrix(c.body, {
                rows: labs, cols: labs.map((l) => l.slice(0, 4) + "."), values: vals, labelWidth: 74,
                color: divColor, format: (v) => F.fr(v, 2), showValues: true, labelInk: (v) => (Math.abs(v) >= 0.6 ? "#0b0b0b" : "#fff"),
                cellTitle: (i, j) => `${labs[i]} × ${labs[j]}`, valueLabel: "r de Pearson",
            }));
            c.body.append(h("p", { class: "dash-footnote" }, `n = ${cW.length} semaines. Corrélation ≠ causalité : les semaines de vacances (plus de natation, pas de tennis) pèsent fortement. Les effets causaux sont isolés dans les analyses croisées.`));
        }

        // --- Zones FC
        {
            const c = card("Intensité par sport", "Répartition du temps par zone cardiaque (% FC max)", { span: 7 });
            grid.append(c.root);
            c.setLegend(ZONES.map((z) => ({ name: z.name, color: z.color })));
            const rows = M.SPORTS.map((s) => ({
                label: s.label,
                values: [0, 1, 2, 3, 4].map((z) => M.sum(cur.filter((a) => a.sport_type === s.key), (a) => a.hr_zones_min[z])),
            })).filter((r) => M.sum(r.values) > 0);
            c.setTable(V.hstack(c.body, { rows, keys: ZONES, format: (v) => F.duration(v), valueLabel: "cumulés" }));
        }

        renderActivities(grid, ctx, "Dernières activités");
    }

    // =====================================================================
    // Analyses croisées (le cœur « data » du dashboard)
    // =====================================================================
    function renderInsights(grid, ctx, isAll) {
        const S = window.AltarunStudio;
        if (!S) return;
        const items = state.pins.map((p, i) => ({ p, i })).filter(({ p }) => p.visual === "compare");
        const c = card("Comparaisons", isAll ? "Construites dans le Studio KPI, recalculées sur la période" : `Facteurs qui influencent : ${M.SPORT[state.sport] ? M.SPORT[state.sport].label.toLowerCase() : "la course"}`, { span: 12 });
        const restore = h("button", { type: "button", class: "dash-link-btn", onclick: () => {
            state.pins = state.pins.filter((p) => p.visual !== "compare").concat(defaultPins()); savePins(); update();
        } }, "Restaurer par défaut");
        const addBtn = h("button", { type: "button", class: "dash-btn primary small", onclick: () => openStudio(null) }, "+ Nouvelle analyse");
        c.root.querySelector(".dash-card-head").append(h("div", { class: "dash-head-actions" }, restore, addBtn));
        const cards = items.map(({ p, i }) => S.renderInsightCard(p, ctx.cur, ctx, h, {
            color: accent(),
            actions: h("div", { class: "dash-insight-actions" },
                h("button", { type: "button", class: "dash-icon-btn", title: "Modifier dans le Studio", "aria-label": `Modifier ${p.title}`, onclick: () => openStudio(i) }, "✎"),
                h("button", { type: "button", class: "dash-icon-btn", title: "Retirer du dashboard", "aria-label": `Retirer ${p.title}`, onclick: () => { state.pins.splice(i, 1); savePins(); update(); } }, "×")),
        }));
        const add = h("button", { type: "button", class: "dash-insight dash-insight-add", onclick: () => openStudio(null) },
            h("span", { class: "dash-insight-add-icon", "aria-hidden": "true" }, "+"),
            h("strong", {}, "Nouvelle analyse croisée"),
            h("span", {}, "Construire une comparaison dans le Studio KPI"));
        // La tuile d'ajout ne sert que d'état vide ; sinon le bouton d'en-tête suffit.
        c.body.append(h("div", { class: "dash-insights" }, cards.length ? cards : add));
        grid.append(c.root);
    }

    // =====================================================================
    // Vues par sport
    // =====================================================================
    function weeklyVolumeCard(grid, ctx, sport, opts = {}) {
        const s = M.SPORT[sport];
        const isKm = opts.km;
        const f = isKm ? (a) => a.distance_km || 0 : (a) => a.hours;
        const allW = M.buckets(DATA.first, ctx.end, ctx.grain);
        const sportAll = ctx.all.filter((a) => a.sport_type === sport);
        const vals = bucketSeries(ctx.cur, ctx.bks, ctx.grain, f);
        const roll = ctx.grain === "week" ? M.rolling(bucketSeries(sportAll, allW, "week", f), 4).slice(-ctx.bks.length) : null;
        const unit = isKm ? " km" : " h";
        const c = card(ctx.grain === "week" ? `Volume hebdomadaire · ${s.label}` : `Volume quotidien · ${s.label}`,
            `${isKm ? "Kilomètres" : "Heures"} par ${ctx.grain === "week" ? "semaine" : "jour"}${roll ? " · moyenne mobile 4 sem." : ""}`, { span: opts.span || 8 });
        grid.append(c.root);
        const legend = [{ name: s.label, color: "rgba(255,255,255,0.75)" }, { name: "Dernière semaine", color: accent() }];
        if (roll) legend.push({ name: "Moyenne mobile 4 sem.", color: accent(), line: true });
        if (ctx.grain === "week") legend.push({ name: s.targetLabel, color: NEUTRAL_LINE, line: true, dashed: true });
        c.setLegend(legend);
        c.setTable(V.bandChart(c.body, {
            labels: bucketLabels(ctx.bks, ctx.grain), tipLabels: bucketTips(ctx.bks, ctx.grain),
            bars: [{ name: s.label, color: s.color, values: vals }],
            capsule: true, highlight: vals.length - 1, accent: accent(),
            lines: roll ? [{ name: "Moyenne mobile 4 sem.", color: accent(), values: roll, glow: true }] : [],
            refs: ctx.grain === "week" ? [{ value: isKm ? s.target : s.target, label: s.targetLabel }] : [],
            yFormat: (v) => F.fr(v, isKm || v % 1 === 0 ? 0 : 1) + unit, height: chartH(250),
        }));
    }

    function zonesCard(grid, ctx, sport, span) {
        const c = card("Intensité cardiaque", "Temps passé par zone (% FC max)", { span: span || 4 });
        grid.append(c.root);
        const z = [0, 1, 2, 3, 4].map((i) => M.sum(ctx.cur, (a) => a.hr_zones_min[i]));
        c.setTable(V.hbars(c.body, {
            rows: ZONES.map((zz, i) => ({ label: zz.name, value: z[i], color: zz.color, note: `${F.fr((100 * z[i]) / (M.sum(z) || 1))} %` })),
            format: (v) => F.duration(v), labelWidth: 96, valueWidth: 120,
        }));
    }

    function trendPoints(points) {
        if (points.length < 4) return null;
        const lr = M.linreg(points.map((p) => p.x), points.map((p) => p.y));
        const xs = [Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x))];
        return { color: NEUTRAL_LINE, points: xs.map((x) => ({ x, y: lr.intercept + lr.slope * x })) };
    }

    // ---------------------------------------------------------------- Course
    function renderRun(root, ctx) {
        const { cur, prev, weeks } = ctx;
        const km = M.sum(cur, (a) => a.distance_km);
        const min = M.sum(cur, (a) => a.moving_time_min);
        const paceS = (min * 60) / (km || 1);
        const prevKm = prev && M.sum(prev, (a) => a.distance_km);
        const prevPace = prev && (M.sum(prev, (a) => a.moving_time_min) * 60) / (prevKm || 1);
        const easy = cur.filter((a) => a.workout_type === "easy" || a.workout_type === "long");
        const prevEasy = prev && prev.filter((a) => a.workout_type === "easy" || a.workout_type === "long");
        const ef = M.mean(easy, M.efficiency), prevEf = prevEasy && M.mean(prevEasy, M.efficiency);
        const allLoad = M.sum(M.inRange(ctx.all, ctx.from, ctx.end), (a) => a.load);
        const wk = bucketSeries(cur, ctx.wbks, "week", (a) => a.distance_km);

        root.append(h("div", { class: "dash-tiles" },
            tile({ label: "Distance hebdo", value: F.fr(km / weeks, 1), unit: "km / sem.", delta: prev && { value: km / weeks - prevKm / weeks, digits: 1, unit: " km", goodWhenUp: true }, sub: `${F.fr(km)} km sur la période · objectif ${M.SPORT.Run.target}`, spark: { values: wk, color: M.SPORT.Run.color } }),
            tile({ label: "Allure moyenne", value: F.pace(paceS), unit: "/ km", delta: prev && { value: paceS - prevPace, digits: 1, unit: " s/km", goodWhenUp: false }, sub: `${F.fr(min / 60 / weeks, 1)} h de course / semaine` }),
            tile({ label: "Sorties", value: F.fr(cur.length), unit: "", delta: prev && { value: cur.length - prev.length, goodWhenUp: true }, sub: `${F.fr(cur.length / weeks, 1)} / semaine · ${cur.filter((a) => ["intervals", "tempo"].includes(a.workout_type)).length} séances qualité` }),
            tile({ label: "Dénivelé positif", value: F.fr(M.sum(cur, (a) => a.elevation_gain_m)), unit: "m D+", delta: prev && { value: pct(M.sum(cur, (a) => a.elevation_gain_m), M.sum(prev, (a) => a.elevation_gain_m)), unit: " %", goodWhenUp: null }, sub: `${F.fr(M.sum(cur, (a) => a.elevation_gain_m) / (km || 1), 1)} m / km` }),
            tile({ label: "Efficacité aérobie", value: F.fr(ef, 3), unit: "m/min/bpm", hint: "EF = vitesse / FC moyenne sur footings et sorties longues. Plus haut = mieux.", delta: prevEf && { value: pct(ef, prevEf), digits: 1, unit: " %", goodWhenUp: true }, sub: `FC moyenne ${F.fr(M.mean(cur, (a) => a.avg_hr))} bpm` }),
            tile({ label: "Part de la charge totale", value: F.fr((100 * M.sum(cur, (a) => a.load)) / (allLoad || 1)), unit: "%", sub: "de ton TRIMP tous sports", status: { key: "good", label: `${F.fr(M.sum(cur, (a) => a.load) / weeks)} TRIMP / sem.` } }),
        ));

        const grid = h("div", { class: "dash-grid" });
        root.append(grid);
        weeklyVolumeCard(grid, ctx, "Run", { km: true, span: 8 });

        // Prédictions
        {
            const c = card("Prédictions de course", "À partir de ta meilleure performance récente (Riegel, corrigé pour le marathon)", { span: 4 });
            grid.append(c.root);
            const pool = M.inRange(ctx.all, M.addDays(ctx.end, -365), ctx.end).filter((a) => a.sport_type === "Run" && a.distance_km >= 5);
            // référence : meilleure « performance équivalente semi » (compétitions + séances qualité)
            const refs = pool.map((a) => ({ a, eq: M.raceTime(a.moving_time_min * 60, a.distance_km, 21.0975) }));
            const ref = refs.filter((r) => r.a.workout_type === "race").sort((x, y) => x.eq - y.eq)[0] || refs.sort((x, y) => x.eq - y.eq)[0];
            if (ref) {
                const t = ref.a.moving_time_min * 60, d = ref.a.distance_km;
                const rows = [["5 km", 5], ["10 km", 10], ["Semi-marathon", 21.0975], ["Marathon", 42.195]].map(([lab, dist]) => {
                    const sec = M.raceTime(t, d, dist);
                    return h("div", { class: "dash-pred-row" }, h("span", { class: "dash-pred-label" }, lab), h("strong", {}, F.hms(sec)), h("span", { class: "dash-pred-pace" }, F.pace(sec / dist) + "/km"));
                });
                c.body.append(h("div", { class: "dash-pred" }, rows),
                    h("p", { class: "dash-footnote" }, `Référence : ${ref.a.name} du ${ref.a.date.toLocaleDateString("fr-FR")}, ${F.fr(d, 1)} km en ${F.hms(t)}. Marathon : extrapolation, à confirmer par des sorties longues de 30 km et plus.`));
                c.setTable({ head: ["Distance", "Temps prédit", "Allure"], rows: [["5 km", 5], ["10 km", 10], ["Semi", 21.0975], ["Marathon", 42.195]].map(([l, dist]) => { const s = M.raceTime(t, d, dist); return [l, F.hms(s), F.pace(s / dist)]; }) });
            }
        }

        // Allure × FC
        {
            const c = card("Allure vs fréquence cardiaque", "Chaque point = une sortie · en bas à droite = rapide et économique", { span: 6 });
            grid.append(c.root);
            const groups = [
                { name: "Endurance", color: accent(), types: ["easy", "long"] },
                { name: "Qualité (fractionné, tempo)", color: NEG, types: ["intervals", "tempo"] },
                { name: "Compétition", color: "rgba(255,255,255,0.85)", types: ["race"] },
            ];
            const series = groups.map((g) => ({
                name: g.name, color: g.color,
                points: cur.filter((a) => g.types.includes(a.workout_type)).map((a) => ({ x: a.avg_hr, y: a.avg_pace_s_per_km, title: `${a.name} · ${shortDate(a.date)}` })),
            })).filter((s) => s.points.length);
            c.setLegend(series.map((s) => ({ name: s.name, color: s.color })));
            c.setTable(V.scatter(c.body, { series, invertY: true, xFormat: (v) => F.fr(v) + " bpm", yFormat: F.pace, xLabel: "FC moyenne", yLabel: "Allure", height: 270 }));
        }

        // Tendance EF
        {
            const c = card("Progression de l'efficacité aérobie", "EF des footings et sorties longues · droite = tendance", { span: 6 });
            grid.append(c.root);
            const pts = easy.map((a) => ({ x: a.date.getTime(), y: M.efficiency(a), title: `${a.name} · ${shortDate(a.date)}` }));
            if (pts.length) {
                c.setLegend([{ name: "Sortie", color: M.SPORT.Run.color }, { name: "Tendance (régression linéaire)", color: NEUTRAL_LINE, line: true }]);
                c.setTable(V.scatter(c.body, {
                    series: [{ name: "Sortie", color: M.SPORT.Run.color, points: pts }], trend: trendPoints(pts),
                    xTicks: monthTicks(ctx.from, ctx.end), xFormat: monthTick, yFormat: (v) => F.fr(v, 3), xLabel: "Date", yLabel: "EF", height: 270,
                }));
            }
        }

        // Types de séance
        {
            const c = card("Structure de l'entraînement", "Kilomètres par type de séance", { span: 4 });
            grid.append(c.root);
            const rows = Object.entries(RUN_TYPES).map(([k, lab]) => {
                const a = cur.filter((x) => x.workout_type === k);
                return { label: lab, value: M.sum(a, (x) => x.distance_km), color: M.SPORT.Run.color, note: a.length ? `${F.pace(M.sum(a, (x) => x.moving_time_min) * 60 / M.sum(a, (x) => x.distance_km))}/km` : "" };
            }).filter((r) => r.value > 0);
            c.setTable(V.hbars(c.body, { rows, format: (v) => F.fr(v) + " km", labelWidth: 100 }));
        }
        zonesCard(grid, ctx, "Run", 4);
        {
            const c = card("Records & compétitions", "Courses officielles · 24 derniers mois · RP = record personnel", { span: 4 });
            grid.append(c.root);
            const races = M.inRange(ctx.all, M.addDays(ctx.end, -730), ctx.end).filter((a) => a.sport_type === "Run" && a.workout_type === "race").reverse();
            const best = {};
            races.forEach((r) => { const k = r.distance_km.toFixed(1); if (!best[k] || r.moving_time_min < best[k].moving_time_min) best[k] = r; });
            c.body.append(h("div", { class: "dash-list" }, races.map((r) => h("div", { class: "dash-list-row" },
                h("div", {}, h("strong", {}, r.name, best[r.distance_km.toFixed(1)] === r ? h("span", { class: "dash-rp" }, "RP") : null), h("span", { class: "dash-muted" }, r.date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }))),
                h("div", { class: "dash-list-right" }, h("strong", {}, F.hms(r.moving_time_min * 60)), h("span", { class: "dash-muted" }, F.pace(r.avg_pace_s_per_km) + "/km"))))));
        }
        renderInsights(grid, ctx, false);
        renderActivities(grid, ctx, "Dernières sorties");
    }

    // ---------------------------------------------------------------- Tennis
    function renderTennis(root, ctx) {
        const { cur, prev, weeks } = ctx;
        const hours = M.sum(cur, (a) => a.hours);
        const matches = cur.filter((a) => a.workout_type === "match");
        const wins = matches.filter((a) => a.result === "W").length;
        const prevM = prev && prev.filter((a) => a.workout_type === "match");
        const prevRate = prevM && prevM.length ? prevM.filter((a) => a.result === "W").length / prevM.length : null;
        const rate = matches.length ? wins / matches.length : null;
        const hrMatch = M.mean(matches, (a) => a.avg_hr), hrTrain = M.mean(cur.filter((a) => a.workout_type === "training"), (a) => a.avg_hr);

        root.append(h("div", { class: "dash-tiles" },
            tile({ label: "Temps de jeu", value: F.fr(hours / weeks, 1), unit: "h / sem.", delta: prev && { value: hours / weeks - M.sum(prev, (a) => a.hours) / weeks, digits: 1, unit: " h", goodWhenUp: true }, sub: `${F.fr(hours, 0)} h sur la période · objectif ${M.SPORT.Tennis.target} h`, spark: { values: bucketSeries(cur, ctx.wbks, "week", (a) => a.hours), color: M.SPORT.Tennis.color } }),
            tile({ label: "Séances", value: F.fr(cur.length), unit: "", delta: prev && { value: cur.length - prev.length, goodWhenUp: true }, sub: `${F.duration(M.mean(cur, (a) => a.moving_time_min))} en moyenne` }),
            tile({ label: "Bilan en match", value: `${wins} V · ${matches.length - wins} D`, unit: "", sub: `${matches.length} matchs joués`, delta: prevM && { value: matches.length - prevM.length, goodWhenUp: true } }),
            tile({ label: "Taux de victoire", value: F.fr(rate * 100), unit: "%", delta: prevRate != null && rate != null && { value: (rate - prevRate) * 100, unit: " pts", goodWhenUp: true }, sub: "sur les matchs de la période" }),
            tile({ label: "Intensité match vs entraînement", value: F.signed(hrMatch - hrTrain, 0), unit: "bpm", sub: `Match ${F.fr(hrMatch)} bpm · entraînement ${F.fr(hrTrain)} bpm`, delta: null }),
            tile({ label: "Dépense", value: F.fr(M.sum(cur, (a) => a.calories) / (hours || 1)), unit: "kcal / h", sub: `${F.fr(M.sum(cur, (a) => a.calories))} kcal sur la période`, delta: null }),
        ));
        const grid = h("div", { class: "dash-grid" });
        root.append(grid);
        weeklyVolumeCard(grid, ctx, "Tennis", { span: 8 });
        zonesCard(grid, ctx, "Tennis", 4);

        // Résultats par mois
        {
            const c = card("Résultats par mois", "Victoires et défaites en match", { span: 6 });
            grid.append(c.root);
            const months = [];
            for (let d = new Date(ctx.from.getFullYear(), ctx.from.getMonth(), 1); d <= ctx.end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
            const byM = (res) => months.map((m) => matches.filter((a) => a.result === res && a.date.getMonth() === m.getMonth() && a.date.getFullYear() === m.getFullYear()).length);
            c.setLegend([{ name: "Victoires", color: accent() }, { name: "Défaites", color: NEG }]);
            c.setTable(V.bandChart(c.body, {
                labels: months.map((m) => MONTHS[m.getMonth()]), tipLabels: months.map((m) => `${MONTHS[m.getMonth()]} ${m.getFullYear()}`), stacked: false,
                bars: [{ name: "Victoires", color: accent(), values: byM("W") }, { name: "Défaites", color: NEG, values: byM("L") }],
                yFormat: (v) => F.fr(v), height: 230,
            }));
        }
        // Forme : taux de victoire glissant
        {
            const c = card("Dynamique de victoire", "Taux de victoire glissant sur les 10 derniers matchs", { span: 6 });
            grid.append(c.root);
            const allM = ctx.all.filter((a) => a.sport_type === "Tennis" && a.workout_type === "match");
            const pts = allM.map((a, i) => (i < 9 ? null : { x: a.date.getTime(), y: (allM.slice(i - 9, i + 1).filter((m) => m.result === "W").length / 10) * 100, title: `${a.date.toLocaleDateString("fr-FR")} · ${a.result === "W" ? "Victoire" : "Défaite"} ${a.score}` }))
                .filter((p) => p && p.x >= ctx.from.getTime());
            if (pts.length) c.setTable(V.scatter(c.body, {
                series: [{ name: "Taux de victoire (10 matchs)", color: M.SPORT.Tennis.color, points: pts }], trend: trendPoints(pts),
                xTicks: monthTicks(ctx.from, ctx.end), xFormat: monthTick, yFormat: (v) => F.fr(v) + " %", yLabel: "Victoires", xLabel: "Date", height: 230,
            }));
        }
        {
            const c = card("Derniers matchs", null, { span: 12 });
            grid.append(c.root);
            c.body.append(h("div", { class: "dash-list cols" }, matches.slice(-8).reverse().map((m) => h("div", { class: "dash-list-row" },
                h("div", {}, h("strong", {}, m.score), h("span", { class: "dash-muted" }, m.date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) + " · " + F.duration(m.moving_time_min))),
                statusBadge(m.result === "W" ? { key: "good", label: "Victoire" } : { key: "critical", label: "Défaite" })))));
        }
        renderActivities(grid, ctx, "Dernières séances");
    }

    // ---------------------------------------------------------------- Golf
    function renderGolf(root, ctx) {
        const { cur, prev, weeks } = ctx;
        const hours = M.sum(cur, (a) => a.hours);
        const r18 = cur.filter((a) => a.holes === 18);
        const prev18 = prev && prev.filter((a) => a.holes === 18);
        const weekPlayed = new Set(cur.map((a) => M.dayKey(M.mondayOf(a.date)))).size;
        const allRounds = M.inRange(ctx.all, DATA.first, ctx.end).filter((a) => a.sport_type === "Golf");
        const course = P.get().golf;
        const idx = M.golfIndex(allRounds, course.rating, course.slope);
        const idxPrev = M.golfIndex(allRounds.filter((a) => a.date < ctx.from), course.rating, course.slope);
        const avg = M.mean(r18, (a) => a.strokes), prevAvg = prev18 && prev18.length ? M.mean(prev18, (a) => a.strokes) : null;

        root.append(h("div", { class: "dash-tiles" },
            tile({ label: "Temps de jeu", value: F.fr(hours / weeks, 1), unit: "h / sem.", delta: prev && { value: hours / weeks - M.sum(prev, (a) => a.hours) / weeks, digits: 1, unit: " h", goodWhenUp: true }, sub: "lissé · joué environ 1 semaine sur 2", spark: { values: bucketSeries(cur, ctx.wbks, "week", (a) => a.hours), color: M.SPORT.Golf.color } }),
            tile({ label: "Parcours joués", value: F.fr(cur.length), unit: "", sub: `${r18.length} × 18 trous · ${cur.length - r18.length} × 9 trous`, delta: prev && { value: cur.length - prev.length, goodWhenUp: true } }),
            tile({ label: "Semaines jouées", value: F.fr((100 * weekPlayed) / ctx.wbks.length), unit: "%", sub: `${weekPlayed} semaines sur ${ctx.wbks.length}`, delta: null }),
            tile({ label: "Score moyen 18 trous", value: F.fr(avg, 1), unit: "coups", delta: prevAvg != null && { value: avg - prevAvg, digits: 1, unit: " coups", goodWhenUp: false }, sub: `Par 72 · +${F.fr(avg - 72, 1)} en moyenne` }),
            tile({ label: "Meilleure carte", value: r18.length ? String(Math.min(...r18.map((a) => a.strokes))) : "-", unit: "coups", sub: r18.length ? `le ${r18.slice().sort((a, b) => a.strokes - b.strokes)[0].date.toLocaleDateString("fr-FR")}` : "", delta: null }),
            tile({ label: "Index estimé", value: F.fr(idx, 1), unit: "", hint: `Méthode WHS simplifiée : moyenne des 8 meilleurs différentiels sur les 20 dernières cartes. Parcours de référence du profil : SR ${F.fr(course.rating, 1)} / slope ${course.slope}.`, delta: idxPrev != null && { value: idx - idxPrev, digits: 1, goodWhenUp: false }, sub: "8 meilleurs des 20 derniers 18 trous" }),
        ));
        const grid = h("div", { class: "dash-grid" });
        root.append(grid);
        weeklyVolumeCard(grid, ctx, "Golf", { span: 8 });
        zonesCard(grid, ctx, "Golf", 4);
        {
            const c = card("Évolution du score", "Cartes 18 trous · droite = tendance", { span: 7 });
            grid.append(c.root);
            const pts = r18.map((a) => ({ x: a.date.getTime(), y: a.strokes, title: `${a.name} · ${a.date.toLocaleDateString("fr-FR")}` }));
            if (pts.length) {
                c.setLegend([{ name: "Carte 18 trous", color: M.SPORT.Golf.color }, { name: "Tendance", color: NEUTRAL_LINE, line: true }]);
                c.setTable(V.scatter(c.body, { series: [{ name: "Carte", color: M.SPORT.Golf.color, points: pts }], trend: trendPoints(pts), xTicks: monthTicks(ctx.from, ctx.end), xFormat: monthTick, yFormat: (v) => F.fr(v), yLabel: "Coups", xLabel: "Date", height: 250 }));
            }
        }
        {
            const c = card("Golf & récupération", "Le golf compte peu en charge, mais occupe le week-end", { span: 5 });
            grid.append(c.root);
            const perH = M.sum(cur, (a) => a.load) / (hours || 1);
            const runAll = M.inRange(ctx.all, ctx.from, ctx.end).filter((a) => a.sport_type === "Run");
            const runPerH = M.sum(runAll, (a) => a.load) / (M.sum(runAll, (a) => a.hours) || 1);
            c.body.append(h("div", { class: "dash-kv" },
                kv("Charge par heure (TRIMP)", `${F.fr(perH)} vs ${F.fr(runPerH)} en course`),
                kv("Pas par parcours 18 trous", F.fr(M.mean(r18, (a) => a.steps))),
                kv("Distance marchée", `${F.fr(M.sum(cur, (a) => a.distance_km), 0)} km`),
                kv("FC moyenne", `${F.fr(M.mean(cur, (a) => a.avg_hr))} bpm`),
                kv("Dépense", `${F.fr(M.sum(cur, (a) => a.calories))} kcal`)));
        }
        renderActivities(grid, ctx, "Derniers parcours");
    }
    const kv = (k, v) => h("div", { class: "dash-kv-row" }, h("span", { class: "dash-muted" }, k), h("strong", {}, v));

    // ---------------------------------------------------------------- Natation
    function renderSwim(root, ctx) {
        const { cur, prev, weeks } = ctx;
        const km = M.sum(cur, (a) => a.distance_km);
        const hours = M.sum(cur, (a) => a.hours);
        const p100 = M.mean(cur, (a) => a.pace_s_per_100m), prevP = prev && prev.length ? M.mean(prev, (a) => a.pace_s_per_100m) : null;
        const sw = M.mean(cur, (a) => a.swolf), prevSw = prev && prev.length ? M.mean(prev, (a) => a.swolf) : null;
        root.append(h("div", { class: "dash-tiles" },
            tile({ label: "Temps dans l'eau", value: F.fr(hours / weeks, 1), unit: "h / sem.", delta: prev && { value: hours / weeks - M.sum(prev, (a) => a.hours) / weeks, digits: 1, unit: " h", goodWhenUp: true }, sub: `objectif ${F.fr(M.SPORT.Swim.target, 1)} h`, spark: { values: bucketSeries(cur, ctx.wbks, "week", (a) => a.hours), color: M.SPORT.Swim.color } }),
            tile({ label: "Distance", value: F.fr(km / weeks, 2), unit: "km / sem.", delta: prev && { value: pct(km, M.sum(prev, (a) => a.distance_km)), unit: " %", goodWhenUp: true }, sub: `${F.fr(km, 1)} km sur la période` }),
            tile({ label: "Allure de nage", value: F.pace(p100), unit: "/ 100 m", delta: prevP && { value: p100 - prevP, digits: 1, unit: " s", goodWhenUp: false }, sub: "temps de nage effectif" }),
            tile({ label: "SWOLF moyen", value: F.fr(sw, 1), unit: "", hint: "Coups de bras + secondes par longueur de 25 m. Plus bas = plus efficace.", delta: prevSw && { value: sw - prevSw, digits: 1, goodWhenUp: false }, sub: "bassin 25 m" }),
            tile({ label: "Séances", value: F.fr(cur.length), unit: "", delta: prev && { value: cur.length - prev.length, goodWhenUp: true }, sub: `${F.fr(M.mean(cur, (a) => a.distance_km * 1000), 0)} m par séance` }),
            tile({ label: "FC moyenne", value: F.fr(M.mean(cur, (a) => a.avg_hr)), unit: "bpm", sub: "sport porté : récupération active", delta: null }),
        ));
        const grid = h("div", { class: "dash-grid" });
        root.append(grid);
        weeklyVolumeCard(grid, ctx, "Swim", { span: 8 });
        zonesCard(grid, ctx, "Swim", 4);
        const pts = (f) => cur.map((a) => ({ x: a.date.getTime(), y: f(a), title: `${a.name} · ${a.date.toLocaleDateString("fr-FR")}` }));
        {
            const c = card("Allure / 100 m", "Par séance · droite = tendance", { span: 6 });
            grid.append(c.root);
            const p = pts((a) => a.pace_s_per_100m);
            if (p.length) c.setTable(V.scatter(c.body, { series: [{ name: "Séance", color: M.SPORT.Swim.color, points: p }], trend: trendPoints(p), invertY: true, xTicks: monthTicks(ctx.from, ctx.end), xFormat: monthTick, yFormat: F.pace, yLabel: "/100 m", xLabel: "Date", height: 240 }));
        }
        {
            const c = card("Efficacité de nage (SWOLF)", "Plus bas = moins de coups de bras pour le même temps", { span: 6 });
            grid.append(c.root);
            const p = pts((a) => a.swolf);
            if (p.length) c.setTable(V.scatter(c.body, { series: [{ name: "Séance", color: M.SPORT.Swim.color, points: p }], trend: trendPoints(p), invertY: true, xTicks: monthTicks(ctx.from, ctx.end), xFormat: monthTick, yFormat: (v) => F.fr(v, 0), yLabel: "SWOLF", xLabel: "Date", height: 240 }));
        }
        renderActivities(grid, ctx, "Dernières séances");
    }

    // ---------------------------------------------------------------- Escalade
    const GRADES = ["5c", "6a", "6a+", "6b", "6b+", "6c", "6c+", "7a"];
    function renderClimb(root, ctx) {
        const { cur, prev, weeks } = ctx;
        const hours = M.sum(cur, (a) => a.hours);
        const maxI = cur.length ? Math.max(...cur.map((a) => a.max_grade_index)) : null;
        const prevMax = prev && prev.length ? Math.max(...prev.map((a) => a.max_grade_index)) : null;
        const sends = M.sum(cur, (a) => a.problems_sent), att = M.sum(cur, (a) => a.attempts);
        const rate = att ? sends / att : null;
        const prevRate = prev && prev.length ? M.sum(prev, (a) => a.problems_sent) / M.sum(prev, (a) => a.attempts) : null;
        root.append(h("div", { class: "dash-tiles" },
            tile({ label: "Temps de grimpe", value: F.fr(hours / weeks, 1), unit: "h / sem.", delta: prev && { value: hours / weeks - M.sum(prev, (a) => a.hours) / weeks, digits: 1, unit: " h", goodWhenUp: true }, sub: `objectif ${F.fr(M.SPORT.RockClimbing.target, 1)} h`, spark: { values: bucketSeries(cur, ctx.wbks, "week", (a) => a.hours), color: M.SPORT.RockClimbing.color } }),
            tile({ label: "Séances", value: F.fr(cur.length), unit: "", delta: prev && { value: cur.length - prev.length, goodWhenUp: true }, sub: `${F.duration(M.mean(cur, (a) => a.moving_time_min))} en moyenne` }),
            tile({ label: "Niveau max", value: maxI != null ? GRADES[maxI] : "-", unit: "Font.", delta: prevMax != null && maxI != null && { value: maxI - prevMax, unit: " cran(s)", goodWhenUp: true }, sub: "bloc le plus dur enchaîné" }),
            tile({ label: "Blocs réussis", value: F.fr(sends), unit: "", delta: prev && { value: pct(sends, M.sum(prev, (a) => a.problems_sent)), unit: " %", goodWhenUp: true }, sub: `${F.fr(sends / (cur.length || 1), 1)} par séance` }),
            tile({ label: "Taux de réussite", value: F.fr(rate * 100), unit: "%", delta: prevRate && { value: (rate - prevRate) * 100, unit: " pts", goodWhenUp: true }, sub: `${F.fr(att)} essais` }),
            tile({ label: "FC moyenne", value: F.fr(M.mean(cur, (a) => a.avg_hr)), unit: "bpm", sub: "effort intermittent (pics en Z4)", delta: null }),
        ));
        const grid = h("div", { class: "dash-grid" });
        root.append(grid);
        weeklyVolumeCard(grid, ctx, "RockClimbing", { span: 8 });
        zonesCard(grid, ctx, "RockClimbing", 4);
        {
            const c = card("Progression de niveau", "Bloc le plus dur enchaîné par séance (cotation Fontainebleau)", { span: 7 });
            grid.append(c.root);
            const p = cur.map((a) => ({ x: a.date.getTime(), y: a.max_grade_index, title: `${a.max_grade} · ${a.date.toLocaleDateString("fr-FR")}` }));
            if (p.length) c.setTable(V.scatter(c.body, { series: [{ name: "Séance", color: M.SPORT.RockClimbing.color, points: p }], trend: trendPoints(p), xTicks: monthTicks(ctx.from, ctx.end), xFormat: monthTick, yFormat: (v) => GRADES[Math.round(v)] || "", yLabel: "Niveau", xLabel: "Date", height: 250 }));
        }
        {
            const c = card("Volume de blocs", "Réussites et essais par mois", { span: 5 });
            grid.append(c.root);
            const months = [];
            for (let d = new Date(ctx.from.getFullYear(), ctx.from.getMonth(), 1); d <= ctx.end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
            const by = (f) => months.map((m) => M.sum(cur.filter((a) => a.date.getMonth() === m.getMonth() && a.date.getFullYear() === m.getFullYear()), f));
            c.setLegend([{ name: "Blocs réussis", color: M.SPORT.RockClimbing.color }, { name: "Essais ratés", color: "rgba(255,255,255,0.16)" }]);
            c.setTable(V.bandChart(c.body, {
                labels: months.map((m) => MONTHS[m.getMonth()]),
                bars: [{ name: "Blocs réussis", color: M.SPORT.RockClimbing.color, values: by((a) => a.problems_sent) }, { name: "Essais ratés", color: "rgba(255,255,255,0.16)", values: by((a) => a.attempts - a.problems_sent) }],
                yFormat: (v) => F.fr(v), height: 250,
            }));
        }
        renderActivities(grid, ctx, "Dernières séances");
    }

    // ---------------------------------------------------------------- tableau d'activités
    function renderActivities(grid, ctx, title) {
        const acts = state.sport === "all" ? ctx.all : ctx.all.filter((a) => a.sport_type === state.sport);
        const c = card(title, "12 plus récentes, semaine en cours incluse", { span: 12 });
        grid.append(c.root);
        const rows = acts.slice(-12).reverse();
        const detail = (a) => {
            if (a.sport_type === "Run") return `${F.fr(a.distance_km, 1)} km · ${F.pace(a.avg_pace_s_per_km)}/km`;
            if (a.sport_type === "Swim") return `${F.fr(a.distance_km * 1000)} m · SWOLF ${F.fr(a.swolf, 0)}`;
            if (a.sport_type === "Golf") return `${a.strokes} coups (par ${a.par})`;
            if (a.sport_type === "Tennis") return a.score ? `${a.result === "W" ? "Victoire" : "Défaite"} ${a.score}` : "Entraînement";
            if (a.sport_type === "RockClimbing") return `${a.problems_sent}/${a.attempts} blocs · max ${a.max_grade}`;
            return "";
        };
        c.body.append(h("div", { class: "dash-table-wrap" }, h("table", { class: "dash-table" },
            h("thead", {}, h("tr", {}, ["Sport", "Activité", "Date", "Durée", "Détail", "FC moy.", "Charge"].map((x) => h("th", {}, x)))),
            h("tbody", {}, rows.map((a) => h("tr", {},
                h("td", {}, h("span", { class: "dash-sport-dot", style: `--c:${M.SPORT[a.sport_type].color}` }), M.SPORT[a.sport_type].label),
                h("td", {}, a.name),
                h("td", {}, a.date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })),
                h("td", { class: "num" }, F.duration(a.moving_time_min)),
                h("td", {}, detail(a)),
                h("td", { class: "num" }, `${a.avg_hr} bpm`),
                h("td", { class: "num" }, F.fr(a.load))))))));
    }

    // =====================================================================
    // Barre d'outils : sport + période
    // =====================================================================
    const S = window.AltarunShell;
    const B = () => window.AltarunBackdrop;
    const svgIcon = (d, cls) => {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
        if (cls) s.setAttribute("class", cls);
        s.innerHTML = d;
        return s;
    };
    const ICON = {
        chevron: '<path d="M7 10l5 5 5-5"/>',
        arrow: '<path d="M8 16L16 8M9.5 8H16v6.5"/>',
        dots: '<circle cx="12" cy="5.5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="18.5" r="1.3"/>',
        check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
        download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    };

    function renderToolbar(host) {
        const sports = [{ key: "all", label: "Tous" }, ...M.SPORTS];
        const seg = h("div", { class: "seg", role: "tablist", "aria-label": "Sport" }, sports.map((s) => h("button", {
            type: "button", role: "tab", class: "seg-btn", "aria-selected": String(state.sport === s.key),
            onclick: () => { state.sport = s.key; update(); },
        }, s.color ? h("span", { class: "dot", style: `--c:${s.color}` }) : null, s.label)));
        const per = PERIODS.find((p) => p.weeks === state.weeks);
        const perBtn = h("button", {
            type: "button", class: "select-btn", "aria-haspopup": "true", "aria-expanded": "false", "aria-label": `Période : ${per.long}`,
            onclick: (e) => periodMenu(e.currentTarget),
        }, per.label, svgIcon(ICON.chevron, "chev"));
        host.replaceChildren(seg, perBtn);
    }

    function periodMenu(anchor) {
        S.popover(anchor, [
            h("div", { class: "popover-title" }, "Période"),
            ...PERIODS.map((p) => h("button", {
                type: "button", class: "menu-item", role: "menuitemradio", "aria-checked": String(p.weeks === state.weeks),
                onclick: () => { S.closePopover(); state.weeks = p.weeks; update(); },
            }, h("span", { class: "menu-text" }, h("b", {}, p.long)), p.weeks === state.weeks ? h("span", { class: "menu-check" }, "✓") : null)),
        ], { cls: "menu", role: "menu" });
    }

    function exportCsv() {
        const ctx = context();
        const cols = ["activity_id", "start_date_local", "sport_type", "name", "workout_type", "distance_km", "moving_time_min", "avg_hr", "max_hr", "calories", "elevation_gain_m"];
        const esc = (v) => (v == null ? "" : /[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
        const lines = [cols.concat("trimp").join(",")].concat(ctx.cur.map((a) => cols.map((c) => esc(a[c])).concat(a.load.toFixed(1)).join(",")));
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = h("a", { href: url, download: `altarun_${state.sport}_${state.weeks}sem.csv` });
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ------------------------------------------------------------- URL partageable
    function syncUrl() {
        try {
            const p = new URLSearchParams(location.search);
            p.set("sport", state.sport); p.set("periode", String(state.weeks));
            if (state.sheet) p.set("panneau", state.sheet); else p.delete("panneau");
            ["vue", "theme"].forEach((k) => p.delete(k));
            history.replaceState(null, "", `${location.pathname}?${p.toString()}`);
        } catch (e) { /* iframe sandboxée, file:// … */ }
    }

    // =====================================================================
    // Panneaux détaillés (feuilles coulissantes)
    // =====================================================================
    const KPI_SHEET = { key: "kpi", label: "Indicateurs", title: "Tous les indicateurs", tiles: true };
    const cardio = (extra = []) => ({ key: "cardio", label: "Cardio", title: "Intensité cardiaque", cards: ["Intensité cardiaque", ...extra] });
    const SHEETS = {
        all: [
            KPI_SHEET,
            { key: "forme", label: "Forme", title: "Forme & charge", cards: ["Forme, fatigue & fraîcheur", "Calendrier de charge"] },
            { key: "sports", label: "Sports", title: "Répartition & intensité", cards: ["Volume hebdomadaire par sport", "Répartition du temps", "Intensité par sport", "Routine hebdomadaire", "Corrélations entre sports"] },
        ],
        Run: [
            KPI_SHEET,
            { key: "perf", label: "Performance", title: "Performance", cards: ["Prédictions de course", "Records & compétitions", "Structure de l'entraînement"] },
            { ...cardio(["Allure vs fréquence cardiaque", "Progression de l'efficacité aérobie"]), title: "Allure & cardio" },
        ],
        Tennis: [KPI_SHEET, { key: "matchs", label: "Matchs", title: "Matchs", cards: ["Résultats par mois", "Dynamique de victoire", "Derniers matchs"] }, cardio()],
        Golf: [KPI_SHEET, { key: "score", label: "Score", title: "Score & index", cards: ["Évolution du score", "Golf & récupération"] }, cardio()],
        Swim: [KPI_SHEET, { key: "technique", label: "Technique", title: "Technique de nage", cards: ["Allure / 100 m", "Efficacité de nage (SWOLF)"] }, cardio()],
        RockClimbing: [KPI_SHEET, { key: "niveau", label: "Niveau", title: "Progression", cards: ["Progression de niveau", "Volume de blocs"] }, cardio()],
    };
    const ACT_TITLES = ["Dernières activités", "Dernières sorties", "Dernières séances", "Derniers parcours"];
    const sheetsFor = (sport) => [
        ...SHEETS[sport],
        { key: "analyses", label: "Analyses", title: "Analyses croisées", special: "analyses" },
        { key: "activites", label: "Activités", title: "Activités récentes", cards: ACT_TITLES, csv: true },
        { key: "studio", label: "Studio KPI", title: "Studio KPI", special: "studio", wide: true },
    ];
    const HOME_TILES = { all: [0, 2, 3, 4], Run: [0, 1, 2, 4] };
    const RENDERERS = { all: renderAll, Run: renderRun, Tennis: renderTennis, Golf: renderGolf, Swim: renderSwim, RockClimbing: renderClimb };

    /** Rend un renderer de sport en ne gardant que ce que `mode` autorise. */
    function renderInto(host, mode, ctx) {
        MODE = mode; tileIdx = 0;
        try { RENDERERS[state.sport](host, ctx); } finally { MODE = null; }
        host.querySelectorAll(".is-skip").forEach((n) => n.remove());
        host.querySelectorAll(".dash-tiles, .dash-grid").forEach((n) => { if (!n.children.length) n.remove(); });
    }

    let sheetEl = null, scrimEl = null, lastOpener = null, renderedSheet = null;
    function buildSheet() {
        scrimEl = h("div", { class: "sheet-scrim", onclick: () => closeSheet() });
        sheetEl = h("aside", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title", "aria-hidden": "true" },
            h("header", { class: "sheet-head" },
                h("div", {}, h("h2", { id: "sheet-title" }), h("p", { class: "sheet-sub" })),
                h("div", { class: "sheet-actions" }),
                h("button", { type: "button", class: "round-btn sheet-close", "aria-label": "Fermer le panneau", onclick: () => closeSheet() }, "×")),
            h("div", { class: "sheet-body" }));
        document.getElementById("dash-sheet-host").replaceChildren(scrimEl, sheetEl);
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.sheet && !S.isOpen()) closeSheet(); });
    }
    function openSheet(key, opener) {
        if (opener) lastOpener = opener;
        state.sheet = key;
        update();
        requestAnimationFrame(() => sheetEl.querySelector(".sheet-close").focus({ preventScroll: true }));
    }
    function closeSheet() {
        state.sheet = null; state.editIndex = null;
        update();
        if (lastOpener && document.body.contains(lastOpener)) lastOpener.focus({ preventScroll: true });
    }

    function renderSheet(ctx) {
        const def = state.sheet && sheetsFor(state.sport).find((d) => d.key === state.sheet);
        if (state.sheet && !def) state.sheet = null;
        const open = !!def;
        sheetEl.classList.toggle("open", open);
        sheetEl.classList.toggle("wide", open && !!def.wide);
        sheetEl.setAttribute("aria-hidden", String(!open));
        scrimEl.classList.toggle("open", open);
        document.body.classList.toggle("sheet-open", open);
        const body = sheetEl.querySelector(".sheet-body");
        const actions = sheetEl.querySelector(".sheet-actions");
        if (!open) { body.replaceChildren(); actions.replaceChildren(); renderedSheet = null; return; }
        const keepScroll = renderedSheet === def.key ? body.scrollTop : 0;
        renderedSheet = def.key;
        sheetEl.querySelector("#sheet-title").textContent = def.title;
        const sportLabel = state.sport === "all" ? "Tous les sports" : M.SPORT[state.sport].label;
        const m = DATA.meta;
        sheetEl.querySelector(".sheet-sub").textContent =
            `${sportLabel} · ${PERIODS.find((p) => p.weeks === state.weeks).long} · ${ctx.cur.length} activités · ${m.table || "fct_activities"}, ${F.fr(m.row_count)} lignes`;
        actions.replaceChildren(...(def.csv ? [h("button", { type: "button", class: "ghost-btn", onclick: exportCsv }, svgIcon(ICON.download), "Exporter CSV")] : []));
        body.replaceChildren();
        if (def.special === "studio") {
            window.AltarunStudio.mount(body, {
                h, acts: ctx.cur, ctx, sport: state.sport, pinsCount: state.pins.length, editing: state.editIndex != null,
                onPin: (pin) => {
                    if (state.editIndex != null) state.pins[state.editIndex] = pin; else state.pins.push(pin);
                    savePins();
                    state.editIndex = null;
                    openSheet("analyses");
                },
            });
        } else if (def.special === "analyses") {
            const grid = h("div", { class: "dash-grid" });
            body.append(grid);
            renderInsights(grid, ctx, state.sport === "all");
            renderPins(body, ctx);
        } else {
            renderInto(body, { cardOk: (t) => (def.cards || []).includes(t), tileOk: () => !!def.tiles }, ctx);
        }
        body.scrollTop = keepScroll;
    }

    /** Cartes des KPI épinglés, recalculées avec les filtres courants. */
    function renderPins(body, ctx) {
        const pins = state.pins.map((p, i) => ({ p, i })).filter(({ p }) => p.visual !== "compare");
        if (!pins.length || !window.AltarunStudio) return;
        const grid = h("div", { class: "dash-grid dash-pins" });
        pins.forEach(({ p: pin, i }, k) => {
            const odd = pins.length % 2 === 1 && k === pins.length - 1;
            const c = card(pin.title, "KPI personnalisé · Studio", { span: odd ? 12 : 6 });
            const edit = h("button", { type: "button", class: "dash-link-btn", onclick: () => openStudio(i) }, "Modifier");
            const remove = h("button", { type: "button", class: "dash-link-btn", onclick: () => { state.pins.splice(i, 1); savePins(); update(); } }, "Retirer");
            const head = c.root.querySelector(".dash-card-head");
            head.append(h("div", { class: "dash-head-actions" }, head.querySelector(".dash-link-btn"), edit, remove));
            grid.append(c.root);
            requestAnimationFrame(() => {
                const out = window.AltarunStudio.renderVisual(c.body, pin, ctx.cur, ctx, h);
                if (out.table) c.setTable(out.table);
            });
        });
        body.append(grid);
    }

    // =====================================================================
    // Écran d'accueil (une page, format tablette)
    // =====================================================================
    const $ = (id) => document.getElementById(id);
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const dayLabel = (d) => cap(d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }));
    const goalShort = (km) => (Math.abs(km - 21.1) < 0.3 ? "semi" : Math.abs(km - 42.2) < 0.4 ? "marathon" : `${F.fr(km, 0)} km`);
    const roundBtn = (icon, label, onclick, extra = {}) => h("button", { type: "button", class: "round-btn", "aria-label": label, title: label, onclick, ...extra }, svgIcon(icon));

    function panel(cls, title, sub, ...actions) {
        return h("section", { class: `panel ${cls}` },
            h("header", { class: "panel-head" },
                h("div", { class: "panel-titles" }, h("h2", {}, title), sub ? h("p", {}, sub) : null),
                actions.length ? h("div", { class: "panel-actions" }, actions) : null));
    }

    function todayCtx() {
        const pm = M.pmc(M.dailyLoad(DATA.acts, DATA.first, DATA.last));
        const now = pm[pm.length - 1];
        const prof = P.get();
        const today = M.addDays(DATA.last, 1);
        const race = prof.race;
        const days = race ? Math.round((P.raceDate(prof) - today) / M.DAY) : null;
        const goalPace = race && days >= 0 ? race.targetSec / race.distanceKm : null;
        const sync = DATA.meta.generated_at ? new Date(DATA.meta.generated_at) : null;
        return { now, prof, today, days, goalPace, sync, short: race ? goalShort(race.distanceKm) : null };
    }

    function renderGreeting(t) {
        const sub = $("greet-sub");
        if (!sub) return;
        const st = M.tsbStatus(t.now.tsb);
        const syncTxt = t.sync ? ` · synchronisé avec Strava à ${t.sync.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : "";
        const goal = t.goalPace ? `${t.prof.race.name} dans ${t.days} jours · forme ${st.label.toLowerCase()}` : `Forme ${st.label.toLowerCase()} · ${F.fr(DATA.acts.length)} activités`;
        sub.textContent = goal + syncTxt;
    }

    // ------------------------------------------------------------- colonne de droite
    function renderRight(ctx, t) {
        const host = $("home-right");
        host.replaceChildren();
        const per = PERIODS.find((p) => p.weeks === state.weeks);
        const ov = panel("ov", "Vue d'ensemble", `${per.long} · ${ctx.cur.length} activités`,
            roundBtn(ICON.arrow, "Tous les indicateurs", (e) => openSheet("kpi", e.currentTarget)));
        const body = h("div", { class: "ov-body" });
        ov.append(body);
        host.append(ov, nextCard(t), messagesCard(ctx, t));
        const keep = HOME_TILES[state.sport] || [0, 1, 2, 3];
        renderInto(body, { home: true, cardOk: () => false, tileOk: (i) => keep.includes(i) }, ctx);
    }

    /** Hors démo, ou sans objectif : conseil du coach fondé sur la fraîcheur du jour. */
    function adviceCard(t) {
        const tsb = t.now.tsb, coachUrl = S.app().dataset.coachUrl;
        const [title, detail] = tsb < -20
            ? ["Repos ou footing très facile", `Fraîcheur ${F.signed(tsb)} : la fatigue domine, on récupère.`]
            : tsb < 0
                ? ["Footing 45 min en zone 2", `Fraîcheur ${F.signed(tsb)} : phase de charge, on consolide sans forcer.`]
                : ["5 × 1 000 m allure 10 km", `Fraîcheur ${F.signed(tsb)} : tu es frais, bon jour pour une séance de qualité.`];
        return h("section", { class: "panel next" },
            h("div", { class: "next-top" },
                h("div", { class: "next-titles" },
                    h("p", { class: "kicker" }, "Conseil du coach · demain"),
                    h("h2", {}, h("a", { href: coachUrl }, title))),
                h("div", { class: "next-lead" },
                    h("span", { class: "avatar sm ai", "aria-hidden": "true" }, "IA"),
                    h("span", { class: "lead-text" }, h("small", {}, "Proposé par"), h("b", {}, "Coach IA"))),
                h("a", { class: "round-btn", href: coachUrl, "aria-label": "Ouvrir dans le Coach IA", title: "Ouvrir dans le Coach IA" }, svgIcon(ICON.dots))),
            h("p", { class: "next-detail" }, detail),
            t.prof.race ? null : h("button", { type: "button", class: "link-btn", onclick: (e) => P.openEditor({ focus: "race", returnFocus: e.currentTarget }) }, "Définir un objectif de course"));
    }

    /** Prochaine séance du plan (cohérente avec le Coach IA). */
    function nextCard(t) {
        if (!DEMO || !t.goalPace) return adviceCard(t);
        const P_ = {
            Run: { in: 1, title: "Fractionné 4 × 1 000 m", detail: `Allure ${t.short} · ${F.pace(t.goalPace - 2)} à ${F.pace(t.goalPace + 2)}/km · récup 2 min`, steps: 4, unit: "Répétitions" },
            Tennis: { in: 2, title: "Match de championnat", detail: "Simple · 2 sets gagnants · échauffement 20 min", steps: 3, unit: "Sets" },
            Swim: { in: 4, title: "Pyramide 100-400 m", detail: "2 200 m · 1'55\" / 100 m sur les 400", steps: 7, unit: "Séries" },
            Golf: { in: 3, title: "Parcours 18 trous", detail: "Départ 9 h 20 · objectif sous 110 coups", steps: 2, unit: "Neuf trous" },
            RockClimbing: { in: 4, title: "Séance de bloc", detail: "Projet 6c · secteur dévers · 1 h", steps: 5, unit: "Blocs" },
        };
        const p = P_[state.sport] || P_.Run;
        const when = M.addDays(t.today, p.in);
        const coachUrl = S.app().dataset.coachUrl;
        return h("section", { class: "panel next" },
            h("div", { class: "next-top" },
                h("div", { class: "next-titles" },
                    h("p", { class: "kicker" }, `Séance prévue · ${p.in === 1 ? "demain" : dayLabel(when)}`),
                    h("h2", {}, h("a", { href: coachUrl }, p.title))),
                h("div", { class: "next-lead" },
                    h("span", { class: "avatar sm ai", "aria-hidden": "true" }, "IA"),
                    h("span", { class: "lead-text" }, h("small", {}, "Proposée par"), h("b", {}, "Coach IA"))),
                h("a", { class: "round-btn", href: coachUrl, "aria-label": "Ouvrir dans le Coach IA", title: "Ouvrir dans le Coach IA" }, svgIcon(ICON.dots))),
            h("p", { class: "next-detail" }, p.detail),
            h("div", { class: "next-progress" }, h("span", {}, `${p.unit} 0/${p.steps}`), h("span", {}, dayLabel(when))),
            h("div", { class: "next-steps", style: `--n:${p.steps}` }, Array.from({ length: p.steps }, () => h("i", {}))));
    }

    function messagesCard(ctx, t) {
        const coachUrl = S.app().dataset.coachUrl;
        const ac = M.acwrStatus(t.now.acwr);
        const last = DATA.acts[DATA.acts.length - 1];
        const week = DATA.acts.filter((a) => a.date >= M.mondayOf(DATA.last)).length;
        const time = t.sync ? t.sync.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";
        const msgs = [
            { av: "IA", cls: "ai", who: "Coach IA", when: "06:12", text: `Forme ${M.tsbStatus(t.now.tsb).label.toLowerCase()} (TSB ${F.signed(t.now.tsb)}) et ratio ${F.fr(t.now.acwr, 2)}, ${ac.label.toLowerCase()} : feu vert pour la séance de demain.` },
            { av: "S", cls: "strava", who: "Strava", when: time, text: `${week} activités synchronisées cette semaine · dernière : ${last.name.toLowerCase()}.` },
            DEMO ? { av: "UR", cls: "club", who: "UTT Running", when: "hier", text: "Sortie longue collective samedi, 8 h 30 au lac. 14 participants inscrits." } : null,
        ].filter(Boolean);
        return h("section", { class: "panel msgs" },
            h("header", { class: "panel-head" }, h("div", { class: "panel-titles" }, h("h2", {}, "Messages récents")), h("a", { class: "link", href: coachUrl }, "Tout voir")),
            h("div", { class: "msg-list" }, msgs.map((m) => h("div", { class: "msg" },
                h("span", { class: `avatar sm ${m.cls}`, "aria-hidden": "true" }, m.av),
                h("div", { class: "msg-text" }, h("div", { class: "msg-head" }, h("b", {}, m.who), h("time", {}, m.when)), h("p", {}, m.text))))));
    }

    // ------------------------------------------------------------- bas de l'écran
    function renderBottom(ctx) {
        const host = $("home-bottom");
        host.replaceChildren(ringCard(ctx), volumeCard(ctx));
        const rb = host.querySelector(".ring-body");
        V.rings(rb, { ...rb._rings, size: Math.max(116, Math.min(178, rb.clientHeight, rb.clientWidth * 0.52)) });
        // Le graphique prend la hauteur réelle de sa carte (une seule page, rien ne défile)
        const vb = host.querySelector(".vol-body");
        const out = V.bandChart(vb, { ...vb._opts, height: Math.max(110, vb.clientHeight) });
        void out;
    }

    function ringCard(ctx) {
        const isAll = state.sport === "all";
        const c = panel("ring", isAll ? "Répartition" : "Intensité", isAll ? "Temps par sport" : "Temps par zone cardiaque");
        const body = h("div", { class: "ring-body" });
        c.append(body);
        const weeks = ctx.weeks;
        if (isAll) {
            const items = M.SPORTS.map((s) => ({ label: s.label, value: M.sum(ctx.cur.filter((a) => a.sport_type === s.key), (a) => a.hours), color: s.color, note: "" }))
                .filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
            const total = M.sum(items, (x) => x.value);
            const top = items.slice(0, 3);
            const rest = items.slice(3);
            const legend = rest.length ? [...top, { label: "Autres sports", value: M.sum(rest, (x) => x.value), color: "rgba(255,255,255,0.3)" }] : top;
            body._rings = { items: top, legendItems: legend, total, centerValue: `${F.fr(total / weeks, 1)} h`, centerLabel: "par sem.", max: 3 };
        } else {
            const z = [0, 1, 2, 3, 4].map((i) => M.sum(ctx.cur, (a) => a.hr_zones_min[i]));
            const items = [
                { label: "Endurance", value: z[0] + z[1], color: accent(), note: "Z1-Z2" },
                { label: "Tempo", value: z[2], color: "rgba(255,255,255,0.86)", note: "Z3" },
                { label: "Seuil et plus", value: z[3] + z[4], color: "rgba(255,255,255,0.38)", note: "Z4-Z5" },
            ];
            const s = M.SPORT[state.sport];
            const vol = s.unit === "km" ? `${F.fr(M.sum(ctx.cur, (a) => a.distance_km || 0) / weeks, 0)} km` : `${F.fr(M.sum(ctx.cur, (a) => a.hours) / weeks, 1)} h`;
            body._rings = { items, centerValue: vol, centerLabel: "par sem.", max: 3 };
        }
        return c;
    }

    function volumeCard(ctx) {
        const isAll = state.sport === "all";
        const s = isAll ? null : M.SPORT[state.sport];
        const isKm = s && s.unit === "km";
        const f = isKm ? (a) => a.distance_km || 0 : (a) => a.hours;
        const vals = bucketSeries(ctx.cur, ctx.bks, ctx.grain, f);
        const unit = isKm ? " km" : " h";
        const per = ctx.grain === "week" ? "semaine" : "jour";
        const target = sheetsFor(state.sport)[1];
        const c = panel("vol", ctx.grain === "week" ? "Volume hebdomadaire" : "Volume quotidien", `${isKm ? "Kilomètres" : "Heures"} par ${per}${s && ctx.grain === "week" ? ` · ${s.targetLabel.toLowerCase()}` : ""}`,
            h("button", { type: "button", class: "chip-btn", onclick: (e) => periodMenu(e.currentTarget), "aria-haspopup": "true", "aria-expanded": "false" },
                PERIODS.find((p) => p.weeks === state.weeks).label, svgIcon(ICON.chevron, "chev")),
            roundBtn(ICON.arrow, target.title, (e) => openSheet(target.key, e.currentTarget)));
        const body = h("div", { class: "vol-body" });
        body._opts = {
            labels: bucketLabels(ctx.bks, ctx.grain), tipLabels: bucketTips(ctx.bks, ctx.grain),
            bars: [{ name: isAll ? "Volume" : s.label, color: "#ffffff", values: vals }],
            capsule: true, highlight: vals.length - 1, accent: accent(),
            refs: s && ctx.grain === "week" ? [{ value: s.target, label: s.targetLabel }] : [],
            yFormat: (v) => F.fr(v, isKm || v % 1 === 0 ? 0 : 1) + unit, tickCount: 4,
        };
        c.append(body);
        return c;
    }

    // ------------------------------------------------------------- carte + détail
    const VENUES = {
        Tennis: { kind: "tennis", name: "Court 3", sub: "Terre battue", others: [{ label: "Banc des joueurs" }, { label: "Chaise d'arbitre" }] },
        Golf: { kind: "golf", name: "Trou 7", sub: "Green", others: [{ label: "Bunker 3", sub: "Ratissé" }, { label: "Départ 8" }] },
        Swim: { kind: "swim", name: "Ligne 4", sub: "Nage libre", others: [{ label: "Plot 4" }, { label: "Bassin 50 m", sub: "10 lignes" }] },
        RockClimbing: { kind: "climb", name: "Secteur dévers", sub: "6c", others: [{ label: "Circuit bleu" }, { label: "Pignon" }] },
    };

    function featured(ctx) {
        const pool = state.sport === "all" || state.sport === "Run" ? ctx.all.filter((a) => a.sport_type === "Run") : ctx.all.filter((a) => a.sport_type === state.sport);
        const upto = pool.filter((a) => a.date <= M.addDays(ctx.end, 1));
        if (state.sport === "all" || state.sport === "Run") return upto.filter((a) => a.workout_type === "long").slice(-1)[0] || upto.slice(-1)[0];
        return upto.slice(-1)[0];
    }

    function renderMapZone(ctx) {
        const host = $("home-map");
        host.replaceChildren();
        const area = h("div", { class: "map-area" });
        const a = featured(ctx);
        const card = a ? detailCard(ctx, a) : null;
        const pills = h("nav", { class: "sheet-pills", "aria-label": "Analyses détaillées" }, sheetsFor(state.sport).map((d) => h("button", {
            type: "button", class: `sheet-pill${d.key === "studio" ? " studio" : ""}`, "aria-pressed": String(state.sheet === d.key), "data-key": d.key,
            onclick: (e) => (state.sheet === d.key ? closeSheet() : openSheet(d.key, e.currentTarget)),
        }, d.key === "studio" ? h("span", { class: "plus", "aria-hidden": "true" }, "+") : null, d.label)));
        host.append(area, card, pills);
        const bd = B();
        if (!bd) return;
        if (a && a.sport_type === "Run") {
            bd.setScene({ route: { name: RUN_TYPES[a.workout_type] || "Sortie", distance: `${F.fr(a.distance_km, 1)} km`, pace10: `${F.pace(a.avg_pace_s_per_km - 6)}/km`, climb: `${F.fr(a.elevation_gain_m)} m D+` } });
        } else {
            const v = VENUES[state.sport] || null;
            bd.setScene({ venue: v, kind: v ? v.kind : "trail" });
        }
        const thumb = card && card.querySelector(".map-card-thumb");
        if (thumb) {
            const cv = bd.thumbnail(thumb.clientWidth || 240, thumb.clientHeight || 112);
            if (cv) thumb.prepend(cv);
        }
    }

    function detailCard(ctx, a) {
        const sport = M.SPORT[a.sport_type];
        const when = dayLabel(a.date);
        let kind = sport.label, big = "", unit = "", delta = null, meta = "", stats = [], action;
        const sameKind = ctx.all.filter((x) => x.sport_type === a.sport_type && x.workout_type === a.workout_type && x.date >= ctx.from && x !== a);
        if (a.sport_type === "Run") {
            kind = RUN_TYPES[a.workout_type] || "Course";
            big = F.pace(a.avg_pace_s_per_km); unit = "/km";
            const ref = sameKind.length ? M.mean(sameKind, (x) => x.avg_pace_s_per_km) : null;
            if (ref) { const d = a.avg_pace_s_per_km - ref; delta = { good: d <= 0, text: `${d <= 0 ? "↓" : "↑"} ${F.fr(Math.abs(d), 0)} s vs moy.` }; }
            meta = `${F.fr(a.distance_km, 1)} km · ${F.duration(a.moving_time_min)} · ${F.fr(a.elevation_gain_m)} m D+`;
            stats = [["FC", `${a.avg_hr}`], ["EF", F.fr(M.efficiency(a), 2)], ["TRIMP", F.fr(a.load)]];
            action = h("a", { class: "action-pill", href: S.app().dataset.coachUrl }, svgIcon(ICON.check), "Analysée par le coach");
        } else {
            if (a.sport_type === "Tennis") { big = a.score ? (a.result === "W" ? "Victoire" : "Défaite") : "Entraînement"; unit = a.score || ""; kind = a.score ? "Match" : "Tennis"; }
            else if (a.sport_type === "Golf") { big = String(a.strokes); unit = "coups"; delta = { good: false, text: `+${a.strokes - a.par} · par ${a.par}` }; kind = "Parcours"; }
            else if (a.sport_type === "Swim") { big = F.pace((a.moving_time_min * 60) / ((a.distance_km || 1) * 10)); unit = "/100 m"; kind = "Natation"; }
            else if (a.sport_type === "RockClimbing") { big = String(a.max_grade || "-"); unit = "max"; delta = { good: true, text: `${a.problems_sent}/${a.attempts} blocs` }; kind = "Bloc"; }
            meta = `${F.duration(a.moving_time_min)}${a.distance_km ? ` · ${F.fr(a.sport_type === "Swim" ? a.distance_km * 1000 : a.distance_km, a.sport_type === "Swim" ? 0 : 1)} ${a.sport_type === "Swim" ? "m" : "km"}` : ""} · ${F.fr(a.calories || 0)} kcal`;
            stats = [["FC", `${a.avg_hr}`], ["FC max", `${a.max_hr || "-"}`], ["TRIMP", F.fr(a.load)]];
            action = h("button", { type: "button", class: "action-pill", onclick: (e) => openSheet("activites", e.currentTarget) }, svgIcon(ICON.check), "Voir l'historique");
        }
        return h("article", { class: "map-card" },
            h("div", { class: "map-card-thumb" },
                h("span", { class: "chip chip-accent" }, h("span", { class: "dot" }), kind),
                roundBtn(ICON.arrow, "Voir dans les activités", (e) => openSheet("activites", e.currentTarget), { class: "round-btn on-thumb" })),
            h("div", { class: "map-card-body" },
                h("h3", {}, `${when} · ${a.name}`),
                h("p", { class: "muted" }, meta),
                h("div", { class: "big" }, h("span", { class: "big-value" }, big), unit ? h("small", {}, unit) : null,
                    delta ? h("span", { class: `delta ${delta.good ? "good" : "bad"}` }, delta.text) : null),
                h("div", { class: "stats" }, stats.map(([k, v]) => h("span", {}, k, " ", h("b", {}, v)))),
                action));
    }

    // ------------------------------------------------------------- recherche
    function searchProvider(q, norm) {
        const out = [];
        sheetsFor(state.sport).forEach((d) => {
            if (norm(`${d.title} ${d.label}`).includes(q)) out.push({ kind: "Panneau", label: d.title, run: () => openSheet(d.key) });
        });
        [{ key: "all", label: "Tous les sports" }, ...M.SPORTS].forEach((s) => {
            if (norm(s.label).includes(q)) out.push({ kind: "Sport", label: s.label, sub: "Filtrer le tableau de bord", run: () => { state.sport = s.key; update(); } });
        });
        state.pins.forEach((p) => { if (norm(p.title || "").includes(q)) out.push({ kind: "Analyse", label: p.title, run: () => openSheet("analyses") }); });
        DATA.acts.slice(-160).reverse().forEach((a) => {
            const dl = a.date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
            if (norm(`${a.name} ${M.SPORT[a.sport_type].label} ${dl}`).includes(q)) {
                out.push({ kind: "Séance", label: a.name, sub: `${M.SPORT[a.sport_type].label} · ${dl}`, run: () => { state.sport = a.sport_type; openSheet("activites"); } });
            }
        });
        return out;
    }

    // ------------------------------------------------------------- cycle de rendu
    function update() {
        syncUrl();
        V.hideTip();
        S.closePopover();
        const ctx = context();
        const t = todayCtx();
        renderToolbar($("dash-toolbar"));
        renderGreeting(t);
        renderRight(ctx, t);
        renderBottom(ctx);
        renderMapZone(ctx);
        renderSheet(ctx);
    }

    async function init() {
        const root = $("dashboard");
        if (!root) return;
        const p = new URLSearchParams(location.search);
        if (p.get("sport") && (p.get("sport") === "all" || M.SPORT[p.get("sport")])) state.sport = p.get("sport");
        if (PERIODS.some((x) => String(x.weeks) === p.get("periode"))) state.weeks = Number(p.get("periode"));
        if (sheetsFor(state.sport).some((d) => d.key === p.get("panneau"))) state.sheet = p.get("panneau");
        const T = window.AltarunTheme;
        const W = window.AltarunWeather;
        // Météo d'abord (cache de session ou 1,2 s max) : le fond s'affiche directement dans la bonne ambiance
        const weatherReady = W ? Promise.race([W.load(), new Promise((r) => setTimeout(r, 1200))]) : Promise.resolve();
        S.init();
        try {
            const [payload] = await Promise.all([
                window.ALTARUN_DATA || fetch(root.dataset.source, { credentials: "same-origin" }).then((r) => r.json()),
                weatherReady,
            ]);
            buildSheet();
            const bd = B();
            if (bd) {
                bd.init(S.app());
                bd.setArea(() => {
                    const m = document.querySelector("#home-map .map-area");
                    if (!m) return null;
                    const r = S.appRect(m);
                    return r.w > 120 && r.h > 120 ? r : null;
                });
                // Pluie / neige / feuilles : de l'accueil jusqu'aux cartes du bas, hors colonne de droite
                bd.setFxArea(() => {
                    const g = document.querySelector(".greeting"), z = $("home-map");
                    if (!g || !z) return null;
                    const a = S.appRect(g), b = S.appRect(z);
                    return b.w > 120 ? { x: b.x - 12, y: a.y - 20, w: b.w + 24, h: b.y + b.h - a.y + 30 } : null;
                });
            }
            T.apply(T.current());
            PAYLOAD = payload;
            if (!payload.activities || !payload.activities.length) {
                root.classList.remove("is-loading");
                renderEmptyHome();
                return;
            }
            loadData();
            window.AltarunShellData = { notifications: notifications() };
            S.setSearchProvider(searchProvider);
            P.onChange(() => { loadData(); update(); });
            T.onChange(() => update());
            if (W) W.onChange(() => T.refreshAuto());
            S.onFrameChange(() => { if (bd) bd.refresh(); update(); });
            let rt;
            window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(update, 220); });
            root.classList.remove("is-loading");
            update();
        } catch (e) {
            console.error("[Altarun] Chargement du dashboard impossible", e);
            $("home-right").replaceChildren(h("div", { class: "error-message" }, "Impossible de charger les données d'activité."));
        }
    }

    /** Étape 2 de l'accueil : progression réelle de l'import, sans redessiner le reste du panneau. */
    let importStep = null;
    function followImport(node, sub) {
        const first = !importStep;
        importStep = { ...importStep, node, sub };
        if (first) window.AltarunImport.suivre(showImport);
        else if (importStep.last) showImport(importStep.last);
    }

    function showImport(s) {
        importStep.last = s;
        const { node, sub } = importStep;
        const p = node.querySelector("p");
        const app = S.app().dataset;
        const done = s.etat === "fini";
        node.className = `onboard-step ${done ? "done" : "active"}`;
        node.querySelector(".onboard-n").textContent = done ? "✓" : "2";
        p.setAttribute("role", "status");
        const text = done ? `${s.texte} Ton tableau de bord s'affichera ici dès que tes statistiques seront calculées.` : s.texte;
        if (p.textContent !== text) p.textContent = text;
        const link = node.querySelector("a");
        if (s.etat === "reconnexion" && !link) p.after(h("a", { class: "primary-btn strava", href: app.stravaUrl || app.settingsUrl }, "Reconnecter Strava"));
        if (sub) sub.textContent = done ? "Ton historique Strava est importé." : s.etat === "reconnexion" ? "Reconnecte Strava pour reprendre l'import." : s.etat === "suspendu" ? "Import en pause du côté de Strava." : "Ton historique Strava est en cours d'import.";
        if (["cours", "fini"].includes(s.etat) && importStep.checked !== s.texte) {
            importStep.checked = s.texte;
            checkReady();
        }
    }

    /** Les séances sont-elles prêtes à afficher ? « reload » met aussi à jour le cache de la page. */
    async function checkReady() {
        clearTimeout(importStep.timer);
        importStep.timer = setTimeout(checkReady, 60000);
        try {
            const r = await fetch($("dashboard").dataset.source, { credentials: "same-origin", cache: "reload" });
            const payload = r.ok ? await r.json() : null;
            if (payload && payload.activities && payload.activities.length) location.reload();
        } catch { /* rien à afficher pour l'instant */ }
    }

    /** Nouveau compte : pas encore d'activité. On guide plutôt que d'afficher des graphiques vides. */
    function renderEmptyHome() {
        const app = S.app().dataset;
        const linked = app.strava === "on";
        const profiled = P.isSet();
        $("dashboard").classList.add("home-empty");
        $("dash-toolbar").replaceChildren();
        $("home-bottom").replaceChildren();
        $("home-map").replaceChildren();
        const sub = $("greet-sub");
        if (sub) sub.textContent = linked ? "Ton historique Strava est en cours d'import." : "Bienvenue. Lie ton compte Strava pour commencer.";
        const step = (n, title, text, state, action) => h("li", { class: `onboard-step ${state}` },
            h("span", { class: "onboard-n", "aria-hidden": "true" }, state === "done" ? "✓" : String(n)),
            h("div", {}, h("strong", {}, title), h("p", {}, text), action || null));
        const panelNode = h("section", { class: "panel onboard" },
            h("header", { class: "panel-head" }, h("div", { class: "panel-titles" }, h("h2", {}, "Bienvenue sur Altarun"), h("p", { class: "sub" }, "Trois étapes pour activer ton tableau de bord"))),
            h("ol", { class: "onboard-steps" },
                step(1, "Lier Strava", linked ? "Compte lié." : "Ton historique est importé une fois, puis chaque séance arrive toute seule.", linked ? "done" : "todo",
                    linked ? null : h("a", { class: "primary-btn strava", href: app.stravaUrl || app.settingsUrl }, "Lier mon compte Strava")),
                step(2, "Import de l'historique", linked ? "Vérification de l'import…" : "Automatique après la liaison.", linked ? "active" : "wait"),
                step(3, "Profil sportif", profiled ? "Objectifs et fréquences cardiaques enregistrés." : "Objectifs, FC max et de repos : ils servent au calcul de ta charge.", profiled ? "done" : "todo",
                    profiled ? null : h("button", { type: "button", class: "ghost-btn", onclick: (e) => P.openEditor({ focus: "targets", returnFocus: e.currentTarget }) }, "Remplir mon profil"))),
            h("a", { class: "link onboard-clubs", href: app.clubsUrl }, "En attendant, rejoins ou crée un club →"));
        $("home-right").replaceChildren(panelNode);
        if (linked) followImport(panelNode.querySelectorAll(".onboard-step")[1], sub);
        window.AltarunShellData = { notifications: linked ? [] : [{ icon: "S", kind: "strava", title: "Strava", text: "Lie ton compte pour importer tes activités", time: "", href: app.settingsUrl }] };
        if (!renderEmptyHome.bound) { renderEmptyHome.bound = true; P.onChange(() => renderEmptyHome()); }
    }

    function notifications() {
        const t = todayCtx();
        const time = t.sync ? t.sync.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";
        const app = S.app().dataset;
        return [
            { icon: "S", kind: "strava", title: "Synchronisation Strava", text: `${DATA.acts.length} activités à jour dans fct_activities`, time },
            { icon: "IA", kind: "ai", title: "Coach IA", text: "Ta séance de demain est prête", time: "06:12", href: app.coachUrl },
            t.goalPace ? { icon: "◎", title: t.prof.race.name, text: `J-${t.days} · objectif ${F.hms ? F.hms(t.prof.race.targetSec) : ""}`, time: "" } : null,
        ].filter(Boolean);
    }

    document.addEventListener("DOMContentLoaded", init);
})();
