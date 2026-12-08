import type { Metadata } from "next";
import { H2, LegalPage, P, UL } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Conditions d'utilisation" };

export default function TermsPage() {
  return (
    <LegalPage title="Conditions d'utilisation" updated="8 décembre 2026">
      <P>
        Flamme est un jeu de compliments anonymes entre camarades d&apos;une même promotion. En utilisant l&apos;application, tu acceptes les règles
        ci-dessous. Elles sont courtes, parce que le principe l&apos;est aussi : que du positif.
      </P>

      <H2>1. Qui peut jouer</H2>
      <UL>
        <li>Flamme est réservée aux personnes de 18 ans et plus, inscrites dans un établissement d&apos;enseignement supérieur.</li>
        <li>Tu confirmes avoir 18 ans ou plus en cochant la case à l&apos;inscription. Une fausse déclaration entraîne le retrait du compte.</li>
        <li>Tu ne rejoins que la promo dont tu fais partie, avec le lien que ton ambassadeur ou un camarade t&apos;a envoyé.</li>
      </UL>

      <H2>2. Comment ça marche</H2>
      <P>
        Dans chaque sondage, une question positive te propose quatre noms de ta promo. Tu en choisis un : cette personne reçoit une « flamme ». Elle voit
        la question et un indice général (par exemple « Une fille de L3 Droit »), jamais ton nom. Les flammes servent à un classement qui repart à zéro
        chaque lundi.
      </P>

      <H2>3. Règles de conduite</H2>
      <UL>
        <li>Pas d&apos;usurpation d&apos;identité : ton prénom et ta photo sont les tiens.</li>
        <li>Pas de photo choquante, violente, sexuelle ou qui montre quelqu&apos;un d&apos;autre sans son accord.</li>
        <li>Pas de tentative de deviner ou de contourner l&apos;anonymat des votants.</li>
        <li>Pas de création de plusieurs comptes pour fausser le classement.</li>
      </UL>
      <P>
        Les photos sont contrôlées automatiquement. Tu peux signaler un profil ou le bloquer depuis le sondage. Après plusieurs signalements, un profil est
        retiré des sondages en attendant la décision de l&apos;ambassadeur ou de l&apos;équipe.
      </P>

      <H2>4. Anonymat des votes</H2>
      <P>
        Le nom de la personne qui choisit n&apos;est jamais montré à celle qui reçoit une flamme, et personne ne peut payer pour le découvrir. Quand une
        promo compte peu d&apos;inscrits, l&apos;indice est volontairement vague pour protéger les votants.
      </P>

      <H2>5. Ton compte</H2>
      <P>
        Un compte est créé en silence à ton arrivée. Tu peux le sécuriser avec Google pour retrouver tes flammes sur un autre téléphone. Tu peux à tout
        moment supprimer ton compte depuis les Réglages : tes données sont alors effacées.
      </P>

      <H2>6. Disponibilité et responsabilité</H2>
      <P>
        Flamme est un pilote : le service peut évoluer, être interrompu ou arrêté. Nous faisons le maximum pour qu&apos;il reste fiable, sans garantie de
        disponibilité continue. Nous pouvons suspendre un compte qui ne respecte pas ces conditions.
      </P>

      <H2>7. Droit applicable et contact</H2>
      <P>
        Ces conditions sont soumises au droit ivoirien. Pour toute question ou réclamation, écris à l&apos;équipe Flamme à l&apos;adresse indiquée dans
        l&apos;espace de contact de ton ambassadeur de promo. <em>[Adresse e-mail de contact à renseigner avant le lancement.]</em>
      </P>
    </LegalPage>
  );
}
