# Direction artistique d'Altarun

À respecter pour tout écran nouveau ou modifié. Les valeurs viennent du code (`frontend/static/css/glass.css`, `frontend/static/js/theme.js`).

## L'intention
Une application qui ressemble à une **app iPad haut de gamme**, pas à un tableau de bord d'entreprise. Calme, sombre, lumineuse par touches, avec des matières en **verre dépoli** (« liquid glass », dans l'esprit d'iOS et de visionOS) qui flottent au-dessus d'une **scène vivante en plein écran**.

Inspiration : le travail du designer Felvra (Instagram), et les apps Apple (Fitness, Plans, Météo).

Le test : une capture d'écran doit donner envie avant même qu'on lise un chiffre.

## Les six principes
1. **Une page, pas de défilement.** L'écran principal tient en un seul format tablette. Peu d'indicateurs, une information clé par carte. Le détail s'ouvre dans des **panneaux qui glissent** sur le côté, depuis des pastilles ou des boutons.
2. **La scène porte l'émotion, l'interface flotte dessus.** Le fond n'est jamais un aplat : carte topographique, vue aérienne du lieu du sport, plan de ville, aurore animée. L'interface est posée dessus en verre.
3. **Sombre profond, jamais noir ; clair, jamais blanc.** Fond `#0a1016` plutôt que `#000`, texte `#eef3f8` plutôt que `#fff`. Le fond et le texte sont légèrement teintés par l'ambiance.
4. **Un seul accent par ambiance**, pastel lumineux, utilisé avec parcimonie : état actif, chiffre clé, bouton principal, contour signature. Il n'y a jamais deux couleurs vives qui se disputent l'attention.
5. **La hiérarchie passe par l'opacité, pas par la couleur.** Trois niveaux d'encre : 100 %, 66 %, 42 %.
6. **Des détails crédibles.** Le premium vient de la justesse : marquages réglementaires d'un court de tennis, ombres rasantes, reflets, vrais tracés de rues. L'approximatif fait « cheap ».

## La recette du verre

```css
.verre {
  background: rgba(30, 40, 52, 0.58);              /* teinte de l'ambiance, à ~60 % */
  backdrop-filter: blur(28px) saturate(140%);      /* flou + saturation : le fond « respire » au travers */
  -webkit-backdrop-filter: blur(28px) saturate(140%);
  border: 1px solid rgba(220, 235, 255, 0.10);     /* liseré à peine visible */
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.06),       /* lumière sur l'arête haute */
    0 22px 54px -30px rgba(0, 0, 0, 0.75);         /* ombre longue, douce, décalée vers le bas */
  border-radius: 24px;
}
.verre-fort {                                        /* popovers, panneaux qui glissent */
  background: rgba(26, 35, 46, 0.82);
  backdrop-filter: blur(40px) saturate(150%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 40px 90px -30px rgba(0,0,0,0.85);
  border-radius: 28px;
}
.tuile {                                             /* une carte à l'intérieur d'un panneau de verre */
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 18px;
}
```

Règles :
- **Deux niveaux de verre au maximum** (panneau, puis tuile). Trois, c'est de la bouillie.
- Le liseré lumineux en haut (`inset 0 1px 0`) fait le côté « verre » : on ne l'enlève jamais.
- Une ombre est longue et douce, avec un étalement négatif. Jamais `0 2px 4px` sec.

## Les formes
- **Contrôles en pilule** (`border-radius: 999px`) : recherche, boutons, contrôle segmenté, puces, pastilles.
- **Panneaux 24 px, tuiles 18 px, conteneurs d'icône 11 à 13 px.**
- **Arrondis concentriques** : un élément intérieur a un rayon égal au rayon extérieur moins la marge. C'est ce qui fait le rendu « Apple ».
- **Cibles tactiles de 44 px de haut**, comme sur iPad.

## La typographie
- **Inter**, ou SF Pro, ou la police système.
- **Grands chiffres et titres en poids léger (400)**, jamais en gras : la finesse fait le premium. Poids 500 pour les libellés et les boutons.
- **Interlettrage négatif sur les grandes tailles** : `-0.025em` pour les titres et les chiffres clés.
- **Chiffres tabulaires** (`font-variant-numeric: tabular-nums`) pour que les valeurs ne dansent pas.
- **Échelle courte** : 40 px (titre de page), 30 px (chiffre clé), 18 px (titre de panneau), 14 px (texte), 12,5 px (libellés).
- **Casse de phrase partout.** Pas de capitales, sauf de petites étiquettes posées sur la carte.
- Un titre peut jouer sur deux opacités : « Espace **Clubs.** » avec le premier mot à 100 % et le second à 66 %, et un point final.

## La couleur

Une ambiance = un jeu complet de variables CSS. On change d'ambiance en changeant les variables, jamais les composants.

