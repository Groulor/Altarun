# 0011. Coach IA : un modèle généraliste, des outils pour les chiffres, un RAG pour les conseils

- **Statut** : Acceptée
- **Date** : 2026-12-26

## Contexte
Le coach doit répondre à deux sortes de questions : des **faits** sur l'entraînement (« combien de km en novembre ? ») et des **conseils** (« pourquoi courir lentement ? »). Un modèle de langage rédige bien, mais il ne connaît pas les séances, calcule mal et peut inventer un chiffre plausible.

## Décision
- **Un modèle généraliste en ligne**, interchangeable. Le premier est Mistral, pour son offre gratuite. Aucun modèle n'est entraîné.
- **Les chiffres viennent d'outils** (`api/services/coach/outils.py`) : le modèle choisit un outil et ses paramètres, notre code calcule. Les écarts et les pourcentages sont déjà faits.
- **Les conseils viennent de fiches sourcées**, retrouvées par le sens (RAG).
- **Les réponses sont évaluées** sur des questions à réponse connue, avec et sans chaque brique.
- **Aucun outil n'accepte d'identifiant d'athlète.** Le serveur fixe le carnet de la personne connectée, donc une question piégée ne peut pas lire les données d'une autre.

## Séances semblables
Une séance est décrite par un vecteur construit à la main : logarithme de la distance, allure, dénivelé par kilomètre. On compare avec la distance de Mahalanobis, qui tient compte des liens entre ces grandeurs et ne dépend pas des unités. La covariance est légèrement ramenée vers sa diagonale (5 %) pour rester inversible. La fréquence cardiaque reste en dehors : c'est elle qu'on compare ensuite, à effort égal.

## Alternatives écartées
- **Mettre les séances dans le RAG.** Une recherche par le sens retrouve des textes proches, mais ne sait ni additionner ni être exhaustive.
- **Donner toutes les séances au modèle.** Plus d'un millier de lignes à chaque question : lent, coûteux, et les calculs restent faits par le modèle.
- **Laisser le modèle écrire du SQL.** Plus souple, mais plus difficile à sécuriser et à évaluer.
- **Entraîner ou ajuster un modèle.** Hors de portée en données et en calcul, et cela ne résoudrait pas le problème des chiffres.

## Conséquences
- Le coach ne répond qu'aux questions couvertes par un outil. Les questions sans réponse serviront à décider des suivants.
- Les formules existent en JavaScript et en Python ; un test vérifie qu'elles donnent les mêmes valeurs sur les 1 048 séances de démo (ADR 0005).
- L'effort moyen d'une séance ne distingue pas un fractionné d'une allure régulière : le type de séance est donc affiché avec chaque résultat.
