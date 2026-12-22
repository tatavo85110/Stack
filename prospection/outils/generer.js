// Prospection MathéoStudio : une seule source (../candidats.json) pour le tableau Excel et la page « Suivi prospect » de Stack.
// node generer.js            → écrit ../matheostudio_prospection-suivi.xlsx, ../prospects.json et ../mails-apercu.txt
// node generer.js mail SIREN → réserve l'entreprise puis affiche en JSON le mail à lui envoyer {to, subject, text, html} (une seule fois par entreprise)
// node generer.js envoye SIREN GMAIL_ID → confirme l'envoi
// node generer.js stop SIREN → efface l'entreprise des prospects et l'ajoute à ../exclusions.json
// node generer.js verifier SIREN [EMAIL] → dit si on peut ajouter cette entreprise (code de sortie 1 si non)
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const ExcelJS = require('exceljs');
const ROOT = path.join(__dirname, '..');
const candFile = path.join(ROOT, 'candidats.json');
const out = path.join(ROOT, 'matheostudio_prospection-suivi.xlsx');
const cands = JSON.parse(fs.readFileSync(candFile, 'utf8'));
const exclFile = path.join(ROOT, 'exclusions.json');
const exclus = JSON.parse(fs.readFileSync(exclFile, 'utf8'));
const MAX_PAR_JOUR = 2;
const WEBMAIL = /^(gmail|hotmail|outlook|live|yahoo|orange|wanadoo|free|sfr|laposte|icloud|bbox|neuf)\./i;

// Le dépôt est public : la liste d'exclusion ne contient que des empreintes, ni nom ni adresse en clair.
// Même calcul que src/lib/exclusions.ts.
const norm = t => (t || '').trim().toLowerCase();
const empreinte = (genre, valeur) => crypto.createHash('sha256').update(`${genre}:${norm(valeur)}`).digest('hex');
const emailsDe = c => [c.email, ...(c.autres_emails || [])].filter(Boolean).map(norm);
const domaine = e => { const d = norm(e).split('@')[1] || ''; return WEBMAIL.test(d) ? '' : d; };
const estExclu = (siren, emails) => exclus.some(x => (siren && x.siren === empreinte('siren', siren)) || emails.some(e => (x.emails || []).includes(empreinte('email', e))));
const aujourdhui = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const enregistrer = () => fs.writeFileSync(candFile, JSON.stringify(cands, null, 1) + '\n');
const refuser = motif => { console.error('REFUSÉ : ' + motif); process.exit(1); };
const memeEntreprise = (c, siren, emails) => c.siren === siren || emailsDe(c).some(e => emails.includes(e) || (domaine(e) && emails.some(f => domaine(f) === domaine(e))));
const tpl = fs.readFileSync(path.join(__dirname, 'gabarit-mail.txt'), 'utf8');
const tplSansSite = fs.readFileSync(__dirname + '/gabarit-mail-sans-site.txt', 'utf8');
const SCORE_MIN = 50, SCORE_MAX = 70; // fourchette de score global retenue (bornes incluses)

const uniq = a => [...new Set(a)];
function phraseAtouts(atouts) {
  const a = atouts.slice(0, 3).map((t, i) => i === 0 ? t : (/^[aeiouhéèê]/i.test(t) ? 'qu\'' : 'que ') + t);
  if (!a.length) return '';
  const liste = a.length === 1 ? a[0] : a.slice(0, -1).join(', ') + ' et ' + a[a.length - 1];
  return 'J\'ai aussi noté que ' + liste + '.';
}
// Objets : courts (2 à 6 mots), au nom de l'entreprise ou de sa ville, souvent en question, sans mot « commercial ».
// Une variante par entreprise (tournante), ou un objet sur mesure dans c.objet.
const OBJETS_SANS_SITE = [
  c => `${c.nom_court} sur Google ?`,
  c => `Une question pour ${c.nom_court}`,
  c => `${cap(c.metier)} à ${c.ville_courte} : on vous trouve ?`,
];
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
let tour = 0;
const objetSansSite = c => c.objet || OBJETS_SANS_SITE[(c.variante ?? tour++) % OBJETS_SANS_SITE.length](c);

