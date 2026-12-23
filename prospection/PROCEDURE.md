# Prospection automatique MathéoStudio : procédure de chaque envoi

Exécutée par la tâche planifiée « Prospection : 2 mails par jour » (lundi au vendredi, vers 8 h 30, heure de Paris).
Source unique : `candidats.json`. Le tableau Excel et la page « Suivi prospect » de Stack en sont générés.

## Règles non négociables (Mathéo)
- **2 mails par jour au maximum**, jamais plus, même si une étape a échoué la veille.
- **Jamais deux mails à la même entreprise** : vérifier `candidats.json` (SIREN, adresse, domaine) ET Gmail (`in:sent to:<adresse>`). Au moindre doute, ne pas envoyer.
- Cible : uniquement des **sociétés sans site internet à leur nom** (SARL, SAS, EURL…), siège en Loire-Atlantique, priorité à 30 km de Nantes. Exclure : entrepreneurs individuels (forme juridique 1000), sociétés en liquidation ou fermées, associations, franchises/enseignes nationales, agences web.
- Adresse : celle que l'entreprise publie (contact@…, ou boîte Gmail au nom de l'entreprise). Jamais prénom.nom@, jamais une adresse devinée.
- Toujours la mention d'origine des données + désinscription « STOP » (déjà dans le gabarit).
- Signature : envoi avec `includeSignature: true` (signature Gmail de Mathéo). Ne pas ajouter nom/SIRET dans le corps.

## Étapes
1. `cd prospection/outils && npm install --silent`.
2. **Réponses** : chercher dans Gmail les réponses des entreprises déjà contactées (`in:inbox from:<adresse>` pour chaque candidat « Envoyé »).
   - « STOP », « désinscrire », « pas intéressé »… → `statut: "Désinscrit"` ou `"Réponse négative"`, `date_statut`.
   - Réponse intéressée → `statut: "Réponse positive"`.
   - Mail revenu (Mail Delivery Subsystem) → `statut: "Adresse invalide"`.
3. **Stock** : s'il reste moins de 4 candidats `"statut": "Prêt"`, en chercher de nouveaux (voir « Recherche »).
4. **Envoi** : prendre les 2 premiers candidats « Prêt » (ordre du fichier). Pour chacun :
   - re-vérifier Gmail `in:sent to:<adresse>` : s'il y a déjà un mail, passer en « Écarté » et prendre le suivant ;
   - `node generer.js mail <SIREN>` → envoyer avec Gmail `send_message` : `to`, `subject`, `htmlBody` = html, `body` = text, `includeSignature: true` ;
   - ajouter le libellé Gmail **« Prospect »** au fil envoyé (`list_labels` pour trouver son id, puis `label_thread`) : les réponses de l'entreprise arrivent ainsi sous ce libellé ;
   - mettre `statut: "Envoyé"`, `date_envoi: "AAAA-MM-JJ"`, `gmail_id` dans `candidats.json`.
5. `node generer.js` (régénère Excel + prospects.json + aperçu), puis commit et push sur `main` du dépôt tatavo85110/stack. Stack se met à jour tout seul en une minute.
6. Copier `matheostudio_prospection-suivi.xlsx` dans `/mnt/project-files/prospection/` si ce dossier existe.

## Recherche de nouvelles entreprises sans site
Méthode qui marche (via Firecrawl, le conteneur n'a pas d'accès web direct) :
1. Annuaire Qualifelec ouvert : `https://data.qualifelec.fr/recherche/electriciens/<ville>/` (liste), puis la fiche de chaque entreprise (SIREN, téléphone, **email publié**). Villes : nantes, saint-herblain, reze, orvault, carquefou, vertou, saint-sebastien-sur-loire, bouguenais, la-chapelle-sur-erdre, sainte-luce-sur-loire, basse-goulaine, treillieres, coueron, sautron, thouare-sur-loire, les-sorinieres, bouaye, puis plus loin dans le 44. Autres annuaires professionnels avec email publié acceptés (Qualibat, chambres des métiers…).
2. Registre : provider Alexandria `recherche-entreprises-api-gouv-fr`, `companies/search_companies` avec `q: "<SIREN>"`. Garder seulement statut actif, siège dans le 44, forme ≠ 1000.
3. Pas de site : `firecrawl_search` sur le nom + ville. Si le domaine de l'email existe, le scraper : un vrai site = écarter ; page d'attente / domaine vide = garder (c'est un très bon prospect). N'apparaît que sur annuaires, Facebook, pages Artizo non réclamées = garder.
4. Ajouter à `candidats.json` (même forme que les autres) : `type: "sans site"`, `nom_commercial`, `nom_court`, `siren`, `activite`, `activite_courte` (pluriel : « électriciens »), `metier` (singulier), `ville`, `ville_courte`, `effectif`, `email`, `source_email`, `presence` (où on le trouve), `positif_contenu` (1 phrase de vrais points positifs, vérifiés), `brief` (2-3 phrases pour Mathéo), `statut: "Prêt"`. `objet` seulement si un détail permet un objet sur mesure.

Source principale depuis le 2026-12-23 : annuaire officiel RGE de l'ADEME (plus de 1 000 lignes dans le 44 sans site déclaré, email publié). Scraper en `rawHtml` :
`https://data.ademe.fr/data-fair/api/v1/datasets/liste-des-entreprises-rge-2/lines?size=300&qs=code_postal:44*%20AND%20NOT%20_exists_:site_internet&collapse=siret&select=nom_entreprise,siret,email,commune,domaine`
Le champ site est souvent incomplet : toujours vérifier la fiche Google (Alexandria `firecrawl-maps`, `businesses/search`, champ `website`) et le registre (établissement siège non fermé).

## Objets de mail (recherche du 2026-12-04)
Sources : Belkins 2025 (5,5 M de cold emails B2B), Gong 2025, Backlinko (12 M), Hunter.
- 2 à 4 mots ≈ 46 % d'ouverture contre 34 % à 10 mots ; idéal 36-50 caractères (lisible en entier sur mobile).
- Personnalisé (nom de l'entreprise, ville, détail réel) : 46 % contre 35 %.
- La question fait partie des formats qui marchent le mieux.
- Rien de « commercial » dans l'objet (pas de « offre », « gratuit », « ! », majuscules).
Le générateur fait tourner 3 variantes : « {Entreprise} sur Google ? », « Une question pour {Entreprise} », « {Métier} à {Ville} : on vous trouve ? ». Un objet sur mesure (`objet`) passe avant, ex. « Votre site « arrive bientôt » ? » pour un domaine en page d'attente.
