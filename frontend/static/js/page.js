/* ==========================================================================
   Altarun : pages secondaires (Coach IA, Espace Clubs, Compte & Strava)
   --------------------------------------------------------------------------
   Même coque que l'accueil : fond carte selon la météo, thème, barre du
   haut, recherche (navigation), notifications et mode présentation iPad.
   L'accueil a sa propre initialisation (dashboard.js).
   ========================================================================== */
(function (global) {
    "use strict";

    const PAGES = [
        { key: "index", label: "Tableau de bord", sub: "Vue d'ensemble de tes sports", words: "dashboard accueil kpi" },
        { key: "coach", label: "Coach IA", sub: "Séance du jour, forme, objectif", words: "coach ia chat seance plan" },
        { key: "clubs", label: "Espace Clubs", sub: "Créer ou rejoindre un club", words: "club equipe membres rejoindre code" },
        { key: "settings", label: "Compte & Strava", sub: "Profil, sécurité, synchronisation", words: "compte profil strava mot de passe 2fa parametres" },
    ];

    function notifications(meta) {
        const app = document.getElementById("app").dataset;
        const t = meta && meta.generated_at ? new Date(meta.generated_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";
        return [
            { icon: "S", kind: "strava", title: "Synchronisation Strava", text: meta ? `${Number(meta.row_count).toLocaleString("fr-FR")} activités à jour dans fct_activities` : "Activités à jour", time: t },
            { icon: "IA", kind: "ai", title: "Coach IA", text: "Ta séance de demain est prête", time: "06:12", href: app.coachUrl },
            { icon: "UR", title: "UTT Running", text: "Sortie longue collective samedi, 8 h 30 au lac", time: "hier", href: app.clubsUrl },
        ];
    }

    async function init() {
        const app = document.getElementById("app");
        if (!app || document.getElementById("dashboard")) return; // l'accueil s'initialise seul
        const S = global.AltarunShell, T = global.AltarunTheme, W = global.AltarunWeather;
        const weatherReady = W ? Promise.race([W.load(), new Promise((r) => setTimeout(r, 1200))]) : Promise.resolve();
        S.init();
        await weatherReady;
        // fond propre à chaque page (courbe de forme, plan de la ville, verre dépoli)
        const kind = ["coach", "clubs", "settings"].find((k) => document.body.classList.contains(`page-${k}`));
        if (global.AltarunPageBg && kind) global.AltarunPageBg.init(kind);
        T.apply(T.current());
        if (W) W.onChange(() => T.refreshAuto());
        const dataset = app.dataset;
        const go = (key) => { location.href = dataset[`${key}Url`] || "#"; };
        S.setSearchProvider((q, norm) => PAGES
            .filter((p) => norm(`${p.label} ${p.sub} ${p.words}`).includes(q))
            .map((p) => ({ kind: "Page", label: p.label, sub: p.sub, run: () => go(p.key) })));
        global.AltarunShellData = { notifications: notifications(global.ALTARUN_DATA && global.ALTARUN_DATA.meta) };
        if (!global.ALTARUN_DATA && dataset.source) {
            fetch(dataset.source, { credentials: "same-origin" }).then((r) => r.json())
                .then((p) => { global.AltarunShellData = { notifications: notifications(p.meta) }; }).catch(() => {});
        }
        document.querySelectorAll(".page").forEach((p) => p.classList.remove("is-loading"));
    }

    document.addEventListener("DOMContentLoaded", init);
})(window);