function rendreMail(c, a) {
  if (c.type === 'sans site') return tplSansSite
    .replace(/{{OBJET}}/g, objetSansSite(c))
    .replace(/{{ENTREPRISE}}/g, c.nom_commercial).replace(/{{ACTIVITE_COURTE}}/g, c.activite_courte)
    .replace(/{{POSITIF_CONTENU}}/g, c.positif_contenu).replace(/{{PRESENCE}}/g, c.presence);
  // ordre de priorité : les défauts les plus parlants pour un dirigeant d'abord
  const PRIO = ['pas adapté aux téléphones', 'pas sécurisé', 'pied de page daté', 'images sans texte', 'liens sans intitulé', 'boutons sans intitulé', 'champs de formulaire', 'zoom est bloqué', 'téléphone cliquable', 'menus mal codés', 'titre principal', 'très lourde', 'bloquent l\'affichage', 'bibliothèque ancienne', 'description pour Google'];
  const rang = t => { const i = PRIO.findIndex(k => t.includes(k)); return i < 0 ? 99 : i; };
  const defauts = uniq(a.defauts.map(d => d.txt.replace(/ \(\d+ éléments\)/, '')))
    .sort((x, y) => rang(x) - rang(y))
    .slice(0, 3);
  return tpl
    .replace(/{{ENTREPRISE}}/g, c.nom_commercial)
    .replace(/{{SITE}}/g, new URL(a.url).hostname)
    .replace(/{{ACTIVITE_COURTE}}/g, c.activite_courte)
    .replace(/{{DEFAUTS}}/g, defauts.map(d => '- ' + d.charAt(0).toUpperCase() + d.slice(1)).join('\n'))
    .replace(/{{SCORE}}/g, a.scores.global)
    .replace(/{{POSITIF_CONTENU}}/g, c.positif_contenu || '')
    .replace(/{{ATOUTS}}/g, phraseAtouts(a.atouts || []));
}

