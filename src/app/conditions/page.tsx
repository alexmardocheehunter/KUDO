import type { Metadata } from "next";
import { H2, LegalPage, P, UL } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Conditions d'utilisation" };

export default function TermsPage() {
  return (
    <LegalPage title="Conditions d'utilisation" updated="9 décembre 2026">
      <P>
        Kudo est un jeu de compliments anonymes entre personnes d&apos;une même communauté. Un compliment s&apos;appelle « un Kudo ». En utilisant
        l&apos;application, tu acceptes les règles ci-dessous. Elles sont courtes, parce que le principe l&apos;est aussi : que du positif.
      </P>

      <H2>1. Qui peut jouer</H2>
      <UL>
        <li>Kudo est réservé aux personnes de 18 ans et plus.</li>
        <li>Tu confirmes avoir 18 ans ou plus en cochant la case à l&apos;inscription. Une fausse déclaration peut entraîner le retrait du compte.</li>
        <li>Tu ne rejoins que la communauté dont tu fais partie, avec le lien que son ambassadeur ou un membre t&apos;a envoyé.</li>
      </UL>

      <H2>2. Comment ça marche</H2>
      <P>
        Dans chaque sondage, une question positive te propose quatre prénoms de ta communauté. Tu en choisis un : cette personne reçoit un Kudo. Elle voit
        la question, jamais ton nom ni aucun indice sur toi. Les Kudos sont livrés par lots, quelque temps après le vote. Aucun classement n&apos;est
        publié et le nombre de Kudos reçus n&apos;est affiché à personne d&apos;autre qu&apos;à toi.
      </P>
      <P>
        Entre deux séries de questions, une courte pause peut s&apos;appliquer. Sa durée est décidée par le serveur : elle ne peut pas être raccourcie.
        Partager ton lien d&apos;invitation est libre, il ne donne aucun avantage.
      </P>

      <H2>3. Règles de conduite</H2>
      <UL>
        <li>Pas d&apos;usurpation d&apos;identité : le prénom que tu saisis est le tien.</li>
        <li>Pas de tentative de deviner, de contourner ou de percer l&apos;anonymat des votants.</li>
        <li>Pas de création de plusieurs comptes pour contourner une vérification ou une décision de l&apos;équipe.</li>
        <li>Pas d&apos;usage de robots ou de scripts.</li>
      </UL>
      <P>
        Tu peux signaler un profil ou le bloquer depuis le sondage. Si plusieurs personnes différentes signalent un profil, celui-ci est mis en
        vérification pendant 24 heures : il n&apos;est plus proposé dans les sondages, sans que rien ne soit supprimé et sans accusation. Seul un
        administrateur peut ensuite classer le signalement, lever la vérification ou retirer le membre. Les signalements abusifs peuvent être limités.
      </P>

      <H2>4. Anonymat des votes</H2>
      <P>
        Le nom de la personne qui choisit n&apos;est jamais montré à celle qui reçoit un Kudo, et personne ne peut payer pour le découvrir. Kudo ne
        donne aucun indice sur le votant (ni genre, ni classe, ni heure exacte du vote).
      </P>

      <H2>5. Ton compte</H2>
      <P>
        Un compte anonyme est créé à ton arrivée, avec ton prénom. Tu peux le sécuriser avec Google depuis les Réglages : c&apos;est le même compte, tes Kudos
        et tes votes sont conservés. Un contrôle anti-robots (Cloudflare Turnstile) peut s&apos;afficher à l&apos;inscription. Tu peux à tout moment
        supprimer ton compte depuis les Réglages : tes données sont alors effacées, sauf les votes déjà émis, qui sont conservés sans aucun lien avec toi.
      </P>

      <H2>6. Partage et notifications</H2>
      <P>
        Tu peux partager une carte de ton Kudo (modèle graphique, sans photo) ou ton lien d&apos;invitation. Ce que tu publies ailleurs relève de ta
        responsabilité. Les notifications « Nouveau Kudo » sont facultatives : 2 par jour au maximum, jamais entre 22 h et 7 h (heure d&apos;Abidjan), avec
        un message identique et sans contenu privé. Tu peux les couper à tout moment.
      </P>

      <H2>7. Disponibilité et responsabilité</H2>
      <P>
        Kudo est un pilote : le service peut évoluer, être interrompu ou arrêté. Nous faisons le maximum pour qu&apos;il reste fiable, sans garantie de
        disponibilité continue. Nous pouvons suspendre ou retirer un compte qui ne respecte pas ces conditions.
      </P>

      <H2>8. Droit applicable et contact</H2>
      <P>
        Ces conditions sont soumises au droit ivoirien. Pour toute question ou réclamation, écris à l&apos;équipe Kudo.{" "}
        <em>[Adresse e-mail de contact à renseigner avant le lancement.]</em>
      </P>
    </LegalPage>
  );
}
