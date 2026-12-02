module.exports = {
  meta: {
    lang: 'fr', file: 'Couche8_Agent_Trust_Layer_Specification_D0.4_FR.pdf',
    title: 'ATL-0001 Projet 0.4 — Couche 8 : Agent Trust Layer',
    desig: 'ATL-0001/D0.4, décembre 2026', running: 'Couche 8 — Agent Trust Layer (ATL)',
    foot: 'Projet pour discussion. Ce document est une proposition et non une norme approuvée.', contents: 'Sommaire',
  },
  labels: {
    stack: [['8', 'Confiance des agents (ATL)', 'Qui agit, pour qui, avec quel droit, dans quel but'], ['7', 'Application', 'HTTP, MCP, API, courriel'], ['6', 'Présentation', 'Codage, chiffrement'], ['5', 'Session', 'Gestion du dialogue'], ['4', 'Transport', 'TCP, UDP, QUIC'], ['3', 'Réseau', 'IP'], ['2', 'Liaison de données', 'Ethernet, Wi-Fi'], ['1', 'Physique', 'Câbles, ondes']],
    roles: { principal: ['Mandant', 'personne ou organisation', 'qui délègue'], agent: ['Agent', 'détient la clé de l’AID,', 'signe chaque requête'], rp: ['Partie utilisatrice', 'service qui vérifie', 'et décide'], anchors: ['Ancres de confiance', 'plusieurs, indépendantes'], operator: ['Opérateur', 'déploie l’agent,', 'en répond'], log: ['Journal de transparence', 'en ajout seul,', 'empreintes uniquement'], a1: 'mandat', a2: 'requête + en-tête ATL', a3: 'décision + reçu', a4: 'attestation', a5: 'attestation', a6: 'empreinte' },
    chain: { boxes: [['Mandat', 'signé par le mandant', 'd0 = H(mandat)'], ['Requête 1', 'signée par l’agent', 'provenance = (d0)'], ['Reçu 1', 'signé par la partie utilisatrice', 'd1 = H(requête 1, décision)'], ['Requête 2', 'signée par l’agent', 'provenance = (d1, …)']], log: ['Journal de transparence : empreintes salées des événements à fort enjeu, aucune donnée personnelle'] },
    path: { left: [['Logique de l’agent', 'décide de la requête à émettre'], ['Bibliothèque ATL de l’agent', 'ajoute l’en-tête, signe'], ['Client HTTP', 'couche 7']], right: [['Traitement applicatif', 'exécute l’action'], ['Vérificateur ATL', 'vérifie, décide, émet le reçu'], ['Serveur web', 'couche 7']], bottom: ['Couches 6 à 1 : TLS, TCP ou QUIC, IP, liaison, physique. Inchangées, et sans connaissance de l’ATL'], sides: ['côté agent', 'côté partie utilisatrice'] },
    seq: { actors: ['Mandant', 'Agent', 'Partie utilisatrice', 'Journal de transparence'], m: ['1  Délégation : mandat signé', '2  Requête + en-tête ATL', '4  Décision + reçu signé', '5  Empreinte ajoutée'], verify: ['3  Vérification', 'signatures, révocation,', 'mandat, intention, niveau'] },
  },
  html: `
<section class="cover">
  <div class="band"><div><b>ATL-0001</b><br>Projet 0.4</div><div>Décembre 2026<br>Version française</div></div>
  <div class="kind">Proposition de spécification ouverte</div>
  <h1>Couche 8 — Agent Trust Layer (ATL)</h1>
  <div class="sub">Spécification de l’identité vérifiable, du mandat délégué, de l’intention déclarée et de la provenance des actions des agents d’intelligence artificielle</div>
  <div style="margin-top:9mm;font-size:11pt;line-height:1.5"><b>Guillaume Emmanuel KALDJOB</b><br>Auteur et rédacteur · Cognita GRC, Inc.</div>
  <div class="one">Chaque action d’un agent d’IA sur un réseau doit pouvoir répondre, de façon vérifiable et respectueuse de la vie privée, à quatre questions : qui agit, au nom de qui, avec quel droit, et dans quel but.</div>
  <div class="status"><b>Statut du présent document</b>Ce document est un projet soumis à discussion. Il s’agit d’une proposition et non d’une norme existante : il n’a été soumis à aucun organisme de normalisation, ni examiné ou approuvé par l’un d’eux. Les briques sur lesquelles il s’appuie existent et sont citées ; leur assemblage en une « couche 8 » est la proposition. Les observations sont sollicitées sur chaque article.</div>
  <div class="meta"><span>Publié par Cognita GRC, Inc. · Remplace le Projet 0.3</span><span>Existe aussi en anglais (ATL-0001/D0.4 EN)</span></div>
</section>

<section class="fm">
  <div class="blk"><h4>Résumé</h4>
  <p>La pile de protocoles Internet et le modèle de référence OSI transportent des données entre machines ; ils ne distinguent pas une personne d’un script ou d’un agent d’intelligence artificielle (IA) autonome, et n’offrent aucun moyen de vérifier qu’une action automatisée a été autorisée par une partie qui en répond. Le présent document spécifie l’Agent Trust Layer (ATL), une fonction de confiance placée au-dessus de la couche application. L’ATL joint à chaque requête d’agent un en-tête de confiance signé portant une identité d’agent, un mandat délégué, une intention déclarée et des liens vers un graphe de provenance. Un mandat est lié à la clé de l’agent et à une seule partie utilisatrice, et indique combien de fois, ou jusqu’à quel total, il peut être utilisé. Le document définit cinq niveaux de confiance (L0 à L4), le format des jetons, une procédure de vérification qui n’ouvre aucune connexion réseau, des exigences de protection de la vie privée et de sécurité, ainsi que des classes de conformité pour les agents, les opérateurs, les parties utilisatrices, les ancres de confiance et les journaux de transparence. L’ATL est conçu pour être ouvert, libre de redevance, dépourvu de racine d’autorité unique, rétrocompatible, déployable progressivement et protecteur de la vie privée par défaut, et pour se composer avec les travaux existants sur le trafic automatisé signé plutôt que les remplacer.</p></div>
  <div class="blk kw"><h4>Mots-clés</h4>
  <p>agent d’IA ; autorité déléguée ; déclaration d’intention ; divulgation sélective ; double dépense ; graphe de provenance ; identité d’agent ; jeton web JSON ; journal de transparence ; liaison à la clé ; mandat ; niveau de confiance ; responsabilité ; vie privée</p></div>
  <div class="notice"><h4>Avertissement</h4>
  <p>Ce projet est publié pour discussion. Il peut être modifié en profondeur ou retiré. Une déclaration de conformité à un projet n’a de sens que si elle cite sa désignation exacte (ATL-0001/D0.4). Le Projet 0.4 conserve l’en-tête du Projet 0.3 ; le Projet 0.3 n’est pas compatible, sur le fil, avec le Projet 0.2.</p>
  <p>Le texte et les figures de la présente spécification sont placés sous licence Creative Commons Attribution 4.0 International (CC BY 4.0). La spécification est destinée à pouvoir être mise en œuvre sans licence de brevet ni redevance (voir 4.4, principe P1). <b>L’engagement relatif aux brevets qui donnera effet à cette intention n’est pas encore en vigueur.</b> Le dépositaire entend le prendre sous l’accord « Open Web Foundation Final Specification Agreement » (OWFa 1.0) ; cet accord n’a pas été signé à la date du présent projet, et rien dans le présent document ne constitue une concession de brevet.</p>
  <p style="margin:0">Les énoncés relatifs aux capacités des spécifications tierces citées sont informatifs. En cas de divergence, la spécification citée prévaut. Les « Internet-Drafts » sont cités comme travaux en cours. En cas de divergence entre les versions française et anglaise du présent projet, il convient de le signaler ; aucune des deux ne prévaut à ce stade.</p></div>
</section>

{{TOC}}

<h2 class="front">Avant-propos</h2>
<p>Le Projet 0.4 ajoute un terme au mandat : les bénéficiaires qu’une intention peut atteindre, tels que les comptes qu’un virement peut créditer. Il rend aussi sûr l’ajout de termes : une partie utilisatrice refuse un mandat qui porte un terme qu’elle ne met pas en œuvre, au lieu de l’ignorer. L’en-tête est inchangé. L’Annexe E énumère les modifications.</p>
<p>Le Projet 0.2 a reformulé l’Agent Trust Layer dans la forme d’usage pour les normes techniques. Il a ensuite été examiné article par article, au regard de ses propres exigences et des travaux en cours ailleurs. Cet examen a relevé des contradictions et des lacunes, que le Projet 0.3 a corrigées. La rédaction suit la structure et les formes verbales des Directives ISO/IEC, Partie 2, ainsi que les conventions de présentation du manuel de style de l’IEEE SA [B23], sans prétendre au statut d’un document de l’une ou l’autre de ces organisations.</p>
<p>Les principales modifications par rapport au Projet 0.2 sont les suivantes :</p>
<ul>
<li><b>un mandat ne peut plus être dépensé deux fois</b> : il porte un identifiant et un mode d’usage (une fois, jusqu’à un total, ou de façon répétée), et la partie utilisatrice enregistre sa consommation (voir 5.3 et 8.1) ;</li>
<li><b>un mandat est lié à une clé et à une seule partie utilisatrice</b> : il désigne l’empreinte de la clé de l’agent, et exactement une partie utilisatrice, de sorte que les mêmes octets signés ne sont jamais montrés à deux sites (voir 5.3 et 9.3) ;</li>
<li><b>le format des jetons est fixé</b> : mandats, attestations, preuves et reçus sont des jetons web JSON portant un type explicite (voir 5.7), ce qui clôt la question laissée ouverte par le Projet 0.2 ;</li>
<li><b>la vérification n’ouvre aucune connexion réseau</b> : les identifiants d’agent sont auto-certifiants, les attestations d’opérateur voyagent dans la requête ou sont désignées par leur empreinte, et la révocation se lit dans une liste mise en cache (voir 5.2 et 8.1) ;</li>
<li><b>un agent qui travaille pour une seule personne utilise un identifiant différent pour chaque site</b> (voir 5.2 et 9.3) ;</li>
<li>l’en-tête a un budget de taille, et l’adresse que vérifie une partie utilisatrice est son adresse publique, quels que soient les intermédiaires placés devant elle (voir 6.1 et 6.3) ;</li>
<li>une requête peut découler de plusieurs enregistrements antérieurs, et les refus ne donnent plus lieu, par défaut, à un reçu signé (voir 5.5 et 8.3) ;</li>
<li>une signature produite selon les travaux de l’IETF sur le trafic automatisé signé peut être acceptée au niveau L1 (voir 7.3) ;</li>
<li>le vocabulaire des intentions s’enrichit de la lecture privée, de la suppression, de l’exécution et de l’approbation (voir Annexe B).</li>
</ul>
<p>L’Annexe E énumère les modifications article par article. L’Annexe G situe l’ATL parmi les spécifications voisines et donne une liaison au Model Context Protocol.</p>

<h2 class="front">Introduction</h2>
<p>Une requête envoyée aujourd’hui par un agent d’IA est techniquement indiscernable d’une requête envoyée par une personne ou par un robot malveillant. Les défenses actuelles reposent sur des signaux indirects (adresse réseau, tests de type CAPTCHA, analyse du comportement) que les agents contournent de mieux en mieux. Répondre à une IA par une IA plus forte crée une course aux armements sans fin. Les attaques menées par des agents (fraude, hameçonnage à grande échelle, injection de requêtes, recherche automatisée de failles) exploitent ce vide.</p>
<p>Quatre éléments font défaut :</p>
<ul>
<li><b>l’identité</b> : il est impossible de savoir quel agent agit, ni qui l’a déployé ;</li>
<li><b>l’autorité</b> : il est impossible de vérifier qu’une personne a réellement autorisé l’action, ni dans quelles limites ;</li>
<li><b>l’intention</b> : il n’existe aucune déclaration normalisée de ce que l’agent cherche à faire ;</li>
<li><b>la responsabilité</b> : en cas d’abus, aucune chaîne fiable ne permet de remonter à un responsable.</li>
</ul>
<p>L’ATL répond à ces quatre manques par un unique en-tête signé que les protocoles d’application existants transportent sans modification. Un service peut alors accepter, limiter ou refuser une action selon un niveau de confiance clair. Le web reste ouvert à la lecture ; l’argent, les comptes et la diffusion de masse exigent davantage.</p>
<p>Une norme n’est adoptée dans le monde entier que si elle ne menace personne et profite à tous. La conception privilégie donc les propriétés qui rendent l’adoption rationnelle pour chaque participant pris isolément : utilité dès le premier adoptant, absence d’autorité centrale, divulgation limitée à ce que chaque action exige. La réponse durable aux attaques d’agents n’est pas une IA plus forte que l’autre, mais un réseau où chaque action automatisée porte une identité, un mandat et une intention vérifiables, sans sacrifier la vie privée.</p>

<h2 class="pb"><span class="num">1</span> Domaine d’application</h2>
<h3><span class="num">1.1</span> Objet</h3>
<p>Le présent document spécifie une fonction de confiance, l’Agent Trust Layer (ATL), applicable aux requêtes émises par des agents d’IA à destination de services en réseau. Il spécifie :</p>
<ol class="alpha">
<li>le modèle d’information des cinq composants de l’ATL : identité d’agent, mandat délégué, déclaration d’intention, graphe de provenance, réputation et coût d’abus ;</li>
<li>l’en-tête ATL et sa liaison à HTTP ;</li>
<li>cinq niveaux de confiance et les preuves exigées pour chacun ;</li>
<li>la procédure de vérification appliquée par une partie utilisatrice, et le reçu qu’elle renvoie ;</li>
<li>les exigences de protection de la vie privée et de sécurité ;</li>
<li>les classes de conformité.</li>
</ol>
<h3><span class="num">1.2</span> Finalité</h3>
<p>Le présent document a pour finalité de permettre à une partie utilisatrice de décider, pour chaque requête d’agent, de l’accepter, de la limiter ou de la refuser sur la base d’éléments vérifiables plutôt que de signaux indirects, et de permettre l’identification d’une partie responsable, par une procédure légale régulière, lorsqu’une action cause un préjudice.</p>
<h3><span class="num">1.3</span> Exclusions</h3>
<p>Le présent document ne spécifie pas : le comportement interne, la sûreté ou l’alignement des modèles d’IA ; l’identification des personnes physiques en tant que telle ; la modération des contenus ; le régime juridique de la responsabilité ; ni aucune modification des couches 1 à 7. Il n’exige pas l’ATL pour l’accès à l’information publique.</p>
<h3><span class="num">1.4</span> Formes verbales</h3>
<p>Dans le présent document, « doit » indique une exigence ; « il convient de » indique une recommandation ; « peut » indique une permission ou, selon le contexte, une possibilité ou une capacité. Les notes et les exemples sont informatifs. Les annexes sont informatives, sauf mention contraire.</p>

<h2><span class="num">2</span> Références normatives</h2>
<p>Les documents suivants sont cités dans le texte de sorte qu’ils constituent, pour tout ou partie de leur contenu, des exigences du présent document. Pour les références datées, seule l’édition citée s’applique.</p>
<div class="refs">
<p>IETF RFC 7515, <i>JSON Web Signature (JWS)</i>, mai 2015.</p>
<p>IETF RFC 7519, <i>JSON Web Token (JWT)</i>, mai 2015.</p>
<p>IETF RFC 7638, <i>JSON Web Key (JWK) Thumbprint</i>, septembre 2015.</p>
<p>IETF RFC 7800, <i>Proof-of-Possession Key Semantics for JSON Web Tokens (JWTs)</i>, avril 2016.</p>
<p>IETF RFC 8032, <i>Edwards-Curve Digital Signature Algorithm (EdDSA)</i>, janvier 2017.</p>
<p>IETF RFC 8037, <i>CFRG Elliptic Curve Diffie-Hellman (ECDH) and Signatures in JSON Object Signing and Encryption (JOSE)</i>, janvier 2017.</p>
<p>IETF RFC 9110, <i>HTTP Semantics</i>, juin 2022.</p>
<p>IETF RFC 9421, <i>HTTP Message Signatures</i>, février 2024.</p>
<p>IETF RFC 9530, <i>Digest Fields</i>, février 2024.</p>
<p>IETF RFC 9651, <i>Structured Field Values for HTTP</i>, septembre 2024.</p>
<p>NIST FIPS 180-4, <i>Secure Hash Standard (SHS)</i>, août 2015.</p>
<p>Recommandation du W3C, <i>Decentralized Identifiers (DIDs) v1.0</i>, 19 juillet 2022.</p>
</div>

<h2><span class="num">3</span> Termes, définitions et abréviations</h2>
<h3><span class="num">3.1</span> Termes et définitions</h3>
<p>Pour les besoins du présent document, les termes et définitions suivants s’appliquent. La terminologie générale de l’intelligence artificielle est donnée dans [B14]. Le terme anglais équivalent est indiqué entre parenthèses.</p>
<div class="term"><div class="tn">3.1.1</div><div class="tt">action sensible <span style="font-weight:normal">(sensitive action)</span></div><p>action pour laquelle la politique de la partie utilisatrice (3.1.13) exige le niveau de confiance L2 ou supérieur</p></div>
<div class="term"><div class="tn">3.1.2</div><div class="tt">agent <span style="font-weight:normal">(agent)</span></div><p>système logiciel, piloté par un ou plusieurs modèles d’IA, qui émet des requêtes vers des services en réseau avec un degré d’autonomie, pour le compte d’un mandant (3.1.9)</p></div>
<div class="term"><div class="tn">3.1.3</div><div class="tt">ancre de confiance <span style="font-weight:normal">(trust anchor)</span></div><p>entité indépendante dont une partie utilisatrice (3.1.13) choisit d’accepter les attestations (3.1.4) relatives aux opérateurs</p></div>
<div class="term"><div class="tn">3.1.4</div><div class="tt">attestation <span style="font-weight:normal">(attestation)</span></div><p>justificatif vérifiable par lequel un émetteur affirme une propriété d’un sujet</p></div>
<div class="term"><div class="tn">3.1.5</div><div class="tt">graphe de provenance <span style="font-weight:normal">(provenance chain)</span></div><p>ensemble d’enregistrements signés dont chacun contient les empreintes de ceux dont il découle, du mandat (3.1.8) à l’action finale</p></div>
<div class="term"><div class="tn">3.1.6</div><div class="tt">document d’identité d’agent <span style="font-weight:normal">(agent identity document)</span></div><p>document signé qui lie un identifiant décentralisé et une clé publique au type, à la famille de modèle, à la version et à l’opérateur (3.1.12) d’un agent (3.1.2)</p></div>
<div class="term"><div class="tn">3.1.7</div><div class="tt">intention <span style="font-weight:normal">(intent)</span></div><p>déclaration structurée, tirée d’un vocabulaire enregistré, de ce qu’une requête vise à accomplir</p></div>
<div class="term"><div class="tn">3.1.8</div><div class="tt">mandat <span style="font-weight:normal">(mandate)</span></div><p>délégation signée par laquelle un mandant (3.1.9) autorise un agent (3.1.2) à agir dans des limites déclarées de portée, de montant, de durée et de destinataires</p></div>
<div class="term"><div class="tn">3.1.9</div><div class="tt">mandant <span style="font-weight:normal">(principal)</span></div><p>personne physique ou organisation pour le compte de laquelle un agent (3.1.2) agit et qui signe le mandat (3.1.8)</p></div>
<div class="term"><div class="tn">3.1.10</div><div class="tt">mandat dérivé <span style="font-weight:normal">(derived mandate)</span></div><p>mandat (3.1.8) émis par un agent au profit d’un sous-agent, dont chaque terme est égal au terme correspondant du mandat dont il dérive, ou plus étroit que lui</p></div>
<div class="term"><div class="tn">3.1.11</div><div class="tt">niveau de confiance <span style="font-weight:normal">(trust level)</span></div><p>l’une de cinq classes ordonnées, L0 à L4, définies par l’ensemble des preuves qui accompagnent une requête</p></div>
<div class="term"><div class="tn">3.1.12</div><div class="tt">opérateur <span style="font-weight:normal">(operator)</span></div><p>personne ou organisation qui déploie un agent (3.1.2) et répond de son fonctionnement</p></div>
<div class="term"><div class="tn">3.1.13</div><div class="tt">partie utilisatrice <span style="font-weight:normal">(relying party)</span></div><p>service qui reçoit une requête d’agent, vérifie son en-tête ATL et décide de l’action demandée</p></div>
<div class="term"><div class="tn">3.1.14</div><div class="tt">journal de transparence <span style="font-weight:normal">(transparency log)</span></div><p>registre d’empreintes public, en ajout seul et vérifiable par des moyens cryptographiques</p></div>
<div class="term"><div class="tn">3.1.15</div><div class="tt">niveau de confiance effectif <span style="font-weight:normal">(effective trust level)</span></div><p>niveau de confiance (3.1.11) le plus élevé dont une partie utilisatrice (3.1.13) a vérifié les preuves exigées pour une requête donnée, sans dépasser le niveau revendiqué dans la requête</p></div>
<div class="term"><div class="tn">3.1.16</div><div class="tt">reçu <span style="font-weight:normal">(receipt)</span></div><p>enregistrement signé par une partie utilisatrice (3.1.13), indiquant la décision prise sur une requête et le niveau de confiance effectif (3.1.15)</p></div>

<h3><span class="num">3.2</span> Abréviations</h3>
<table class="abbr">
<tr><td>AID</td><td>document d’identité d’agent (<i>agent identity document</i>)</td></tr>
<tr><td>ATL</td><td>Agent Trust Layer</td></tr>
<tr><td>DID</td><td>identifiant décentralisé (<i>decentralized identifier</i>)</td></tr>
<tr><td>HTTP</td><td>protocole de transfert hypertexte (<i>Hypertext Transfer Protocol</i>)</td></tr>
<tr><td>IA</td><td>intelligence artificielle</td></tr>
<tr><td>JWK</td><td>clé web JSON (<i>JSON Web Key</i>)</td></tr>
<tr><td>JWT</td><td>jeton web JSON (<i>JSON Web Token</i>)</td></tr>
<tr><td>MCP</td><td>Model Context Protocol</td></tr>
<tr><td>OSI</td><td>interconnexion des systèmes ouverts (<i>Open Systems Interconnection</i>)</td></tr>
<tr><td>VC</td><td>justificatif vérifiable (<i>verifiable credential</i>)</td></tr>
</table>

<h2 class="pb"><span class="num">4</span> Modèle de référence et principes de conception</h2>
<h3><span class="num">4.1</span> Position dans le modèle en couches</h3>
<p>L’ATL est décrit comme une « couche 8 » par référence au modèle OSI à sept couches [B1]. L’expression est une image : l’ATL n’est pas un amendement à ce modèle. C’est une fonction portée par les messages de la couche application, qui laisse inchangées les couches 1 à 7 (voir Figure 1).</p>
<figure>{{FIG:stack}}<figcaption>Figure 1 — L’ATL s’ajoute au-dessus de la pile existante et n’en modifie aucune couche</figcaption></figure>

<h3><span class="num">4.2</span> Rôles</h3>
<p>L’ATL distingue six rôles (voir Figure 2). Le mandant délègue. L’agent agit et signe. L’opérateur déploie l’agent et en répond. La partie utilisatrice vérifie et décide. Les ancres de confiance attestent les opérateurs. Les journaux de transparence rendent auditables les événements à fort enjeu. Une même organisation peut tenir plusieurs rôles ; toutefois, une ancre de confiance ne doit pas s’attester elle-même en qualité d’opérateur.</p>
<figure>{{FIG:roles}}<figcaption>Figure 2 — Rôles et échanges</figcaption></figure>

<h3><span class="num">4.3</span> Indépendance des composants</h3>
<p>Les cinq composants spécifiés à l’Article 5 sont indépendants. Chacun peut être adopté séparément, et chaque niveau de confiance n’exige que les composants que l’Article 7 lui associe. Cette propriété est ce qui permet un déploiement progressif.</p>

<h3><span class="num">4.4</span> Principes de conception</h3>
<p>Les dispositions du présent document découlent des huit principes du Tableau 1. Il convient de rejeter toute proposition de modification du présent document qui contredit l’un d’eux.</p>
<div class="cap">Tableau 1 — Principes de conception</div>
<table class="t">
<tr><th style="width:8%">N°</th><th style="width:24%">Principe</th><th>Signification</th></tr>
<tr><td class="c">P1</td><td>Ouvert et gratuit</td><td>Spécification publique, sans brevet ni redevance ; mises en œuvre de référence publiées en logiciel libre.</td></tr>
<tr><td class="c">P2</td><td>Aucune autorité unique</td><td>Pas de racine contrôlée par un pays ou une entreprise. Plusieurs ancres de confiance indépendantes, sur le modèle des journaux de transparence des certificats [B6].</td></tr>
<tr><td class="c">P3</td><td>Neutre</td><td>Fonctionne avec tous les modèles d’IA, tous les fournisseurs et tous les pays.</td></tr>
<tr><td class="c">P4</td><td>Vie privée par défaut</td><td>Divulgation minimale : on prouve un attribut (« mandaté par une personne vérifiée ») sans révéler l’identité.</td></tr>
<tr><td class="c">P5</td><td>Rétrocompatible</td><td>Un service qui ignore l’ATL continue de fonctionner. Aucune modification des couches 1 à 7.</td></tr>
<tr><td class="c">P6</td><td>Adoption progressive</td><td>Utile dès le premier participant : un seul site peut exiger l’ATL pour ses propres actions sensibles.</td></tr>
<tr><td class="c">P7</td><td>Simple à mettre en œuvre</td><td>Construit sur des briques existantes et éprouvées ; intégrable en quelques lignes au moyen de bibliothèques. Aucune cryptographie nouvelle.</td></tr>
<tr><td class="c">P8</td><td>Gouvernance multipartite</td><td>Évolution confiée à un organisme neutre réunissant l’industrie, les États, la société civile et les chercheurs (voir Article 12).</td></tr>
</table>

<h2><span class="num">5</span> Architecture</h2>
<h3><span class="num">5.1</span> Généralités</h3>
<p>L’ATL comprend cinq composants : le document d’identité d’agent (5.2), le mandat délégué (5.3), la déclaration d’intention (5.4), le graphe de provenance (5.5), et la réputation et le coût d’abus (5.6). Les quatre premiers sont transportés ou référencés par l’en-tête ATL (Article 6). Le cinquième est facultatif. La forme des jetons qu’ils emploient est spécifiée en 5.7.</p>

<h3><span class="num">5.2</span> Document d’identité d’agent (AID)</h3>
<p>Chaque agent doit disposer d’un AID. L’AID doit contenir :</p>
<ol class="alpha">
<li>un identifiant conforme aux DID v1.0 du W3C, d’une méthode qui porte la clé de vérification dans l’identifiant lui-même (<code>did:key</code> ou <code>did:jwk</code>) ;</li>
<li>la clé publique de vérification, une clé Ed25519 ;</li>
<li>le type d’agent, la famille de modèle et la version ;</li>
<li>l’identifiant de l’opérateur.</li>
</ol>
<p>Une partie utilisatrice ne doit pas, pour vérifier une requête, ouvrir une connexion vers une adresse tirée de cette requête. Un identifiant d’une autre méthode ne peut être employé que si la partie utilisatrice en a enregistré les clés au préalable.</p>
<p class="note"><b>NOTE 1</b> — Résoudre un identifiant choisi par l’appelant permettrait à celui-ci de diriger les connexions du vérificateur vers l’adresse de son choix, y compris une adresse interne, et de le ralentir à volonté.</p>
<p>Un agent qui agit pour une seule personne physique doit utiliser un identifiant et une clé différents pour chaque partie utilisatrice, de sorte que l’identifiant ne permette pas de suivre cette personne d’une partie utilisatrice à l’autre (voir 9.3). Un agent qui sert de nombreux mandants sous un même identifiant peut conserver cet identifiant.</p>
<p>L’opérateur doit émettre une attestation, sous la forme d’un jeton (voir 5.7), qui lie à lui-même l’identifiant de l’agent et l’empreinte de sa clé. Le fournisseur du modèle peut émettre une attestation supplémentaire. L’attestation de l’opérateur doit elle-même être vérifiable jusqu’à une ancre de confiance au moins, par une attestation de même forme émise par cette ancre au sujet de l’opérateur. Les mêmes énoncés peuvent en outre être émis sous forme de justificatifs vérifiables [B24].</p>
<p>L’opérateur doit publier l’état de révocation des agents qu’il a attestés sous la forme d’une liste qui peut être récupérée entière et mise en cache, avec une durée de validité déclarée d’au moins 300 s et d’au plus 86 400 s, et doit publier une révocation sans retard indu dès qu’il a connaissance d’une compromission de clé ou d’un abus. Une partie utilisatrice doit pouvoir obtenir la liste sans s’identifier et sans révéler quel agent elle contrôle.</p>
<p>Une partie utilisatrice doit répondre à un contrôle de révocation à partir d’une liste qu’elle détient déjà. Lorsque sa copie est plus ancienne que sa durée de validité déclarée et ne peut pas être rafraîchie, la partie utilisatrice doit refuser les requêtes à partir de L2, et peut accepter les requêtes en L1.</p>
<p class="note"><b>NOTE 2</b> — La liste d’état en chaîne de bits [B27] est un format qui satisfait à ces exigences. Contrôler chaque agent un par un auprès d’un service distant au moment de la requête n’y satisfait pas : chaque requête dépend alors de ce service, qui apprend en outre quel agent se trouve où.</p>
<p>Il convient que la clé privée correspondant à un AID soit conservée dans un magasin de clés protégé par du matériel, et que sa durée de validité soit limitée.</p>
<p class="note"><b>NOTE 3</b> — Les modèles à poids ouverts exécutés localement rendent difficile l’attestation du modèle lui-même. Pour cette raison, les niveaux de confiance de l’Article 7 reposent sur l’opérateur et sur le mandant, jamais sur la seule attestation du modèle.</p>

<h3><span class="num">5.3</span> Mandat délégué</h3>
<p>Un mandat est une procuration numérique signée par le mandant, ou par un appareil ou un service agissant sous le contrôle exclusif du mandant. C’est un jeton (voir 5.7). Un mandat doit indiquer :</p>
<ol class="alpha">
<li>l’identifiant de l’agent auquel il est accordé (<code>sub</code>), et l’empreinte, calculée comme spécifié dans la RFC 7638, de la clé avec laquelle cet agent doit signer (<code>cnf.jkt</code>, voir RFC 7800) ;</li>
<li>la portée, sous la forme d’une liste d’intentions permises (voir 5.4) ;</li>
<li>les limites applicables à chaque intention, y compris, le cas échéant, un montant maximal et sa monnaie, et les bénéficiaires que l’action peut atteindre ;</li>
<li>le destinataire (<code>aud</code>) : exactement une partie utilisatrice, désignée par son origine ;</li>
<li>une période de validité comportant un début (<code>nbf</code>) et une fin (<code>exp</code>) ;</li>
<li>un identifiant unique (<code>jti</code>) ;</li>
<li>son mode d’usage (<code>use</code>) : <code>single</code>, <code>budget</code> ou <code>repeat</code> ;</li>
<li>la profondeur maximale de sous-délégation. En l’absence de ce terme, la profondeur est nulle.</li>
</ol>
<p>Le principe du moindre privilège [B17] s’applique : tout ce qu’un mandat n’autorise pas est interdit. Une partie utilisatrice doit refuser une action qui sort de l’un quelconque des termes du mandat présenté, et doit refuser un mandat dont le <code>cnf.jkt</code> n’est pas l’empreinte de la clé qui a signé la requête.</p>
<p>Une entrée de portée peut nommer entre un et seize bénéficiaires (<code>payees</code>), chacun étant une chaîne d’au plus 256 caractères. Un bénéficiaire désigne un destinataire, tel qu’un compte ou un commerçant, sous la forme exacte que la partie utilisatrice publie pour lui ; les bénéficiaires sont comparés comme des chaînes exactes, et une partie utilisatrice qui accepte des bénéficiaires doit publier la forme qu’elle utilise. Une partie utilisatrice doit refuser un mandat dont la portée porte un terme qu’elle ne met pas en œuvre, puisque l’ignorer élargirait le mandat.</p>
<p>Un mandant qui autorise plusieurs parties utilisatrices doit émettre un mandat pour chacune. Un mandat ne doit pas désigner plus d’une partie utilisatrice.</p>
<p class="note"><b>NOTE 1</b> — Un mandat montré à plusieurs parties utilisatrices leur montrerait la même signature, à laquelle elles pourraient reconnaître le même mandant (voir 9.3). Le Projet 0.2 le permettait.</p>
<p>La partie utilisatrice doit enregistrer l’usage de chaque mandat sous son identifiant jusqu’à l’expiration du mandat, et doit refuser une requête que le mandat ne couvre plus :</p>
<ol class="alpha">
<li><code>single</code> : le mandat couvre une seule action acceptée en tout ;</li>
<li><code>budget</code> : pour chaque intention assortie d’un montant maximal, la somme des montants des actions acceptées ne doit pas dépasser ce maximum ;</li>
<li><code>repeat</code> : le mandat couvre un nombre quelconque d’actions, chacune dans ses limites.</li>
</ol>
<p>L’enregistrement et l’acceptation doivent former une seule opération atomique, de sorte que deux requêtes reçues au même instant ne puissent pas être acceptées toutes deux sur le dernier usage. Une requête refusée ne doit rien consommer.</p>
<p class="note"><b>NOTE 2</b> — Sans cela, un agent détourné par ce qu’il lit pourrait envoyer vingt requêtes de 299 EUR au titre d’un mandat limité à 300 EUR, chacune fraîchement signée et chacune dans la limite. Le contrôle de chaque requête prise isolément ne l’empêche pas ; seule la partie utilisatrice, qui les voit toutes, le peut.</p>
<p>Il convient qu’un mandant choisisse <code>single</code> ou <code>budget</code>, sauf si la répétition est l’objet même du mandat, et qu’il fixe une période de validité qui n’excède pas ce que la tâche exige.</p>
<p>Un agent ne peut émettre un mandat dérivé au profit d’un sous-agent que si la profondeur de sous-délégation restante est supérieure à zéro. Un mandat dérivé doit être signé avec la clé à laquelle son parent est lié, doit porter son parent, et doit désigner la même partie utilisatrice. Chaque terme d’un mandat dérivé doit être égal au terme correspondant de son parent ou plus étroit que lui, mode d’usage compris (<code>single</code> est plus étroit que <code>budget</code>, lui-même plus étroit que <code>repeat</code>), bénéficiaires compris (une liste de bénéficiaires est plus étroite lorsque chacun d’eux figure dans celle du parent, et un mandat dérivé qui ne nomme aucun bénéficiaire là où son parent en nomme est plus large), et sa profondeur doit être strictement inférieure. Une partie utilisatrice doit vérifier la chaîne de dérivation complète, jusqu’au mandat signé par le mandant, et doit imputer la consommation d’une action acceptée à chacun des mandats de la chaîne.</p>
<p class="note"><b>EXEMPLE</b> — « Peut réserver un vol jusqu’à 800 USD auprès de cette compagnie ; valable 48 heures. » Trois compagnies demandent trois mandats.</p>
<p class="note"><b>NOTE 3</b> — Le modèle est celui des jetons d’accès OAuth 2.0 à portée restreinte [B2], de l’échange de jetons [B3], des demandes d’autorisation enrichies [B4], de la preuve de possession [B5] et des justificatifs au porteur atténuables [B19]. Un profil de délégation atténuée pour les agents est en cours de rédaction à l’IETF [B30].</p>

<h3><span class="num">5.4</span> Déclaration d’intention</h3>
<p>Chaque requête portant sur une action sensible doit porter une intention. Une intention se compose d’un verbe et de paramètres facultatifs qui en précisent l’objet. Le verbe est soit tiré du registre des intentions ATL (voir Annexe B), soit l’identifiant d’une opération de la partie utilisatrice comportant au moins un point, tel qu’un nom de domaine inversé suivi du nom de l’opération.</p>
<p>La partie utilisatrice doit vérifier la triple cohérence suivante et doit refuser la requête si l’une des conditions n’est pas remplie :</p>
<ol class="alpha">
<li>l’intention déclarée entre dans la portée du mandat ;</li>
<li>l’action réellement demandée, telle que la partie utilisatrice la qualifie elle-même, correspond à l’intention déclarée ;</li>
<li>les paramètres de l’action, tirés de la requête telle que l’application l’analyse, respectent les limites du mandat ; lorsque le mandat nomme des bénéficiaires, le bénéficiaire de l’action, tel que la partie utilisatrice le qualifie elle-même, est l’un d’eux, et une action dont le bénéficiaire ne peut être déterminé est refusée.</li>
</ol>
<p>Les conditions b) et c) supposent de savoir ce que fait la requête. Elles se vérifient là où ce savoir existe, c’est-à-dire dans l’application ou l’outil qui traite la requête (voir Annexe F).</p>
<p class="note"><b>EXEMPLE</b> — Une requête déclarant l’intention <code>read</code> dont l’effet serait un virement est refusée automatiquement.</p>
<p class="note"><b>NOTE</b> — L’intention est signée par l’agent ; le mandat est signé par le mandant. Un agent détourné par injection de requêtes peut donc encore signer une intention mensongère, mais il ne peut pas sortir du mandat : la limite qui tient est celle que le mandant a signée. La déclaration d’intention réduit ce qu’un agent détourné peut obtenir et rend l’écart détectable ; elle ne rend pas le détournement impossible (voir 10.2).</p>

<h3><span class="num">5.5</span> Graphe de provenance</h3>
<p>Chaque enregistrement produit dans le cadre de l’ATL (mandat, requête, reçu) doit être signé par la partie qui le produit. Il convient que chaque requête porte les empreintes des enregistrements dont elle découle, de sorte que le cheminement du mandat à l’action finale puisse être reconstitué (voir Figure 3). Une requête peut découler de plusieurs enregistrements, comme lorsqu’un agent combine les résultats d’actions menées en parallèle ; les enregistrements forment alors un graphe orienté acyclique et non une chaîne unique. Les empreintes doivent être calculées avec SHA-256, tel que spécifié dans la FIPS 180-4.</p>
<figure>{{FIG:chain}}<figcaption>Figure 3 — Provenance et journal de transparence (une seule branche représentée)</figcaption></figure>
<p>Pour les actions de niveau de confiance L3 ou L4, la partie utilisatrice doit soumettre l’empreinte du reçu à un journal de transparence au moins. Un journal de transparence doit être en ajout seul, doit être consultable publiquement par les auditeurs, et doit fournir des preuves d’inclusion et de cohérence. La partie utilisatrice peut répondre à la requête avant que le journal n’ait confirmé l’inclusion.</p>
<p>Un journal de transparence ne doit contenir que des empreintes. Il ne doit contenir aucune donnée à caractère personnel. Les empreintes d’enregistrements contenant des données à caractère personnel ou des valeurs de faible entropie doivent être salées au moyen d’une valeur secrète d’au moins 128 bits détenue par les parties à la transaction, de sorte que le journal ne puisse pas servir à éprouver des hypothèses sur son contenu.</p>
<p class="note"><b>NOTE</b> — Une architecture pour de tels journaux, avec reçus d’enregistrement, est spécifiée dans [B26], et un profil pour les enregistrements d’actions d’agents est en cours de rédaction [B31]. L’alignement des reçus ATL sur ces travaux est une question ouverte (voir Annexe D).</p>
<p>Le graphe de provenance permet de remonter à la partie responsable sur le fondement d’une demande légale et dans les conditions de l’Article 9.</p>

<h3><span class="num">5.6</span> Réputation et coût d’abus</h3>
<p>Ce composant est facultatif. Il a pour objet de rendre non rentables les attaques massives.</p>
<p>Une partie utilisatrice peut tenir compte d’une réputation portable attachée à l’opérateur, et peut exiger une garantie (un dépôt, une preuve de travail légère [B21] ou des micro-frais) pour les actions menées à grande échelle. Dans ce cas :</p>
<ol class="alpha">
<li>l’usage ordinaire doit rester gratuit ; un coût ne doit s’appliquer qu’au-delà d’un seuil de volume que la partie utilisatrice publie ;</li>
<li>la réputation doit être attachée à l’opérateur et non à l’AID pris isolément, de sorte qu’un opérateur ne puisse pas repartir de zéro indéfiniment en créant de nouveaux agents ;</li>
<li>la réputation ne doit pas être attachée au mandant, et ne doit pas permettre de corréler l’activité d’un mandant d’une partie utilisatrice à l’autre.</li>
</ol>

<h3><span class="num">5.7</span> Jetons</h3>
<p>Les mandats, les attestations d’opérateur, les attestations d’ancre de confiance, les preuves relatives au mandant et les reçus sont des jetons. Un jeton doit être un jeton web JSON tel que spécifié dans la RFC 7519, dans la sérialisation compacte de la RFC 7515, signé avec l’algorithme EdDSA et une clé Ed25519 comme spécifié dans la RFC 8037.</p>
<p>L’en-tête protégé d’un jeton doit contenir :</p>
<ol class="alpha">
<li><code>alg</code>, de valeur <code>EdDSA</code> ;</li>
<li><code>typ</code>, dont la valeur désigne la nature du jeton : <code>atl-mandate+jwt</code>, <code>atl-operator-attestation+jwt</code>, <code>atl-anchor-attestation+jwt</code>, <code>atl-principal-proof+jwt</code> ou <code>atl-receipt+jwt</code> ;</li>
<li><code>kid</code>, qui doit désigner une méthode de vérification de l’identifiant donné dans la revendication <code>iss</code>.</li>
</ol>
<p>Un vérificateur doit refuser un jeton dont l’algorithme n’est pas <code>EdDSA</code>, dont le type n’est pas celui attendu à l’endroit où le jeton est présenté, ou dont le <code>kid</code> n’appartient pas à son émetteur.</p>
<p class="note"><b>NOTE</b> — Le type explicite empêche qu’un jeton d’une nature, valablement signé, soit accepté comme un jeton d’une autre nature. Un codage plus compact des mêmes revendications, pour les environnements contraints, est une question ouverte (voir Annexe D).</p>

<h2 class="pb"><span class="num">6</span> En-tête ATL</h2>
<h3><span class="num">6.1</span> Généralités</h3>
<p>Les informations ATL voyagent dans un en-tête signé ajouté aux requêtes de la couche application. Le présent article spécifie la liaison à HTTP. En HTTP, l’en-tête est le champ <code>Agent-Trust</code>, dont la valeur doit être un dictionnaire (<i>Dictionary</i>) au sens de la RFC 9651. Une requête dépourvue de ce champ est de niveau de confiance L0, sous réserve de 7.3.</p>
<p>Il convient qu’un émetteur maintienne le champ <code>Agent-Trust</code> en deçà de 4 096 octets ; il ne doit pas en envoyer un de plus de 8 192 octets. Une partie utilisatrice doit refuser un champ de plus de 8 192 octets.</p>
<p class="note"><b>NOTE</b> — Les serveurs et les intermédiaires refusent couramment les requêtes dont les champs d’en-tête dépassent quelques milliers d’octets, et le font avant que le moindre code applicatif ne s’exécute. L’attestation de l’opérateur est le membre le plus volumineux ; l’envoyer par son empreinte (voir Tableau 2) maintient une requête avec mandat largement dans le budget.</p>

<h3><span class="num">6.2</span> Membres</h3>
<p>Les membres du dictionnaire sont spécifiés dans le Tableau 2. Un émetteur ne doit pas inclure deux fois le même membre. Une partie utilisatrice doit ignorer les membres qu’elle ne reconnaît pas, sauf disposition contraire de la version de la spécification.</p>
<div class="cap">Tableau 2 — Membres de l’en-tête ATL</div>
<table class="t">
<tr><th style="width:18%">Membre</th><th style="width:16%">Type (RFC 9651)</th><th>Contenu</th><th style="width:19%">Présence</th></tr>
<tr><td><code>atl-version</code></td><td>String</td><td>Version du format de l’en-tête (pour les Projets 0.3 et 0.4, « 0.3 »).</td><td>Obligatoire</td></tr>
<tr><td><code>agent-id</code></td><td>String</td><td>Identifiant de l’agent (voir 5.2).</td><td>Obligatoire</td></tr>
<tr><td><code>operator</code></td><td>String</td><td>L’attestation de l’opérateur, suivie des attestations d’ancre de confiance qui l’appuient, séparées par le caractère « ~ ».</td><td rowspan="2">Exactement l’un des deux est obligatoire</td></tr>
<tr><td><code>operator-digest</code></td><td>Byte Sequence</td><td>Empreinte SHA-256 de la valeur qu’aurait le membre <code>operator</code>. Il ne peut être employé qu’auprès d’une partie utilisatrice qui détient déjà cette valeur.</td></tr>
<tr><td><code>principal</code></td><td>String</td><td>Preuve relative au mandant, un jeton : en L2, preuve anonyme que le mandant est une personne ou une organisation vérifiée ; en L3 et L4, preuve que l’identité peut être retrouvée dans les conditions de 9.4.</td><td>Obligatoire à partir de L2</td></tr>
<tr><td><code>mandate</code></td><td>String</td><td>Le mandat, un jeton (voir 5.3). Un mandat dérivé porte son parent.</td><td>Obligatoire à partir de L2</td></tr>
<tr><td><code>intent</code></td><td>Token, avec paramètres</td><td>Intention structurée (voir 5.4 et Annexe B).</td><td>Obligatoire à partir de L2 ; recommandé en L1</td></tr>
<tr><td><code>provenance</code></td><td>Inner List de Byte Sequences</td><td>Empreintes des enregistrements dont la requête découle (voir 5.5), seize au plus.</td><td>Recommandé</td></tr>
<tr><td><code>trust-level</code></td><td>Integer</td><td>Niveau revendiqué, de 1 à 4.</td><td>Obligatoire</td></tr>
</table>
<p>Une partie utilisatrice qui ne détient pas la valeur désignée par <code>operator-digest</code> doit refuser la requête. Elle ne doit pas aller chercher cette valeur à une adresse donnée dans la requête. Il convient qu’une partie utilisatrice conserve les attestations d’opérateur qu’elle a vérifiées, de sorte qu’un agent puisse n’envoyer que l’empreinte après une première requête.</p>

<h3><span class="num">6.3</span> Signature</h3>
<p>La requête doit être signée conformément à la RFC 9421 avec la clé privée de l’agent. Le présent document ne définit aucun mécanisme cryptographique nouveau. La signature doit couvrir au moins les composants suivants :</p>
<ol class="alpha">
<li><code>@method</code> et <code>@target-uri</code> ;</li>
<li>le champ <code>agent-trust</code> ;</li>
<li>le champ <code>content-digest</code>, tel que spécifié dans la RFC 9530, lorsque la requête a un contenu.</li>
</ol>
<p>Il convient que la signature couvre aussi le champ <code>idempotency-key</code> lorsque la requête en porte un.</p>
<p>Les paramètres de signature doivent comprendre <code>created</code>, <code>expires</code>, <code>keyid</code> et le paramètre <code>tag</code> de valeur « atl », et doivent comprendre <code>nonce</code> sauf lorsque 6.4 en permet l’omission. Le <code>keyid</code> doit désigner la méthode de vérification de l’identifiant de l’agent. Les mises en œuvre doivent prendre en charge l’algorithme Ed25519 spécifié dans la RFC 8032.</p>
<p>La valeur de <code>@target-uri</code> est l’adresse à laquelle l’agent a envoyé la requête. Une partie utilisatrice doit tirer le schéma et l’autorité de cette adresse de sa propre configuration, ou de champs posés par sa propre entrée de réseau, et jamais de champs qu’un appelant peut poser. Elle ne doit pas se fonder sur l’adresse à laquelle son propre serveur reçoit finalement la requête.</p>
<p class="note"><b>NOTE</b> — Entre l’agent et l’application se trouvent couramment un point de terminaison TLS, un répartiteur de charge ou une passerelle qui modifient le schéma ou le chemin. Une partie utilisatrice qui vérifierait l’adresse vue par son serveur d’arrière-plan refuserait toutes les requêtes authentiques, ou devrait affaiblir le contrôle.</p>

<h3><span class="num">6.4</span> Fraîcheur et protection contre le rejeu</h3>
<p>L’intervalle entre <code>created</code> et <code>expires</code> ne doit pas dépasser 300 s. Une partie utilisatrice doit refuser une requête dont la signature a expiré ou dont l’instant de création se situe dans le futur au-delà d’une tolérance, qu’il convient de ne pas fixer au-delà de 60 s.</p>
<p>Une partie utilisatrice doit refuser une requête dont elle a déjà accepté le nonce pour le même <code>keyid</code> pendant l’intervalle de validité. Par exception, une partie utilisatrice qui ne tient aucun registre des nonces peut accepter une requête de niveau L1 dont la méthode est sûre au sens de la RFC 9110, pourvu que l’intervalle entre <code>created</code> et <code>expires</code> ne dépasse pas 60 s ; une telle requête peut omettre le nonce.</p>
<p>Pour une requête de niveau L2 ou supérieur, la protection contre le rejeu de la requête ne remplace pas l’enregistrement de l’usage du mandat (voir 5.3) : un mandat peut être présenté de nouveau dans une requête nouvelle, fraîchement signée.</p>
<p class="note"><b>NOTE</b> — Un vérificateur placé en bordure de réseau, en de nombreux lieux à la fois, ne peut pas aisément tenir un registre commun des nonces. L’exception lui permet de vérifier le niveau L1, où une requête sûre répétée fait peu de tort, et laisse à l’application ce qui demande un registre.</p>

<h3><span class="num">6.5</span> Exemple</h3>
<p>L’exemple suivant est donné à titre d’illustration. Les jetons, les empreintes et les identifiants sont abrégés ; les retours à la ligne à l’intérieur des valeurs de champ ne servent qu’à l’affichage.</p>
<pre>POST /reservations HTTP/1.1
Host: hotel.example
Content-Type: application/json
Content-Digest: sha-256=:…:
Idempotency-Key: "9b2d8f14-6c3a-41e0-9e4f-8812a4c71b09"
Agent-Trust: atl-version="0.3", agent-id="did:key:z6Mk…",
    operator-digest=:…:, principal="eyJ…", mandate="eyJ…",
    intent=book;object=lodging, provenance=(:…:), trust-level=2
Signature-Input: atl=("@method" "@target-uri" "content-digest"
    "idempotency-key" "agent-trust");created=1796115600;
    expires=1796115660;nonce="k7Q2m9xT4LpA";
    keyid="did:key:z6Mk…#z6Mk…";alg="ed25519";tag="atl"
Signature: atl=:…:</pre>
<p>Le mandat porté par cette requête a l’en-tête protégé et les revendications suivants :</p>
<pre>{ "alg": "EdDSA", "typ": "atl-mandate+jwt", "kid": "did:key:z6Mk…#z6Mk…" }

{ "iss": "did:key:z6Mk…",               le mandant (identifiant propre à ce site)
  "sub": "did:key:z6Mk…",               l’agent
  "cnf": { "jkt": "…" },                empreinte de la clé de l’agent
  "aud": "https://hotel.example",
  "nbf": 1796112000, "exp": 1796198400,
  "jti": "Zk3vQ1…",
  "scope": [ { "intent": "book", "maxAmount": 30000, "currency": "EUR" } ],
  "use": "single",
  "depth": 0 }</pre>
<p>Les montants sont des entiers exprimés dans l’unité mineure de la monnaie.</p>

<h3><span class="num">6.6</span> Autres liaisons</h3>
<p>Le même modèle d’information peut être lié à d’autres protocoles d’application, tels que MCP [B20], le courrier électronique et les interfaces orientées messages. Une liaison doit conserver les membres du Tableau 2, doit signer l’équivalent des composants énumérés en 6.3, et doit offrir les garanties de fraîcheur de 6.4. L’Annexe G donne une liaison à MCP. Les autres liaisons sont hors du champ du présent projet.</p>

<h2 class="pb"><span class="num">7</span> Niveaux de confiance</h2>
<h3><span class="num">7.1</span> Définition</h3>
<p>Les cinq niveaux de confiance sont définis dans le Tableau 3. Chaque niveau inclut les preuves du niveau inférieur.</p>
<div class="cap">Tableau 3 — Niveaux de confiance</div>
<table class="t">
<tr><th style="width:20%">Niveau</th><th style="width:40%">Ce qui est prouvé</th><th>Usage typique (informatif)</th></tr>
<tr><td><b>L0</b> — Anonyme</td><td>Rien. C’est le trafic actuel.</td><td>Lecture publique, limitée en volume.</td></tr>
<tr><td><b>L1</b> — Agent identifié</td><td>L’identité de l’agent et de son opérateur.</td><td>Recherche, comparaison, navigation intensive.</td></tr>
<tr><td><b>L2</b> — Mandaté</td><td>L1, et un mandat émanant d’une personne ou d’une organisation vérifiée, qui peut rester anonyme.</td><td>Réservations, formulaires, messages.</td></tr>
<tr><td><b>L3</b> — Responsable</td><td>L2, et un mandant identifiable sur demande légale (voir 9.4).</td><td>Paiements, modifications de comptes.</td></tr>
<tr><td><b>L4</b> — Certifié</td><td>L3, et un audit indépendant de l’agent et de l’opérateur.</td><td>Santé, finance, infrastructures critiques, État.</td></tr>
</table>

<h3><span class="num">7.2</span> Politique de la partie utilisatrice</h3>
<p>Chaque partie utilisatrice décide du niveau minimal qu’elle exige pour chaque type d’action. Une partie utilisatrice conforme au présent document :</p>
<ol class="alpha">
<li>doit publier, sous une forme lisible par machine, le niveau minimal exigé pour chaque classe d’action qu’elle propose aux agents ;</li>
<li>ne doit pas exiger l’ATL pour l’accès à l’information qu’elle met à la disposition du public sans authentification ;</li>
<li>ne doit pas exiger un niveau supérieur à celui que sa politique publiée indique pour l’action.</li>
</ol>

<h3><span class="num">7.3</span> Niveau revendiqué et niveau effectif</h3>
<p>Le membre <code>trust-level</code> est une revendication. La partie utilisatrice doit calculer le niveau de confiance effectif à partir des preuves qu’elle a vérifiées, et doit fonder sa décision sur le seul niveau effectif. Une partie utilisatrice doit traiter en L0 une requête dont l’en-tête est absent, et doit refuser une requête dont l’en-tête est présent mais mal formé ou dont la signature n’est pas valide ; elle ne doit pas ramener une telle requête au niveau L0.</p>
<p>À partir de L3, il convient que la partie utilisatrice exige que l’attestation de l’opérateur soit vérifiable jusqu’à deux ancres de confiance au moins, indépendantes l’une de l’autre.</p>

<p>Une partie utilisatrice peut traiter au niveau L1 une requête qui ne porte pas de champ <code>Agent-Trust</code> mais qui est signée conformément aux travaux de l’IETF sur le trafic automatisé signé [B28], avec une clé que la partie utilisatrice a enregistrée. Une telle requête identifie l’agent et son opérateur ; elle ne porte aucun mandat et ne doit pas être traitée au niveau L2 ou au-delà. Une partie utilisatrice qui n’a pas fait ce choix doit traiter une telle requête au niveau L0.</p>
<h2><span class="num">8</span> Procédure de vérification</h2>
<h3><span class="num">8.1</span> Étapes</h3>
<p>Une partie utilisatrice qui reçoit une requête portant le champ <code>Agent-Trust</code> doit procéder aux vérifications suivantes. L’ordre peut différer pourvu que le résultat soit le même ; il convient que les contrôles peu coûteux précèdent la vérification des signatures. Aucune de ces vérifications ne doit ouvrir une connexion réseau vers une adresse tirée de la requête (voir 5.2).</p>
<ol>
<li><b>Syntaxe, taille et version.</b> Le champ ne dépasse pas la taille fixée en 6.1, s’analyse comme spécifié en 6.1 et 6.2, et la version est prise en charge.</li>
<li><b>Fraîcheur.</b> Les conditions de 6.4 sont remplies.</li>
<li><b>Signature de l’agent.</b> La clé est obtenue de l’identifiant de l’agent, et la signature est valide sur les composants énumérés en 6.3, l’adresse étant déterminée comme spécifié en 6.3.</li>
<li><b>Opérateur.</b> L’attestation de l’opérateur, reçue dans la requête ou désignée par son empreinte et déjà détenue, désigne cet agent et l’empreinte de la clé qui a signé, n’a pas expiré, et s’appuie sur l’attestation d’au moins une ancre de confiance acceptée par la partie utilisatrice.</li>
<li><b>Révocation.</b> Ni l’agent ni l’opérateur ne sont révoqués, d’après une liste que la partie utilisatrice détient (voir 5.2).</li>
<li><b>Mandat</b> (à partir de L2). Le mandat est un jeton du type attendu dont la signature est valide ; il désigne cet agent et l’empreinte de la clé qui a signé la requête ; l’instant courant se situe dans sa période de validité ; la présente partie utilisatrice en est le destinataire ; toute chaîne de dérivation satisfait à 5.3.</li>
<li><b>Mandant</b> (à partir de L2). La preuve exigée pour le niveau est valide, a été émise pour la présente partie utilisatrice, et concerne le mandant qui a signé le mandat.</li>
<li><b>Intention</b> (à partir de L2). Les trois conditions de 5.4 sont remplies.</li>
<li><b>Niveau.</b> Le niveau de confiance effectif est calculé et comparé au niveau minimal exigé par la politique pour l’action.</li>
<li><b>Consommation</b> (à partir de L2). Si, et seulement si, toutes les étapes précédentes ont abouti, l’usage du mandat, et de chacun des mandats dont il dérive, est enregistré comme spécifié en 5.3. Si le mandat ne couvre plus l’action, la requête est refusée.</li>
</ol>
<p>Les étapes 1 à 5 établissent le niveau L1 et ne demandent aucune connaissance de l’action. Elles peuvent être exécutées en bordure du réseau de la partie utilisatrice. Les étapes 6 à 10 demandent l’action et ses paramètres et doivent être exécutées là où ceux-ci sont connus (voir Annexe F).</p>

<h3><span class="num">8.2</span> Décision</h3>
<p>La partie utilisatrice doit prendre l’une des décisions du Tableau 4.</p>
<div class="cap">Tableau 4 — Décisions</div>
<table class="t">
<tr><th style="width:20%">Décision</th><th>Condition</th><th style="width:36%">Effet</th></tr>
<tr><td>Accepter</td><td>Toutes les vérifications aboutissent et le niveau effectif satisfait à la politique.</td><td>L’action est exécutée.</td></tr>
<tr><td>Accepter avec limites</td><td>Comme ci-dessus, et la politique applique au niveau des limites de volume ou de débit.</td><td>L’action est exécutée dans ces limites.</td></tr>
<tr><td>Confirmer</td><td>Les vérifications aboutissent, mais la politique exige pour cette action une confirmation du mandant.</td><td>L’action est suspendue jusqu’à l’obtention d’une confirmation humaine par un canal que l’agent ne contrôle pas.</td></tr>
<tr><td>Refuser</td><td>Une vérification échoue, le niveau effectif est inférieur au minimum, ou le mandat est épuisé.</td><td>L’action n’est pas exécutée et rien n’est consommé.</td></tr>
</table>
<p>Lorsqu’elle refuse une requête parce que le niveau effectif est insuffisant, il convient que la partie utilisatrice indique le niveau minimal exigé dans le champ de réponse <code>Agent-Trust-Required</code>. Il convient qu’elle ne divulgue pas quelle vérification a échoué lorsque cela aiderait un attaquant.</p>

<h3><span class="num">8.3</span> Reçu</h3>
<p>Pour toute requête de niveau L2 ou supérieur qu’elle accepte, accepte avec limites ou suspend dans l’attente d’une confirmation, la partie utilisatrice doit renvoyer un reçu dans le champ de réponse <code>Agent-Trust-Receipt</code>, dont la valeur est une chaîne (<i>String</i>) contenant un jeton (voir 5.7). Le reçu doit être signé par la partie utilisatrice et doit contenir l’empreinte de la requête signée, la décision, le niveau de confiance effectif, l’instant de la décision et les empreintes de provenance que portait la requête. L’empreinte du reçu peut ensuite figurer dans la provenance d’une requête ultérieure (voir 5.5).</p>
<p>Il convient qu’une partie utilisatrice ne signe pas de reçu pour une requête qu’elle refuse. Elle peut le faire pour des appelants qu’elle a identifiés, lorsque sa politique demande une preuve des refus.</p>
<p class="note"><b>NOTE</b> — Une signature coûte bien plus à la partie utilisatrice qu’un refus ne coûte à l’appelant. Une partie utilisatrice qui signerait chaque refus permettrait à quiconque de l’épuiser en lui envoyant des requêtes faites pour être refusées.</p>

<h2 class="pb"><span class="num">9</span> Considérations relatives à la vie privée</h2>
<h3><span class="num">9.1</span> Généralités</h3>
<p>Une couche d’identité mal conçue deviendrait un instrument de surveillance mondiale. C’est le principal risque de rejet de toute proposition de cette nature, et c’est pourquoi les exigences du présent article sont normatives. Des recommandations pour l’analyse de la vie privée dans les protocoles figurent dans [B10] et [B12].</p>
<h3><span class="num">9.2</span> Divulgation sélective</h3>
<p>La preuve portée par le membre <code>principal</code> en L2 doit établir l’attribut exigé sans révéler l’identité du mandant. Il convient que les mises en œuvre recourent à des preuves à divulgation nulle de connaissance [B22] ou à des justificatifs à divulgation sélective équivalents, tels que ceux de [B25].</p>
<p class="note"><b>EXEMPLE</b> — « Je suis une personne majeure vérifiée » est prouvé sans que le nom ni le pays ne soient révélés.</p>
<h3><span class="num">9.3</span> Impossibilité de rapprochement entre parties utilisatrices</h3>
<p>Rien de ce qu’une requête divulgue ne doit permettre à deux parties utilisatrices de reconnaître le même mandant en comparant ce que chacune a reçu. En particulier :</p>
<ol class="alpha">
<li>tout identifiant relatif au mandant doit être propre à la partie utilisatrice ;</li>
<li>un mandat doit désigner une seule partie utilisatrice et ne doit être présenté qu’à elle (voir 5.3), de sorte que sa signature et son empreinte ne soient jamais vues par une autre ;</li>
<li>l’identifiant d’un agent qui agit pour une seule personne physique doit être propre à la partie utilisatrice (voir 5.2) ;</li>
<li>deux présentations d’une preuve par le même mandant à des parties utilisatrices différentes ne doivent pas pouvoir être reliées par celles-ci.</li>
</ol>
<p class="note"><b>NOTE</b> — L’identifiant de l’opérateur est commun à tous les agents de cet opérateur et ne désigne pas, par lui-même, un mandant. Il le fait lorsqu’un opérateur n’a qu’un seul utilisateur ; un tel opérateur se trouve dans la situation du point c), et il convient qu’il se présente par l’intermédiaire d’un opérateur qui en sert beaucoup.</p>
<h3><span class="num">9.4</span> Levée d’anonymat encadrée</h3>
<p>En L3 et L4, il doit être possible de retrouver l’identité du mandant, et seulement :</p>
<ol class="alpha">
<li>sur le fondement d’une procédure légale applicable à la partie utilisatrice ou à l’opérateur ; et</li>
<li>avec la coopération de plusieurs parties indépendantes, au moyen d’un schéma cryptographique à seuil dans lequel aucune partie seule, y compris l’opérateur et toute ancre de confiance, n’est en mesure de retrouver l’identité.</li>
</ol>
<p>Le schéma doit permettre à la partie utilisatrice de vérifier, lorsqu’elle reçoit la requête et sans apprendre l’identité, que ce que détiennent les parties permet bien de retrouver une identité valide.</p>
<p class="note"><b>NOTE</b> — Le simple partage de secret [B18] ne satisfait pas à cette exigence : une partie utilisatrice ne peut pas distinguer des parts authentiques de valeurs aléatoires, et ne découvrirait la différence que le jour où l’identité serait requise. Le partage de secret publiquement vérifiable et le chiffrement vérifiable sont des familles de schémas qui y satisfont. Le choix d’un schéma est une question ouverte (voir Annexe D).</p>
<p>Chaque levée d’anonymat doit elle-même être consignée, sous forme d’empreinte, dans un journal de transparence.</p>
<h3><span class="num">9.5</span> Absence d’obligation générale</h3>
<p>L’ATL ne doit jamais être exigé pour lire le web public (voir 7.2 b)). Une partie utilisatrice ne doit pas conserver les enregistrements ATL au-delà de ce que ses finalités déclarées exigent, et ne doit pas utiliser le contenu des en-têtes ATL à d’autres fins que la décision de confiance, la prévention des abus et le règlement des litiges. L’enregistrement de l’usage d’un mandat (voir 5.3) ne doit pas être conservé au-delà de l’expiration de ce mandat, sauf comme preuve dans un litige.</p>

<h2><span class="num">10</span> Considérations relatives à la sécurité</h2>
<h3><span class="num">10.1</span> Menaces et contre-mesures</h3>
<p>Le Tableau 5 énumère, en suivant les recommandations de [B11], les menaces prises en compte et les dispositions du présent document qui y répondent.</p>
<div class="cap">Tableau 5 — Menaces et contre-mesures</div>
<table class="t">
<tr><th style="width:27%">Menace</th><th>Contre-mesure</th><th style="width:13%">Article</th></tr>
<tr><td>Agent malveillant anonyme</td><td>Refusé dès qu’une action exige plus que L0 ; volume en L0 strictement limité.</td><td>7.2, 8.2</td></tr>
<tr><td>Vol d’une clé d’agent</td><td>Clés conservées dans du matériel sécurisé, durée de vie courte, révocation rapide.</td><td>5.2</td></tr>
<tr><td>Injection de requêtes (<i>prompt injection</i>)</td><td>L’agent détourné reste borné par le mandat signé ; l’incohérence entre intention et action est refusée.</td><td>5.3, 5.4</td></tr>
<tr><td>Dépense répétée d’un mandat</td><td>La partie utilisatrice enregistre l’usage de chaque mandat et l’applique de façon atomique, sur toute la chaîne de dérivation.</td><td>5.3, 8.1</td></tr>
<tr><td>Emploi d’un mandat avec une autre clé du même agent ou du même opérateur</td><td>Le mandat et l’attestation de l’opérateur désignent l’empreinte de la clé.</td><td>5.2, 5.3</td></tr>
<tr><td>Jeton d’une nature présenté comme un autre</td><td>Type explicite dans l’en-tête protégé, contrôlé à l’endroit où le jeton est présenté.</td><td>5.7</td></tr>
<tr><td>Fausse identité d’opérateur</td><td>Attestations croisées de plusieurs ancres de confiance indépendantes.</td><td>5.2, 7.3</td></tr>
<tr><td>Attaque massive (millions de requêtes)</td><td>Coût d’abus et réputation attachés à l’opérateur.</td><td>5.6</td></tr>
<tr><td>Rejeu d’une requête interceptée</td><td>Validité courte de la signature, nonce, liaison à la méthode, à la cible et au contenu.</td><td>6.3, 6.4</td></tr>
<tr><td>Emploi d’un mandat auprès d’un autre service</td><td>Un mandat désigne une seule partie utilisatrice, qui le vérifie.</td><td>5.3, 8.1</td></tr>
<tr><td>Élévation de privilège par des sous-agents</td><td>Les mandats dérivés sont plus étroits en chacun de leurs termes ; la profondeur est bornée ; la chaîne entière est vérifiée et consommée.</td><td>5.3</td></tr>
<tr><td>Rétrogradation par altération de l’en-tête</td><td>Un en-tête mal formé ou invérifiable est refusé, et non traité en L0.</td><td>7.3</td></tr>
<tr><td>Détournement des connexions du vérificateur, ou ralentissement par une résolution distante</td><td>Identifiants auto-certifiants ; attestations dans la requête ou par empreinte ; révocation lue dans une liste en cache ; aucune connexion vers une adresse tirée de la requête.</td><td>5.2, 6.2, 8.1</td></tr>
<tr><td>Requête rejetée pour un en-tête trop volumineux</td><td>Budget de taille ; attestation de l’opérateur par empreinte.</td><td>6.1</td></tr>
<tr><td>Épuisement par des requêtes faites pour être refusées</td><td>Pas de signature sur les refus ; contrôles peu coûteux d’abord.</td><td>8.1, 8.3</td></tr>
<tr><td>Collusion ou compromission d’une autorité</td><td>Aucune ancre unique ; les journaux publics rendent les abus détectables.</td><td>5.5, 7.3</td></tr>
<tr><td>Surveillance étatique ou commerciale</td><td>Divulgation minimale ; identifiants, mandats et preuves propres à chaque partie utilisatrice ; levée d’anonymat à seuil.</td><td>Article 9</td></tr>
<tr><td>Hypothèses sur le contenu des entrées du journal</td><td>Empreintes salées uniquement.</td><td>5.5</td></tr>
</table>

<h3><span class="num">10.2</span> Risques résiduels</h3>
<p>L’ATL ne supprime pas les attaques. Un attaquant peut toujours rester en L0 ; l’ATL rend les attaques coûteuses et les confine aux actions à faible enjeu. Dans les limites d’un mandat valide, un agent détourné peut encore accomplir une action que le mandant ne voulait pas ; il convient donc que les mandats soient étroits, à usage unique lorsque c’est possible et de courte durée, et que les parties utilisatrices recourent à la décision « Confirmer » du Tableau 4 pour les actions irréversibles. Un mandant peut être amené par tromperie à signer un mandat trop large ; il convient que le logiciel qui présente un mandat à la signature en énonce les termes en langage clair.</p>
<p>L’enregistrement de l’usage d’un mandat protège une partie utilisatrice. C’est la règle du destinataire unique de 5.3 qui empêche que le même mandat soit dépensé auprès de plusieurs. Une action acceptée qui échoue ensuite dans l’application a consommé le mandat ; une partie utilisatrice qui souhaite restituer l’usage a besoin d’une procédure propre, que le présent document ne spécifie pas.</p>
<p>Un journal de transparence peut présenter des vues différentes à des parties différentes si sa cohérence n’est pas contrôlée par des observateurs indépendants. La vérification a un coût de calcul qu’un attaquant peut exploiter ; il convient que les parties utilisatrices appliquent d’abord les contrôles peu coûteux de 8.1. Un opérateur sait quels identifiants il a attestés pour un même agent, et peut donc relier les parties utilisatrices que cet agent visite ; l’exigence de 9.3 vaut entre parties utilisatrices, non à l’égard de l’opérateur.</p>

<h2><span class="num">11</span> Conformité</h2>
<h3><span class="num">11.1</span> Classes de conformité</h3>
<p>Le présent document définit cinq classes de conformité. Une mise en œuvre est conforme à une classe si elle satisfait à toutes les exigences que le Tableau 6 énumère pour cette classe.</p>
<div class="cap">Tableau 6 — Exigences par classe de conformité</div>
<table class="t">
<tr><th style="width:22%">Classe</th><th>Exigences</th><th style="width:22%">Articles</th></tr>
<tr><td>Agent</td><td>Détient un identifiant auto-certifiant et sa clé, propres à chaque partie utilisatrice lorsqu’il agit pour une seule personne ; produit l’en-tête dans le budget de taille et la signature ; joint le mandat et l’intention pour les actions sensibles ; ne présente un mandat qu’à la partie utilisatrice qu’il désigne ; n’émet de mandats dérivés que plus étroits.</td><td>5.2, 5.3, 5.4, 5.7, 6.1 à 6.4, 9.3</td></tr>
<tr><td>Opérateur</td><td>Atteste l’identifiant et la clé de chaque agent ; est lui-même attesté par une ancre de confiance au moins ; publie l’état de révocation sous forme de liste pouvant être mise en cache.</td><td>5.2, 5.7</td></tr>
<tr><td>Partie utilisatrice</td><td>Publie sa politique ; exécute la procédure de vérification sans ouvrir de connexion vers une adresse tirée de la requête ; enregistre l’usage des mandats de façon atomique ; décide sur le niveau effectif ; renvoie des reçus pour ce qu’elle accepte ; soumet les empreintes en L3 et L4 ; respecte les exigences relatives à la vie privée.</td><td>5.3, 5.5, 7.2, 7.3, Article 8, Article 9</td></tr>
<tr><td>Ancre de confiance</td><td>Atteste les opérateurs selon une procédure publiée ; ne s’atteste pas elle-même ; ne participe à une levée d’anonymat que dans les conditions de 9.4.</td><td>4.2, 5.7, 9.4</td></tr>
<tr><td>Journal de transparence</td><td>En ajout seul ; consultable publiquement ; preuves d’inclusion et de cohérence ; empreintes uniquement.</td><td>5.5</td></tr>
</table>
<h3><span class="num">11.2</span> Déclarations de conformité</h3>
<p>Une déclaration de conformité doit indiquer la désignation du présent document, la ou les classes revendiquées et, pour les classes « agent » et « partie utilisatrice », le niveau de confiance le plus élevé pris en charge. Tant qu’un dispositif d’évaluation de la conformité n’a pas été établi par l’organisme décrit à l’Article 12, les déclarations sont des autodéclarations.</p>

<h2><span class="num">12</span> Gouvernance</h2>
<p>Le présent article est informatif. Il est proposé de confier la spécification à une fondation neutre à but non lucratif, appliquant un processus ouvert inspiré de celui de l’IETF : projets publics, consensus approximatif [B9] et code de référence fonctionnel.</p>
<p>Les ancres de confiance seraient réparties entre continents et entre types d’acteurs (fournisseurs d’IA, opérateurs de télécommunications, universités, organisations non gouvernementales, organismes publics) de sorte qu’aucun bloc ne puisse contrôler le système. La fondation tiendrait le registre des intentions (Annexe B), la liste des exploitants de journaux et les critères de l’audit indépendant exigé en L4.</p>

<h2 class="annex" data-toc="Annexe A (informative) — Exemple détaillé"><span>Annexe A</span><span>(informative)</span><span>Exemple détaillé</span></h2>
<p>La présente annexe suit une transaction de niveau de confiance L2 (voir Figure A.1).</p>
<figure>{{FIG:sequence}}<figcaption>Figure A.1 — Déroulement d’une transaction</figcaption></figure>
<ol>
<li><b>Délégation.</b> Marie autorise son agent à réserver une chambre d’hôtel à Lyon, jusqu’à 300 EUR, dans les 24 heures, sur le site d’un hôtel. Son appareil signe le mandat. Sa portée est l’intention <code>book</code>, sa limite 300 EUR, son destinataire le site de cet hôtel, son mode d’usage <code>single</code>, et sa profondeur de sous-délégation est nulle. Il désigne l’empreinte de la clé que son agent utilise auprès de ce site.</li>
<li><b>Requête.</b> L’agent envoie la demande au site de l’hôtel avec l’en-tête ATL : son identifiant pour ce site, l’empreinte de l’attestation de l’opérateur, une preuve anonyme que le mandant est une personne vérifiée, le mandat, et l’intention <code>book</code>. Il signe la requête comme spécifié en 6.3.</li>
<li><b>Vérification.</b> Le site vérifie les signatures, l’état de révocation, la liaison du mandat à la clé, la cohérence entre intention, mandat et action, et le niveau requis (L2 pour une réservation), en suivant 8.1. Il n’ouvre aucune connexion pour cela.</li>
<li><b>Décision.</b> Le site accepte et enregistre que le mandat a été utilisé, ou demande une confirmation humaine, ou refuse. S’il accepte, il renvoie un reçu signé (voir 8.2 et 8.3).</li>
<li><b>Traçabilité.</b> L’empreinte du reçu peut figurer dans la provenance de ce qui suit. En cas de litige, les enregistrements prouvent qui a autorisé quoi. L’hôtel apprend qu’une personne vérifiée a mandaté la réservation ; l’ATL ne lui apprend pas l’identité de cette personne.</li>
</ol>
<p>Supposons qu’une page lue par l’agent contienne un texte caché lui ordonnant de réserver dix chambres. L’agent, détourné, envoie dix requêtes. La première est acceptée. Les neuf autres portent le même mandat, dont l’usage unique est dépensé : elles sont refusées. Si Marie avait voulu comparer trois hôtels, elle aurait signé trois mandats, un par site ; aucun des trois sites n’aurait pu savoir que les trois venaient de la même personne.</p>

<h2 class="annex" data-toc="Annexe B (informative) — Vocabulaire initial des intentions"><span>Annexe B</span><span>(informative)</span><span>Vocabulaire initial des intentions</span></h2>
<p>Le Tableau B.1 propose le contenu initial du registre des intentions. Les identifiants sont des jetons indépendants de la langue. Les niveaux minimaux indiqués sont indicatifs ; chaque partie utilisatrice fixe sa propre politique (voir 7.2). Une partie utilisatrice peut aussi définir ses propres intentions, nommées comme spécifié en 5.4, pour les opérations que le registre décrit mal ; un mandat les désigne alors. Le vocabulaire devra évoluer sans devenir complexe ; les ajouts relèvent de l’organisme décrit à l’Article 12.</p>
<div class="cap">Tableau B.1 — Vocabulaire initial des intentions</div>
<table class="t">
<tr><th style="width:22%">Identifiant</th><th>Signification</th><th style="width:22%">Niveau minimal indicatif</th></tr>
<tr><td><code>read</code></td><td>Lire une information publique, accessible sans authentification.</td><td class="c">L0</td></tr>
<tr><td><code>read-private</code></td><td>Lire des enregistrements confidentiels, personnels ou réservés à un compte.</td><td class="c">L2 à L4</td></tr>
<tr><td><code>search</code></td><td>Interroger de façon intensive une fonction de recherche ou un catalogue.</td><td class="c">L1</td></tr>
<tr><td><code>compare</code></td><td>Recueillir des offres ou des prix pour les comparer.</td><td class="c">L1</td></tr>
<tr><td><code>submit</code></td><td>Soumettre un formulaire ou une demande.</td><td class="c">L2</td></tr>
<tr><td><code>book</code></td><td>Effectuer une réservation.</td><td class="c">L2</td></tr>
<tr><td><code>contact</code></td><td>Envoyer un message à une personne ou à une organisation.</td><td class="c">L2</td></tr>
<tr><td><code>publish</code></td><td>Publier un contenu visible par des tiers.</td><td class="c">L2</td></tr>
<tr><td><code>execute</code></td><td>Lancer un outil, un flux de travail ou un calcul qui modifie un état.</td><td class="c">L2 à L4</td></tr>
<tr><td><code>purchase</code></td><td>Commander des biens ou des services contre paiement.</td><td class="c">L3</td></tr>
<tr><td><code>pay</code></td><td>Initier un paiement ou un virement.</td><td class="c">L3</td></tr>
<tr><td><code>modify-account</code></td><td>Modifier les paramètres, les identifiants ou les données d’un compte.</td><td class="c">L3</td></tr>
<tr><td><code>approve</code></td><td>Contresigner ou autoriser une étape en attente.</td><td class="c">L3</td></tr>
<tr><td><code>delete</code></td><td>Supprimer des enregistrements ou des ressources, en particulier de façon irréversible.</td><td class="c">L3</td></tr>
</table>

<h2 class="annex" data-toc="Annexe C (informative) — Feuille de route d’adoption"><span>Annexe C</span><span>(informative)</span><span>Feuille de route d’adoption</span></h2>
<p>Le Tableau C.1 présente le parcours d’adoption envisagé. Les horizons sont des objectifs et non des prévisions.</p>
<div class="cap">Tableau C.1 — Phases d’adoption</div>
<table class="t">
<tr><th style="width:20%">Phase</th><th style="width:16%">Horizon</th><th>Objectif</th></tr>
<tr><td>1. Pilote</td><td>0 à 18 mois</td><td>Version 1 de la spécification, bibliothèques libres, premiers fournisseurs d’IA et plateformes de paiement volontaires.</td></tr>
<tr><td>2. Effet de réseau</td><td>18 à 36 mois</td><td>Les banques, le commerce en ligne et les messageries exigent L2 ou L3 pour les actions sensibles. Les navigateurs et les cadres logiciels d’agents intègrent l’ATL par défaut.</td></tr>
<tr><td>3. Norme</td><td>3 à 5 ans</td><td>Reconnaissance par les organismes internationaux de normalisation ; référence dans les cadres réglementaires relatifs à l’IA.</td></tr>
<tr><td>4. Infrastructure</td><td>5 à 10 ans</td><td>L’ATL devient aussi invisible et banal que HTTPS aujourd’hui.</td></tr>
</table>
<p>Le levier principal est économique. Les plateformes qui exigent l’ATL subissent moins de fraude, et les agents conformes obtiennent un meilleur accès. L’adoption devient alors rationnelle pour tous, sans obligation imposée d’en haut, comme ce fut le cas pour le passage à HTTPS.</p>

<h2 class="annex" data-toc="Annexe D (informative) — Limites et questions ouvertes"><span>Annexe D</span><span>(informative)</span><span>Limites et questions ouvertes</span></h2>
<p>Les points suivants ne sont pas résolus dans le présent projet. Les observations à leur sujet sont particulièrement attendues.</p>
<ol class="alpha">
<li><b>Le niveau L0 reste ouvert aux attaquants.</b> L’ATL confine les attaques aux actions à faible enjeu ; il ne les supprime pas (voir 10.2).</li>
<li><b>Vocabulaire des intentions.</b> Il devra évoluer sans devenir trop complexe. La granularité des paramètres n’est pas arrêtée.</li>
<li><b>Responsabilité et anonymat.</b> L’équilibre entre les deux restera un débat politique, et pas seulement technique. La composition et le seuil des parties visées en 9.4, ainsi que le schéma vérifiable qu’elles emploient, ne sont pas spécifiés.</li>
<li><b>Modèles exécutés localement.</b> Les modèles à poids ouverts exécutés localement compliquent l’attestation du modèle ; l’ATL s’appuie donc sur l’opérateur et sur le mandant plutôt que sur le modèle.</li>
<li><b>Visions divergentes d’Internet.</b> L’adoption par des pays aux visions divergentes n’est pas garantie ; d’où le choix d’ancres multiples et d’une utilité dès le premier adoptant.</li>
<li><b>Codage compact.</b> Les jetons sont des jetons web JSON. Un codage des mêmes revendications en CBOR, signé avec COSE [B32], serait plus petit ; la question d’en spécifier un est ouverte.</li>
<li><b>Suite de preuves pour le mandant.</b> Le schéma de divulgation sélective de 9.2 et la méthode de vérification d’une personne sans création d’un registre central ne sont pas spécifiés.</li>
<li><b>Équité du coût d’abus.</b> Les dépôts et la preuve de travail pèsent inégalement sur les participants disposant de moins de ressources ; les seuils et les exemptions restent à étudier.</li>
<li><b>Agilité cryptographique.</b> Un seul algorithme de signature est spécifié. La migration vers des algorithmes de signature post-quantiques n’est pas traitée.</li>
<li><b>Restitution d’un usage.</b> Une action acceptée qui échoue ensuite a consommé le mandat. La question de savoir si, et comment, une partie utilisatrice restitue l’usage, et comment les nouvelles tentatives d’une même action sont reconnues, n’est pas spécifiée.</li>
<li><b>Format de la liste de révocation.</b> Les exigences de 5.2 sont énoncées ; un format est cité en exemple, aucun n’est imposé.</li>
<li><b>Reçus et services de transparence.</b> La question de savoir si les reçus doivent prendre la forme spécifiée pour les services de transparence [B26], [B31] est ouverte.</li>
<li><b>Trafic automatisé signé.</b> L’acceptation en L1 de signatures produites selon [B28] est décrite en 7.3 sans profil complet, et ces travaux sont encore en cours.</li>
<li><b>Liaison à MCP.</b> La liaison de l’Annexe G est mise en œuvre et couverte par des vecteurs d’essai, mais elle est informative. La question de savoir si elle doit devenir normative, et comment elle suit les évolutions de MCP et de son champ de métadonnées, est ouverte.</li>
<li><b>Bénéficiaires et vérificateurs antérieurs.</b> Un vérificateur écrit pour le Projet 0.3 ne connaît pas le terme <code>payees</code> et peut l’ignorer. Un mandant ne devrait donc compter sur les bénéficiaires qu’auprès d’une partie utilisatrice qui déclare mettre en œuvre le Projet 0.4. La question de savoir si une partie utilisatrice devrait annoncer les termes qu’elle met en œuvre, et comment, est ouverte.</li>
<li><b>Engagement relatif aux brevets.</b> Il n’est pas en vigueur (voir l’Avertissement).</li>
</ol>

<h2 class="annex" data-toc="Annexe E (informative) — Modifications par rapport aux projets antérieurs"><span>Annexe E</span><span>(informative)</span><span>Modifications par rapport aux projets antérieurs</span></h2>
<p>Le Tableau E.1 énumère les modifications par rapport au Projet 0.3. Le Projet 0.4 conserve l’en-tête du Projet 0.3, membre de version compris.</p>
<div class="cap">Tableau E.1 — Modifications par rapport au Projet 0.3</div>
<table class="t">
<tr><th style="width:15%">Article</th><th style="width:42%">Projet 0.3</th><th>Projet 0.4</th></tr>
<tr><td>5.3</td><td>Portée : des intentions, chacune avec un montant maximal et une monnaie facultatifs. Termes inconnus non traités.</td><td>Bénéficiaires facultatifs pour chaque intention ; un mandat dérivé ne peut ni ajouter ni retirer de bénéficiaires ; un mandat portant un terme que la partie utilisatrice ne met pas en œuvre est refusé.</td></tr>
<tr><td>5.4</td><td>Condition c) : paramètres dans les limites du mandat.</td><td>La condition c) inclut le bénéficiaire, qualifié par la partie utilisatrice ; un bénéficiaire indéterminable est refusé.</td></tr>
<tr><td>6.2</td><td>Membre de version : la version de la spécification.</td><td>Membre de version : la version du format de l’en-tête, toujours « 0.3 ».</td></tr>
<tr><td>Annexe D</td><td>—</td><td>Nouveau point : bénéficiaires et vérificateurs antérieurs.</td></tr>
</table>
<p>Le Tableau E.2 énumère les modifications par rapport au Projet 0.2. Le Projet 0.3 n’est pas compatible, sur le fil, avec le Projet 0.2 : le membre de version, la forme des jetons et plusieurs membres de l’en-tête diffèrent.</p>
<div class="cap">Tableau E.2 — Modifications par rapport au Projet 0.2</div>
<table class="t">
<tr><th style="width:15%">Article</th><th style="width:42%">Projet 0.2</th><th>Projet 0.3</th></tr>
<tr><td>2</td><td>Justificatifs vérifiables normatifs.</td><td>JWT, JWS, empreinte de JWK, sémantique de preuve de possession et EdDSA dans JOSE normatifs ; justificatifs vérifiables informatifs.</td></tr>
<tr><td>5.2</td><td>Toute méthode DID ; identifiant stable pendant le déploiement ; révocation dans un registre, forme non précisée.</td><td>Méthodes auto-certifiantes seulement ; identifiant propre à chaque partie utilisatrice pour un agent personnel ; révocation sous forme de liste pouvant être mise en cache, avec un comportement défini lorsqu’elle est indisponible ; aucune connexion vers une adresse tirée de la requête.</td></tr>
<tr><td>5.3</td><td>Mandat lié à l’identifiant de l’agent ; plusieurs parties utilisatrices admises ; aucun plafond au nombre d’usages.</td><td>Mandat lié à l’empreinte de la clé ; exactement une partie utilisatrice ; identifiant et mode d’usage ; consommation enregistrée de façon atomique, sur toute la chaîne.</td></tr>
<tr><td>5.4</td><td>Verbes du registre seulement.</td><td>Verbes du registre, ou opérations de la partie utilisatrice ; conditions b) et c) vérifiées par l’application.</td></tr>
<tr><td>5.5</td><td>Chaîne : un seul enregistrement précédent.</td><td>Graphe : plusieurs enregistrements précédents.</td></tr>
<tr><td>5.7</td><td>Format des jetons ouvert.</td><td>Jetons web JSON typés.</td></tr>
<tr><td>6.1, 6.2</td><td>Aucune limite de taille ; jetons en séquences d’octets ; attestation de l’opérateur toujours dans la requête.</td><td>Budget de taille ; jetons en chaînes ; attestation de l’opérateur dans la requête ou par empreinte ; provenance sous forme de liste.</td></tr>
<tr><td>6.3</td><td>Adresse signée, sans règle pour les intermédiaires.</td><td>Adresse tirée de la configuration propre de la partie utilisatrice ; clé d’idempotence couverte lorsqu’elle est présente.</td></tr>
<tr><td>6.4</td><td>Nonce toujours enregistré.</td><td>Exception pour les requêtes sûres en L1 d’au plus 60 s ; protection contre le rejeu distinguée de la consommation du mandat.</td></tr>
<tr><td>7.3</td><td>—</td><td>Le trafic automatisé signé peut être accepté en L1.</td></tr>
<tr><td>8.1</td><td>Neuf étapes.</td><td>Dix étapes ; consommation en dernier ; parts de la bordure et de l’application distinguées.</td></tr>
<tr><td>8.3</td><td>Reçu pour toute requête à partir de L2.</td><td>Reçu pour ce qui est accepté ou suspendu ; aucun pour les refus par défaut.</td></tr>
<tr><td>9.3, 9.4</td><td>Identifiants du mandant propres à chaque service ; simple partage de secret.</td><td>Impossibilité de rapprochement pour tout ce qu’une requête divulgue ; parts vérifiables par la partie utilisatrice.</td></tr>
<tr><td>10</td><td>Douze menaces.</td><td>Dix-huit menaces.</td></tr>
<tr><td>Annexe B</td><td>Dix intentions.</td><td>Quatorze intentions.</td></tr>
<tr><td>Annexe G</td><td>—</td><td>Nouvelle : travaux connexes ; liaison à MCP, avec ses vecteurs d’essai.</td></tr>
</table>

<h2 class="annex" data-toc="Annexe F (informative) — Intégration à la pile réseau"><span>Annexe F</span><span>(informative)</span><span>Intégration à la pile réseau</span></h2>
<h4>F.1 Généralités</h4>
<p>L’ATL n’ajoute pas de couche protocolaire au sens du modèle de référence OSI [B1]. Une mise en œuvre de l’ATL ne met en œuvre ni ne modifie les couches 1 à 7. Les informations ATL sont portées par des champs des messages de la couche application. L’expression « couche 8 » indique l’endroit où la fonction se situe logiquement : au-dessus du protocole d’application, et au-dessous de la logique de l’application elle-même. Le Tableau F.1 indique, pour chaque couche, son rôle dans un échange ATL.</p>
<div class="cap">Tableau F.1 — Rôle de chaque couche dans un échange ATL</div>
<table class="t">
<tr><th style="width:23%">Couche</th><th>Rôle dans un échange ATL</th><th style="width:24%">Modifiée par l’ATL</th></tr>
<tr><td>8 — Confiance des agents</td><td>Côté agent, construit l’en-tête et signe la requête. Côté partie utilisatrice, vérifie, enregistre l’usage du mandat, décide et émet le reçu.</td><td>Définie par le présent document</td></tr>
<tr><td>7 — Application</td><td>Transporte les champs <code>Agent-Trust</code>, <code>Signature-Input</code>, <code>Signature</code> et <code>Content-Digest</code> dans la requête, ainsi que <code>Agent-Trust-Required</code> et <code>Agent-Trust-Receipt</code> dans la réponse.</td><td>Champs ajoutés ; le protocole lui-même est inchangé</td></tr>
<tr><td>6 et 5 — Présentation, session</td><td>Codage et chiffrement de l’échange, par exemple par TLS.</td><td>Non</td></tr>
<tr><td>4 — Transport</td><td>Acheminement du message, par exemple par TCP ou QUIC.</td><td>Non</td></tr>
<tr><td>3 à 1 — Réseau, liaison de données, physique</td><td>Routage et transmission.</td><td>Non</td></tr>
</table>
<h4>F.2 Points d’intégration</h4>
<p>Côté agent, la fonction ATL est la dernière étape avant l’envoi de la requête par le client HTTP : elle reçoit la requête que l’agent entend émettre et la rend augmentée des champs de l’Article 6 (voir Figure F.1).</p>
<p>Côté partie utilisatrice, deux points sont possibles, qui ne font pas le même travail :</p>
<ol class="alpha">
<li><b>en bordure</b>, avant l’application : les étapes 1 à 5 de 8.1. Un vérificateur placé là connaît la méthode et l’adresse, mais non ce que fait la requête. Il peut établir le niveau L1, refuser ce qui est mal formé, expiré ou révoqué, et transmettre le résultat. Il ne peut pas vérifier un mandat au regard d’une action qu’il ne comprend pas ;</li>
<li><b>dans l’application ou l’outil</b>, une fois la requête analysée : les étapes 6 à 10. C’est là seulement que l’on sait qu’une requête est un paiement et quel champ en porte le montant, y compris lorsque toutes les requêtes vont à une même adresse, comme avec GraphQL ou MCP.</li>
</ol>
<p>Une partie utilisatrice peut exécuter les dix étapes dans l’application. Elle ne doit pas exécuter les étapes 6 à 10 en un point qui ne peut pas qualifier l’action (voir 5.4). La partie utilisatrice fournit ce que l’ATL ne peut pas fournir à sa place : sa politique (voir 7.2), sa propre qualification de l’action, et le registre de l’usage des mandats.</p>
<p class="note"><b>NOTE</b> — Les implémentations de référence publiées avec le présent projet comprennent un vérificateur de bordure, qui exécute les seules étapes 1 à 5, transmet à l’application les niveaux L0 et L1 avec le résultat de sa vérification, et rend sur ces étapes les mêmes résultats que le vérificateur complet pour chaque vecteur d’essai.</p>
<figure>{{FIG:path}}<figcaption>Figure F.1 — Parcours d’une requête et points d’intégration</figcaption></figure>
<h4>F.3 Intermédiaires et sécurité du transport</h4>
<p>Les serveurs mandataires, les répartiteurs de charge, les réseaux de diffusion de contenu et les points de terminaison TLS ne nécessitent aucune modification, à une condition : la partie utilisatrice vérifie la signature par rapport à son adresse publique, tirée de sa propre configuration (voir 6.3), et non par rapport à l’adresse à laquelle son serveur d’arrière-plan reçoit la requête, que de tels intermédiaires modifient couramment. Un intermédiaire qui altère la méthode, le contenu ou les champs ATL invalide la signature, et la requête est alors refusée (voir 7.3).</p>
<p>L’ATL et la sécurité du transport sont complémentaires. La sécurité du transport protège chaque tronçon et assure la confidentialité. La signature ATL protège les composants couverts de l’agent à la partie utilisatrice, à travers tous les tronçons, et n’assure aucune confidentialité : l’en-tête voyage en clair dans le message HTTP.</p>
<h4>F.4 Autres protocoles d’application</h4>
<p>Le même positionnement vaut pour tout protocole d’application auquel l’ATL est lié (voir 6.6 et Annexe G) : la fonction ATL se situe entre la logique de l’agent ou du service et le protocole qui transporte le message.</p>

<h2 class="annex" data-toc="Annexe G (informative) — Travaux connexes et liaison à MCP"><span>Annexe G</span><span>(informative)</span><span>Travaux connexes et liaison à MCP</span></h2>
<h4>G.1 Travaux connexes</h4>
<p>Plusieurs spécifications traitent des parties du même problème. L’ATL est conçu pour se composer avec elles. Le Tableau G.1 indique la relation telle qu’elle est comprise à la date du présent projet ; plusieurs de ces documents sont des travaux en cours et peuvent avoir changé.</p>
<div class="cap">Tableau G.1 — Relation avec les spécifications connexes</div>
<table class="t">
<tr><th style="width:27%">Travaux</th><th style="width:33%">Ce qu’ils traitent</th><th>Relation avec l’ATL</th></tr>
<tr><td>Trafic automatisé signé à l’IETF [B28]</td><td>Le logiciel de quel opérateur a envoyé une requête, au moyen des signatures de messages HTTP.</td><td>Couvre le niveau L1. L’ATL peut accepter une telle signature en L1 (voir 7.3) et ajoute, au-dessus, le mandat, l’intention et le reçu, que ces travaux laissent hors de leur champ.</td></tr>
<tr><td>Identité des charges de travail d’IA à l’IETF [B29]</td><td>Les justificatifs des agents en tant que charges de travail, au sein des organisations et entre elles, composés à partir de normes existantes.</td><td>Complémentaire. Ces travaux concernent les agents propres à une organisation ; l’ATL concerne un agent qui agit auprès d’un tiers pour le compte d’une personne.</td></tr>
<tr><td>Délégation atténuée pour les agents [B30]</td><td>Une délégation qui se resserre à chaque saut, portée dans un champ HTTP.</td><td>Recouvre 5.3. Il convient de rechercher la convergence avant que l’un ou l’autre ne soit définitif.</td></tr>
<tr><td>Services de transparence [B26] et leur profil pour les actions d’agents [B31]</td><td>Énoncés signés, enregistrement et reçus d’inclusion.</td><td>Forme candidate pour les reçus et les journaux de 5.5 et 8.3 (voir Annexe D).</td></tr>
<tr><td>Divulgation sélective pour les JWT [B25]</td><td>Divulguer certaines revendications d’un jeton et pas d’autres.</td><td>Candidate pour la preuve de 9.2. Elle ne donne pas, à elle seule, l’impossibilité de rapprochement.</td></tr>
<tr><td>Autorisation dans MCP [B20]</td><td>L’accès d’un client à un serveur d’outils, par OAuth.</td><td>Complémentaire. Elle autorise le client ; l’ATL porte le mandat de la personne et les limites de l’action.</td></tr>
<tr><td>Attestation à distance [B7] et jetons anonymes [B8]</td><td>Des éléments de preuve sur le logiciel qui s’exécute, et des jetons qui prouvent une propriété sans identifier leur porteur.</td><td>Candidats pour l’attestation de l’environnement d’un agent et pour la preuve de 9.2.</td></tr>
<tr><td>Management et réglementation des systèmes d’IA [B13], [B15], [B16]</td><td>La manière dont une organisation gouverne les systèmes d’IA qu’elle exploite.</td><td>Contexte de l’audit exigé en L4 (voir Tableau 3). L’ATL enregistre des actions ; il n’évalue pas un système.</td></tr>
<tr><td>Protocoles des réseaux de paiement pour les agents</td><td>Mandats et signatures pour les paiements par carte.</td><td>L’ATL ne les remplace pas pour les paiements par carte. Il traite les actions hors paiement, selon les mêmes principes.</td></tr>
</table>
<h4>G.2 Liaison à MCP</h4>
<p>Le présent paragraphe est informatif. Il est mis en œuvre dans les implémentations de référence et vérifié par les vecteurs d’essai <code>mcp-vectors.json</code> et <code>jcs-vectors.json</code> publiés avec le présent projet. Il peut évoluer en fonction des observations et du Model Context Protocol lui-même.</p>
<p>Dans un appel d’outil du Model Context Protocol, les informations ATL sont portées dans le champ <code>_meta</code> des paramètres, sous la clé <code>agentTrust</code>, sous la forme d’un objet JSON comportant les membres suivants : <code>atlVersion</code>, <code>agentId</code>, <code>operator</code> ou <code>operatorDigest</code>, <code>principal</code>, <code>mandate</code>, <code>intent</code>, <code>provenance</code>, <code>trustLevel</code>, <code>created</code>, <code>expires</code>, <code>nonce</code>, <code>argumentsDigest</code> et <code>signature</code>.</p>
<p>Le membre <code>argumentsDigest</code> est l’empreinte SHA-256 des arguments de l’appel, sérialisés comme spécifié dans la RFC 8785 [B33] ; un appel sans arguments est condensé comme l’objet vide <code>{}</code>. Le membre <code>signature</code> est la signature Ed25519, par la clé de l’agent, de la même sérialisation appliquée à un objet unique comportant les membres <code>method</code> (la valeur <code>tools/call</code>), <code>tool</code> (le nom de l’outil), <code>audience</code> (l’origine du serveur, <i>schéma</i>://<i>hôte</i>[:<i>port</i>]) et tous les autres membres de <code>agentTrust</code>. L’origine du serveur tient lieu de <code>@target-uri</code> et doit être tirée de la configuration propre du serveur (voir 6.3). Le nom de l’outil est ce que le serveur qualifie au titre de 5.4.</p>
<p>Les membres <code>operatorDigest</code>, <code>argumentsDigest</code> et <code>signature</code>, ainsi que chaque élément de <code>provenance</code>, sont codés en base64url sans remplissage. Les jetons sont portés sous leur sérialisation compacte, <code>intent</code> par le seul verbe, et <code>trustLevel</code>, <code>created</code> et <code>expires</code> comme des entiers. Les règles de 6.4 s’appliquent à <code>created</code>, <code>expires</code> et <code>nonce</code> ; l’exception de 6.4 pour les requêtes sûres ne s’applique pas, un appel d’outil n’étant pas réputé sûr.</p>
<pre>{ "jsonrpc": "2.0", "id": "req-4821", "method": "tools/call",
  "params": {
    "name": "book_hotel_room",
    "arguments": { "city": "Lyon", "max_rate_eur": 280, "nights": 1 },
    "_meta": { "agentTrust": {
      "atlVersion": "0.3", "agentId": "did:key:z6Mk…",
      "operatorDigest": "…", "principal": "eyJ…", "mandate": "eyJ…",
      "intent": "book", "provenance": [ "…" ], "trustLevel": 2,
      "created": 1796115600, "expires": 1796115660, "nonce": "m9xT4LpAk7Q2",
      "argumentsDigest": "…", "signature": "…" } } } }</pre>
<p>La vérification est celle de l’Article 8, exécutée par le serveur d’outils, qui est le point qui sait ce que fait l’outil. Un serveur qui refuse un appel répond par le code d’erreur JSON-RPC <code>-32001</code> et le message <code>refused</code>, ou <code>confirmation-required</code> lorsque la décision est de suspendre ; lorsque le niveau présenté est insuffisant, le membre <code>requiredLevel</code> de <code>data</code> indique le niveau requis, en lieu et place du champ <code>Agent-Trust-Required</code>. Un serveur qui accepte renvoie le reçu de 8.3 dans <code>result._meta.agentTrustReceipt</code>, en lieu et place du champ <code>Agent-Trust-Receipt</code>.</p>

<h2 class="annex" data-toc="Bibliographie"><span>Bibliographie</span></h2>
<div class="refs">
<p>[B1] ISO/IEC 7498-1:1994, <i>Technologies de l’information — Interconnexion de systèmes ouverts (OSI) — Modèle de référence de base : Le modèle de base</i>.</p>
<p>[B2] IETF RFC 6749, <i>The OAuth 2.0 Authorization Framework</i>, octobre 2012.</p>
<p>[B3] IETF RFC 8693, <i>OAuth 2.0 Token Exchange</i>, janvier 2020.</p>
<p>[B4] IETF RFC 9396, <i>OAuth 2.0 Rich Authorization Requests</i>, mai 2023.</p>
<p>[B5] IETF RFC 9449, <i>OAuth 2.0 Demonstrating Proof of Possession (DPoP)</i>, septembre 2023.</p>
<p>[B6] IETF RFC 6962, <i>Certificate Transparency</i>, juin 2013 ; IETF RFC 9162, <i>Certificate Transparency Version 2.0</i>, décembre 2021.</p>
<p>[B7] IETF RFC 9334, <i>Remote ATtestation procedureS (RATS) Architecture</i>, janvier 2023.</p>
<p>[B8] IETF RFC 9576, <i>The Privacy Pass Architecture</i>, juin 2024.</p>
<p>[B9] IETF RFC 7282, <i>On Consensus and Humming in the IETF</i>, juin 2014.</p>
<p>[B10] IETF RFC 6973, <i>Privacy Considerations for Internet Protocols</i>, juillet 2013.</p>
<p>[B11] IETF RFC 3552, <i>Guidelines for Writing RFC Text on Security Considerations</i>, juillet 2003.</p>
<p>[B12] ISO/IEC 29100, <i>Technologies de l’information — Techniques de sécurité — Cadre privé</i>.</p>
<p>[B13] ISO/IEC 42001:2023, <i>Technologies de l’information — Intelligence artificielle — Système de management</i>.</p>
<p>[B14] ISO/IEC 22989:2022, <i>Technologies de l’information — Intelligence artificielle — Concepts et terminologie relatifs à l’intelligence artificielle</i>.</p>
<p>[B15] NIST AI 100-1, <i>Artificial Intelligence Risk Management Framework (AI RMF 1.0)</i>, janvier 2023.</p>
<p>[B16] Règlement (UE) 2024/1689 du Parlement européen et du Conseil du 13 juin 2024 établissant des règles harmonisées concernant l’intelligence artificielle (règlement sur l’intelligence artificielle).</p>
<p>[B17] J. H. Saltzer et M. D. Schroeder, « The protection of information in computer systems », <i>Proceedings of the IEEE</i>, vol. 63, n° 9, p. 1278–1308, sept. 1975.</p>
<p>[B18] A. Shamir, « How to share a secret », <i>Communications of the ACM</i>, vol. 22, n° 11, p. 612–613, nov. 1979.</p>
<p>[B19] A. Birgisson et al., « Macaroons: Cookies with contextual caveats for decentralized authorization in the cloud », dans <i>Proc. Network and Distributed System Security Symposium (NDSS)</i>, 2014.</p>
<p>[B20] <i>Model Context Protocol Specification</i>, modelcontextprotocol.io.</p>
<p>[B21] C. Dwork et M. Naor, « Pricing via processing or combatting junk mail », dans <i>Advances in Cryptology — CRYPTO ’92</i>, Springer, 1993, p. 139–147.</p>
<p>[B22] S. Goldwasser, S. Micali et C. Rackoff, « The knowledge complexity of interactive proof systems », <i>SIAM Journal on Computing</i>, vol. 18, n° 1, p. 186–208, 1989.</p>
<p>[B23] Directives ISO/IEC, Partie 2, <i>Principes et règles de structure et de rédaction des documents ISO et IEC</i> ; IEEE Standards Association, <i>IEEE SA Standards Style Manual</i>.</p>
<p>[B24] Recommandation du W3C, <i>Verifiable Credentials Data Model v2.0</i>, 15 mai 2025.</p>
<p>[B25] IETF RFC 9901, <i>Selective Disclosure for JSON Web Tokens</i>, novembre 2025.</p>
<p>[B26] IETF RFC 9943, <i>An Architecture for Trustworthy and Transparent Digital Supply Chains</i>, juin 2026.</p>
<p>[B27] Recommandation du W3C, <i>Bitstring Status List v1.0</i>.</p>
<p>[B28] IETF Internet-Draft draft-ietf-webbotauth-httpsig-protocol-01, <i>HTTP Message Signatures for automated traffic</i>, octobre 2026. Travail en cours.</p>
<p>[B29] IETF Internet-Draft draft-ietf-wimse-aims-01, <i>AI Identity Management System</i>, novembre 2026. Travail en cours.</p>
<p>[B30] IETF Internet-Draft draft-hamr-oauth-agent-delegation-04, <i>An Attenuated Delegation Profile for Automated Agents</i>, novembre 2026. Travail en cours ; contribution individuelle.</p>
<p>[B31] IETF Internet-Draft draft-noa-scitt-ai-agent-receipt-01, <i>A SCITT Profile for AI-Agent Action Receipts</i>, août 2026. Travail en cours ; contribution individuelle.</p>
<p>[B32] IETF RFC 8392, <i>CBOR Web Token (CWT)</i>, mai 2018 ; IETF RFC 9052, <i>CBOR Object Signing and Encryption (COSE): Structures and Process</i>, août 2022.</p>
<p>[B33] IETF RFC 8785, <i>JSON Canonicalization Scheme (JCS)</i>, juin 2020.</p>
</div>
`,
};