function versHtml(texte) {
  const blocs = texte.replace(/\n\[Signature Gmail[^\]]*\]\s*$/, '').trim().split(/\n{2,}/);
  const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/(https:\/\/[^\s]+)/g, u => `<a href="${u}">${u.replace(/^https:\/\//, '')}</a>`);
  return blocs.map(b => {
    if (b.split('\n').every(l => l.startsWith('- '))) return '<ul>' + b.split('\n').map(l => `<li>${esc(l.slice(2))}</li>`).join('') + '</ul>';
    if (b.startsWith('Pour info')) return `<p style="color:#666;font-size:12px">${esc(b)}</p>`;
    return `<p>${esc(b).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}
const [commande, siren, valeur] = process.argv.slice(2);
if (commande) {
  if (!['mail', 'envoye', 'stop', 'verifier'].includes(commande)) refuser('commande inconnue');
  if (!/^\d{9}$/.test(siren || '')) refuser('SIREN attendu (9 chiffres)');
  if (commande === 'verifier') {
    const emails = valeur ? [norm(valeur)] : [];
    if (estExclu(siren, emails)) refuser('cette entreprise a demandé à ne plus être contactée');
    const deja = cands.find(c => memeEntreprise(c, siren, emails));
    if (deja) refuser(`déjà dans candidats.json (${deja.nom_commercial}, ${deja.statut || 'Prêt'})`);
    console.log('ok : entreprise inconnue, on peut l\'ajouter');
    process.exit(0);
  }
  const c = cands.find(x => x.siren === siren);
  if (!c) refuser('SIREN inconnu');
  if (commande === 'stop') {
    exclus.push({ siren: empreinte('siren', siren), emails: emailsDe(c).map(e => empreinte('email', e)), date: aujourdhui() });
    fs.writeFileSync(exclFile, JSON.stringify(exclus, null, 1) + '\n');
    cands.splice(cands.indexOf(c), 1);
    enregistrer();
    console.log('ok : effacée des prospects et exclue. Lancer maintenant « node generer.js ».');
    process.exit(0);
  }
  if (commande === 'envoye') {
    if (c.statut !== 'Réservé') refuser(`statut « ${c.statut || 'Prêt'} », aucun envoi en cours`);
    if (!valeur) refuser('identifiant Gmail attendu');
    Object.assign(c, { statut: 'Envoyé', gmail_id: valeur });
    enregistrer();
    console.log('ok : envoi confirmé');
    process.exit(0);
  }
  // mail : la réservation est écrite AVANT d'afficher le mail, donc une deuxième demande est toujours refusée.
  const emails = emailsDe(c);
  if (c.statut && c.statut !== 'Prêt') refuser(`statut « ${c.statut} », cette entreprise a déjà été traitée`);
  if (c.date_envoi || c.gmail_id) refuser('un envoi est déjà noté pour cette entreprise');
  if (!emails.length) refuser('aucune adresse');
  if (estExclu(siren, emails)) refuser('cette entreprise a demandé à ne plus être contactée');
  const double = cands.find(x => x !== c && x.date_envoi && memeEntreprise(x, siren, emails));
  if (double) refuser(`même adresse ou même domaine que ${double.nom_commercial}, déjà contactée`);
  if (cands.filter(x => x.date_envoi === aujourdhui()).length >= MAX_PAR_JOUR) refuser(`déjà ${MAX_PAR_JOUR} mails aujourd'hui`);
  const corps = rendreMail(c, { scores: {}, defauts: [], atouts: [] });
  Object.assign(c, { statut: 'Réservé', date_envoi: aujourdhui() });
  enregistrer();
  const [premiere, ...reste] = corps.split('\n');
  const text = reste.join('\n').replace(/\n\[Signature Gmail[^\]]*\]\s*$/, '').trim();
  console.log(JSON.stringify({ to: c.email, subject: premiere.replace(/^Objet : /, ''), text, html: versHtml(text) }, null, 1));
  process.exit(0);
}

