/* ==========================================================================
   Altarun : météo et ambiance du fond
   --------------------------------------------------------------------------
   Météo actuelle via Open-Meteo (gratuit, sans clé, usage non commercial),
   mise en cache 30 min. Si l'appel échoue (hors ligne, page sandboxée),
   on retombe sur une estimation de saison pour garder un fond cohérent.

   Règles d'ambiance (mode « Auto ») :
     pluie, bruine ou orage  -> Pluie
     neige ou < 4 °C         -> Hiver (Glacier)
     au-dessus de 28 °C      -> Sable
     automne (22/09 - 20/12) -> Automne
     hiver doux (21/12 - 19/03) -> Graphite
     printemps, été          -> Forêt (Été)
   ========================================================================== */
(function (global) {
    "use strict";

    // Lieu par défaut : Troyes (à rendre paramétrable dans le profil sportif)
    const PLACE = { city: "Troyes", lat: 48.2973, lon: 4.0744 };
    const CACHE = "altarun-weather-v1";
    const TTL = 30 * 60 * 1000;
    const listeners = [];
    let live = null;        // dernière météo connue
    let preview = null;     // ambiance forcée pour la démo (session seulement, ou ?meteo= dans l'URL)
    try { const q = new URLSearchParams(location.search).get("meteo"); if (q) preview = q; } catch (e) { /* ignoré */ }

    /** Codes WMO -> libellé + icône. */
    function describe(code, isDay) {
        if (code === 0) return { label: isDay ? "Ensoleillé" : "Ciel dégagé", icon: isDay ? "sun" : "moon" };
        if (code <= 2) return { label: "Éclaircies", icon: isDay ? "cloudSun" : "cloudMoon" };
        if (code === 3) return { label: "Couvert", icon: "cloud" };
        if (code === 45 || code === 48) return { label: "Brouillard", icon: "fog" };
        if (code >= 51 && code <= 57) return { label: "Bruine", icon: "drizzle" };
        if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: code >= 65 || code === 82 ? "Forte pluie" : "Pluie", icon: "rain" };
        if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: "Neige", icon: "snow" };
        if (code >= 95) return { label: "Orage", icon: "storm" };
        return { label: "Nuageux", icon: "cloud" };
    }

    function ambianceFor(w, date) {
        const c = w.code, m = (date || new Date()).getMonth() + 1;
        if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) return "pluie";
        if ((c >= 71 && c <= 77) || c === 85 || c === 86 || w.temp < 4) return "glacier";
        if (w.temp > 28) return "sable";
        // Saisons astronomiques (jour de l'année approximatif des équinoxes / solstices)
        const d = date || new Date();
        const md = m * 100 + d.getDate();
        if (md >= 922 && md <= 1220) return "automne";
        if (md >= 1221 || md <= 319) return "graphite";
        return "foret";
    }

    /** Estimation de saison (repli hors ligne) : normales de Troyes, sans aléa. */
    function estimate(date) {
        const d = date || new Date();
        const normals = [4, 5, 9, 12, 16, 20, 22, 22, 18, 13, 8, 5]; // moyenne mensuelle (°C)
        const m = d.getMonth();
        const hour = d.getHours();
        const daily = Math.sin(((hour - 9) / 24) * Math.PI * 2) * 3; // plus doux l'après-midi
        const temp = Math.round(normals[m] - 2 + daily);
        const code = m >= 9 || m <= 2 ? 3 : 2;
        return { temp, code, isDay: hour >= 8 && hour < 18, min: temp - 3, max: temp + 3, wind: 12, city: PLACE.city, source: "estimate" };
    }

    // Ambiances de démonstration (aperçu dans la pastille météo)
    const PREVIEWS = {
        hiver: { label: "Hiver", w: { temp: -2, code: 71, isDay: true, min: -4, max: 1, wind: 9 } },
        automne: { label: "Automne", w: { temp: 11, code: 2, isDay: true, min: 7, max: 13, wind: 14 }, month: 10 },
        pluie: { label: "Pluie", w: { temp: 9, code: 63, isDay: true, min: 7, max: 11, wind: 21 } },
        ete: { label: "Été", w: { temp: 24, code: 0, isDay: true, min: 15, max: 27, wind: 8 }, month: 7 },
    };

    function current() {
        if (preview && PREVIEWS[preview]) {
            const p = PREVIEWS[preview];
            return { ...p.w, city: PLACE.city, source: "preview", preview };
        }
        return live || estimate();
    }
    function ambiance() {
        const w = current();
        const p = preview && PREVIEWS[preview];
        const date = p && p.month ? new Date(new Date().getFullYear(), p.month - 1, 15) : new Date();
        return ambianceFor(w, date);
    }
    function emit() { listeners.forEach((fn) => fn(current())); }

    async function load() {
        try {
            const c = JSON.parse(sessionStorage.getItem(CACHE) || "null");
            if (c && Date.now() - c.at < TTL) { live = c.w; emit(); return; }
        } catch (e) { /* cache indisponible */ }
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${PLACE.lat}&longitude=${PLACE.lon}`
            + "&current=temperature_2m,weather_code,is_day,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto";
        try {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 4000);
            const r = await fetch(url, { signal: ctl.signal });
            clearTimeout(timer);
            if (!r.ok) throw new Error("HTTP " + r.status);
            const j = await r.json();
            live = {
                temp: Math.round(j.current.temperature_2m), code: j.current.weather_code, isDay: !!j.current.is_day,
                wind: Math.round(j.current.wind_speed_10m),
                min: Math.round(j.daily.temperature_2m_min[0]), max: Math.round(j.daily.temperature_2m_max[0]),
                city: PLACE.city, source: "live", at: Date.now(),
            };
            try { sessionStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), w: live })); } catch (e) { /* ignoré */ }
        } catch (e) {
            live = estimate();
        }
        emit();
    }

    function setPreview(key) {
        preview = key && PREVIEWS[key] ? key : null;
        emit();
    }

    global.AltarunWeather = {
        load, current, ambiance, describe, setPreview, PREVIEWS,
        previewKey: () => preview,
        onChange: (fn) => listeners.push(fn),
    };
})(window);