```css
:root {
  --bg: #0a1016;                         /* fond, jamais noir pur */
  --glass: rgba(30, 40, 52, 0.58);
  --glass-strong: rgba(26, 35, 46, 0.82);
  --tile: rgba(255, 255, 255, 0.045);
  --line: rgba(220, 235, 255, 0.10);
  --ink: #eef3f8;                        /* texte principal */
  --ink-2: rgba(226, 234, 243, 0.66);    /* texte secondaire */
  --ink-3: rgba(226, 234, 243, 0.42);    /* texte tertiaire */
  --accent: #a9d4fb;                     /* un seul accent */
  --accent-ink: #0c1a28;                 /* texte posé sur l'accent : sombre et teinté */
  --accent-soft: color-mix(in srgb, var(--accent) 15%, transparent);
  --blur: 28px;
  --r-panel: 24px;
  --r-tile: 18px;
}
```

Accents des ambiances : hiver `#a9d4fb` (bleu glacier), été `#cdee70` (vert lime), automne `#efb27c` (ambre), pluie `#9fcfe4`.

- **Les couleurs de catégories sont fixes** à l'intérieur d'une ambiance. Un sport garde toujours sa couleur, quel que soit le filtre.
- **Pastel lumineux sur fond sombre** plutôt que couleurs saturées.
- **Texte posé sur l'accent : encre sombre teintée**, pas du blanc.

## La scène de fond
- **Dessinée en code** (canvas) : relief topographique avec courbes de niveau, arbres, eau, tracé du parcours ; vues aériennes par activité (green de golf, court de tennis, bassin, mur d'escalade) ; plan de ville relevé sur un vrai plan, avec seulement les grands axes.
- **Elle suit la météo réelle** :
  - hiver sous 4 °C : givre et neige ;
  - automne : feuilles qui tombent ;
  - pluie : gouttes ;
  - été : vert.

  Les lieux couverts (piscine, salle, tennis couvert) ignorent la météo.
- **Elle reste lisible** : un voile sombre sous l'interface, une vignette sur les bords, et un grain très léger pour éviter l'effet « numérique plat ».
- **Chaque page a son propre fond**, dans la même famille : aurore animée pour l'assistant, plan de la ville pour la communauté, verre dépoli pour les réglages.
- **Un élément signature lumineux par scène**, dans la couleur d'accent avec un halo : le contour du centre-ville, le tracé du parcours.

## Le mouvement
- Panneaux qui glissent : `transform 0.5s cubic-bezier(0.2, 0.85, 0.2, 1)`, soit une arrivée rapide et une fin douce.
- Fondus de 0,35 à 0,4 s. Particules météo discrètes, à 30 images par seconde au maximum.
- **Tout s'arrête** avec `prefers-reduced-motion: reduce`.

## Ce qui fait « cheap » (leçons apprises)
- **Trop d'indicateurs**, une « foire aux KPI » qui défile. Mieux vaut moins d'indicateurs, bien choisis, et le reste dans les panneaux.
- **Des zones trop lumineuses ou blanches**, et des aplats clairs : ça fait grossier tout de suite.
- **Trop sombre ou trop gris** : ça fait « morose ». Le sombre doit rester profond et coloré, avec des touches de lumière.
- **Des bordures épaisses, des ombres dures, plusieurs couleurs vives**, des dégradés violets, des émojis en guise d'icônes.
- **Une scène vue de trop loin** : plusieurs courts, toute une piscine. Une vue rapprochée sur un seul sujet est bien plus forte.
- **Des matières génériques** (parquet, résine fade) : il faut une référence précise, par exemple « tournoi ATP en salle, bleu nuit, marquages et juges de ligne ».

## Le mode présentation
- Un paramètre d'URL (`?cadre=ipad`) affiche l'app dans un **cadre d'iPad**, sur une affiche avec le nom de l'app en grand. C'est idéal pour les captures et les soutenances.
- D'autres paramètres forcent l'ambiance (`?meteo=hiver|automne|pluie|ete`) ou le contenu affiché, pour produire des visuels identiques d'une fois à l'autre.

## Checklist avant de valider un écran
- [ ] Tient sur un écran tablette sans défilement.
- [ ] Une seule couleur vive à l'écran, l'accent.
- [ ] Le texte passe par trois opacités, sans gris arbitraire.
- [ ] Contrôles en pilule, arrondis concentriques, cibles de 44 px.
- [ ] Verre : flou, liseré haut, ombre longue ; deux niveaux au maximum.
- [ ] Grands chiffres en poids léger, interlettrage négatif, chiffres tabulaires.
- [ ] Le fond vit (scène, météo) et reste lisible sous l'interface.
- [ ] Le mouvement est doux et coupé si l'utilisateur le demande.
- [ ] Capture d'écran au cadre iPad : est-ce qu'on a envie de la partager ?