(async () => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MathéoStudio';
  const head = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F1F1F' } }, alignment: { vertical: 'middle', wrapText: true } };
  const sheet = (name, cols) => { const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] }); ws.columns = cols; ws.getRow(1).eachCell(c => Object.assign(c, head)); ws.getRow(1).height = 30; return ws; };

  const env = sheet('Suivi', [
    { header: 'N°', key: 'n', width: 5 },
    { header: 'Statut', key: 'statut', width: 22 },
    { header: "Date d'envoi", key: 'date', width: 12 },
    { header: 'Type', key: 'type', width: 10 },
    { header: 'Entreprise', key: 'nom', width: 22 },
    { header: 'SIREN', key: 'siren', width: 12 },
    { header: 'Activité', key: 'activite', width: 28 },
    { header: 'Ville', key: 'ville', width: 14 },
    { header: 'Effectif', key: 'effectif', width: 12 },
    { header: 'Site', key: 'site', width: 26 },
    { header: 'Domaine (clé anti-doublon)', key: 'domaine', width: 22 },
    { header: 'Adresse email (générique)', key: 'email', width: 26 },
    { header: 'Score global /100', key: 'sg', width: 9 },
    { header: 'Accessibilité', key: 'sa', width: 9 },
    { header: 'Mobile', key: 'sm', width: 9 },
    { header: 'Technique', key: 'st', width: 9 },
    { header: 'Défauts constatés', key: 'defauts', width: 60 },
    { header: "Brief sur l'entreprise", key: 'brief', width: 60 },
    { header: 'Objet du mail', key: 'objet', width: 40 },
    { header: 'Origine des données', key: 'source', width: 34 },
    { header: 'Réponse / suite', key: 'suite', width: 24 },
  ]);
  const mails = [];
  const aud = sheet('Audités', [
    { header: "Date d'audit", key: 'dt', width: 12 }, { header: 'Entreprise', key: 'nom', width: 24 }, { header: 'Ville', key: 'ville', width: 16 },
    { header: 'Type', key: 'type', width: 12 }, { header: 'Site', key: 'site', width: 28 }, { header: 'Score /100', key: 'sg', width: 9 },
    { header: 'Décision', key: 'dec', width: 44 },
  ]);
  let n = 0;
  const stack = [];
  cands.forEach(c => {
    if (c.statut === 'Désinscrit') throw new Error(`${c.nom_commercial} : lancer « node generer.js stop ${c.siren} » au lieu du statut Désinscrit`);
    // Envoi ni confirmé ni infirmé : montré comme « Écarté » en attendant, jamais comme « Prêt ».
    if (c.statut === 'Réservé') c = { ...c, statut: 'Écarté', date_envoi: undefined };
    const a = c.type === 'sans site'
      ? { url: null, scores: {}, defauts: [], atouts: [], emails: { generiques: [c.email] }, date_audit: new Date().toISOString().slice(0, 10) }
      : JSON.parse(fs.readFileSync(c.audit, 'utf8'));
    const email = a.emails.generiques[0];
    let dec = 'Retenu';
    if (!email) dec = 'Écarté : aucune adresse générique publiée';
    else if (c.type !== 'sans site' && (a.scores.global < SCORE_MIN || a.scores.global > SCORE_MAX)) dec = `Écarté : score ${a.scores.global}/100, hors fourchette ${SCORE_MIN}-${SCORE_MAX}`;
    aud.addRow({ dt: a.date_audit, nom: c.nom_commercial, ville: c.ville, type: c.type || 'site', site: a.url || '(pas de site)', sg: a.scores.global ?? '—', dec }).alignment = { vertical: 'top', wrapText: true };
    if (dec !== 'Retenu') {
      if (c.apercu && email) mails.push(`===== EXEMPLE NON ENVOYABLE (${dec}) — ${c.nom_commercial} =====\n${rendreMail(c, a)}\n`);
      return;
    }
    const corps = rendreMail(c, a);
    const objet = corps.split('\n')[0].replace(/^Objet : /, '');
    mails.push(`===== ${c.nom_commercial} → ${email} =====\n${corps}\n`);
    const r = env.addRow({
      n: ++n, statut: !c.statut || c.statut === 'Prêt' ? 'Prêt — en attente d\'envoi' : c.statut, date: c.date_envoi || '', type: c.type || 'site', nom: c.nom_commercial, siren: c.siren, activite: c.activite,
      ville: c.ville, effectif: c.effectif, site: a.url || '(pas de site)',
      domaine: a.url ? new URL(a.url).hostname.replace(/^www\./, '') : email.split('@')[1],
      email, sg: a.scores.global ?? '—', sa: a.scores.accessibilite ?? '—', sm: a.scores.mobile ?? '—', st: a.scores.technique ?? '—',
      defauts: c.type === 'sans site' ? '• Aucun site internet à son nom' : uniq(a.defauts.map(d => d.txt)).map(t => '• ' + t).join('\n'),
      brief: c.brief, objet,
      source: `Annuaire des Entreprises (INSEE/INPI) ; adresse publiée sur ${c.source_email || (a.url && new URL(a.url).hostname)} ; audit du ${a.date_audit}`, suite: '',
    });
    r.alignment = { vertical: 'top', wrapText: true };
    const dom = a.url ? new URL(a.url).hostname.replace(/^www\./, '') : email.split('@')[1];
    stack.push({
      company: c.nom_commercial, siren: c.siren || '', kind: c.type === 'sans site' ? 'sans site' : 'site', activity: c.activite || '', city: c.ville || '', headcount: c.effectif || '',
      site: a.url || '', domain: WEBMAIL.test(dom) ? '' : dom, email, score: a.scores.global, scores: { a11y: a.scores.accessibilite, mobile: a.scores.mobile, tech: a.scores.technique },
      issues: c.type === 'sans site' ? ['Aucun site internet à son nom'] : uniq(a.defauts.map(d => d.txt)), brief: c.brief || '', subject: objet,
      dataSource: `Annuaire des Entreprises (INSEE/INPI) ; adresse publiée sur ${c.source_email || (a.url && new URL(a.url).hostname)}`,
      status: c.statut || 'Prêt', ...(c.date_envoi ? { sentAt: c.date_envoi } : {}),
    });
  });
  env.getColumn('statut').eachCell((cell, row) => { if (row > 1) cell.dataValidation = { type: 'list', allowBlank: false, formulae: ['"À auditer,Prêt — attend validation,Envoyé,Réponse positive,Réponse négative,Adresse invalide,Écarté"'] }; });
  env.autoFilter = 'A1:U1';

  const ex = sheet('Exclusions', [
    { header: 'Entreprise', key: 'd', width: 28 }, { header: 'Adresse email', key: 'e', width: 30 },
    { header: 'Date', key: 'dt', width: 12 }, { header: 'Motif', key: 'm', width: 40 },
  ]);
  exclus.forEach(x => ex.addRow({ d: '(effacée)', e: '(effacée)', dt: x.date, m: 'A répondu STOP : ne plus jamais contacter' }));
  cands.filter(c => c.statut === 'Adresse invalide').forEach(c => ex.addRow({ d: c.nom_commercial, e: c.email, dt: c.date_statut || '', m: 'Adresse invalide (mail revenu)' }));

  const p = sheet('Paramètres', [{ header: 'Réglage', key: 'k', width: 34 }, { header: 'Valeur', key: 'v', width: 70 }]);
  [
    ['Mails maximum par jour', '2'],
    ['Jours et heure d\'envoi', 'Lundi au vendredi, vers 8 h 30 (heure de Paris)'],
    ['Zone', 'Loire-Atlantique (44), priorité aux communes à moins de 30 km de Nantes'],
    ['Cible', 'Uniquement les entreprises SANS site internet à leur nom (sociétés : SARL, SAS…), siège en Loire-Atlantique'],
    ['Exclus d\'office', 'Entrepreneurs individuels / EI / micro-entreprises, associations, administrations, franchises et enseignes nationales, agences web et ESN'],
    ['Adresses acceptées', 'Adresse de contact publiée par l\'entreprise (contact@…, ou boîte Gmail au nom de l\'entreprise). Jamais prénom.nom@'],
    ['Signature', 'Signature Gmail de Mathéo ajoutée automatiquement à chaque envoi'],
    ['Lien avec Stack', 'Ce tableau et la page « Suivi prospect » de Stack lisent les mêmes données (prospection/prospects.json du dépôt Stack), mises à jour à chaque envoi'],
    ['Ton du mail', 'Commencer par les points positifs réels du site ou de l\'entreprise, puis les détails à corriger'],
    ['Anti-doublon', 'Un domaine ou une adresse déjà présent dans « Suivi » ou « Exclusions », ou déjà présent dans les mails envoyés Gmail → jamais recontacté'],
    ['Relance', 'Aucune (un seul mail par entreprise)'],
  ].forEach(([k, v]) => p.addRow({ k, v }).alignment = { wrapText: true, vertical: 'top' });

  await wb.xlsx.writeFile(out);
  fs.writeFileSync(path.join(ROOT, 'mails-apercu.txt'), mails.join('\n'));
  fs.writeFileSync(path.join(ROOT, 'prospects.json'), JSON.stringify({ updatedAt: new Date().toISOString(), excluded: exclus.flatMap(x => [x.siren, ...x.emails]), prospects: stack }, null, 1));
  console.log('ok', out);
})();
