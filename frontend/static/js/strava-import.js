/* Progression de l'import Strava : un seul suivi partagé par l'accueil, le coach et « Compte & Strava ».
   Interroge /strava/import tant que l'import avance et que l'onglet est visible. */
(function () {
    "use strict";
    const PERIODE_MS = 5000;
    const listeners = [];
    let timer = null, dernier = null, demarre = false;

    const seances = (n) => `${Number(n).toLocaleString("fr-FR")} séance${n > 1 ? "s" : ""}`;

    /** État reçu -> ce qu'on affiche. `etat` : cours | suspendu | fini | reconnexion | erreur. */
    function decrire(reponse) {
        if (!reponse) return { etat: "erreur", texte: "Progression momentanément indisponible. Nouvel essai dans quelques secondes." };
        const s = reponse.import;
        // Compte lié avant l'arrivée de l'import automatique : seule une connexion crée la tâche
        if (!s) return { etat: "reconnexion", texte: "L'import de ton historique n'a pas encore été lancé. Reconnecte Strava pour le démarrer." };
        const n = s.activites_importees || 0, z = s.activites_enrichies || 0;
        if (s.suspendu) return { etat: "suspendu", texte: `Strava a suspendu l'accès d'Altarun. Tu n'as rien à faire : l'import ${n ? "reprendra" : "démarrera"} tout seul dès que ce sera réglé.` };
        switch (s.statut) {
        case "reconnexion":
            return { etat: "reconnexion", texte: `Strava demande une nouvelle autorisation.${n ? ` ${seances(n)} déjà récupérée${n > 1 ? "s" : ""}, l'import reprendra là où il s'est arrêté.` : ""}` };
        case "enrichissement":
            return { etat: "cours", texte: `${seances(n)} récupérée${n > 1 ? "s" : ""}. Ajout des zones cardio : ${seances(z)} traitée${z > 1 ? "s" : ""}.` };
        case "termine":
            return { etat: "fini", texte: n ? `Import terminé : ${seances(n)} récupérée${n > 1 ? "s" : ""}.` : "Import terminé : aucune séance trouvée sur ton compte Strava." };
        default:
            return { etat: "cours", texte: n ? `${seances(n)} récupérée${n > 1 ? "s" : ""}, l'import continue.` : "L'import démarre : tes premières séances arrivent." };
        }
    }

    async function interroger() {
        clearTimeout(timer);
        timer = null;
        if (document.hidden) return; // reprend au retour sur l'onglet
        let reponse = null;
        try {
            const r = await fetch(document.getElementById("app").dataset.importUrl, { credentials: "same-origin", cache: "no-store" });
            if (r.ok) reponse = await r.json();
        } catch { /* réseau coupé : affiché comme indisponible, puis nouvel essai */ }
        dernier = decrire(reponse);
        listeners.forEach((f) => f(dernier));
        if (!["fini", "reconnexion"].includes(dernier.etat)) timer = setTimeout(interroger, PERIODE_MS);
    }

    /** Appelle `f` à chaque état reçu. Le suivi démarre au premier abonné. */
    function suivre(f) {
        listeners.push(f);
        if (dernier) f(dernier);
        if (demarre) return;
        demarre = true;
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && !timer && !(dernier && ["fini", "reconnexion"].includes(dernier.etat))) interroger();
        });
        interroger();
    }

    window.AltarunImport = { suivre, decrire };
})();
