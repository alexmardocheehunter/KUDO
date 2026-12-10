import type { Metadata } from "next";
import Link from "next/link";
import { H2, LegalPage, P, UL } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Politique de confidentialité" updated="9 décembre 2026">
      <P>
        Kudo collecte le minimum de données pour faire fonctionner le jeu. Voici lesquelles, pourquoi, qui les voit et comment les effacer.
      </P>
      <P>
        <strong>Important :</strong> ce texte provisoire n&apos;affirme pas que Kudo est conforme aux exigences de l&apos;ARTCI ni à la loi ivoirienne
        n° 2013-450 sur la protection des données à caractère personnel. Cette conformité (déclaration ou autorisation, mentions, durées) reste à établir
        avec un juriste avant tout lancement public.
      </P>

      <H2>1. Données collectées</H2>
      <UL>
        <li>
          <strong>Profil</strong> : ton prénom affiché et la confirmation « 18 ans ou plus ». Kudo ne demande ni genre, ni photo, ni surnom.
        </li>
        <li>
          <strong>Communauté</strong> : la communauté que tu rejoins avec ton lien, et le lien (personnel ou de communauté) qui t&apos;a amené, pour mesurer
          la croissance.
        </li>
        <li>
          <strong>Jeu</strong> : tes choix dans les sondages, les Kudos reçus, tes signalements et blocages.
        </li>
        <li>
          <strong>Compte</strong> : un identifiant anonyme et, si tu sécurises ton compte, ton adresse e-mail Google.
        </li>
        <li>
          <strong>Appareil et sécurité</strong> : l&apos;abonnement aux notifications si tu les actives, des statistiques d&apos;usage sans nom (étapes
          franchies dans l&apos;application) et le résultat d&apos;un contrôle anti-robots (Cloudflare Turnstile) à l&apos;inscription, qui peut traiter
          des informations techniques de ton navigateur.
        </li>
      </UL>
      <P>Nous ne demandons ni numéro de téléphone, ni accès à tes contacts, ni localisation.</P>

      <H2>2. À quoi servent ces données</H2>
      <UL>
        <li>Te proposer des prénoms de ta communauté dans les sondages et te livrer les Kudos reçus.</li>
        <li>T&apos;envoyer les notifications « Nouveau Kudo » si tu les as activées (2 par jour au maximum, jamais entre 22 h et 7 h, heure d&apos;Abidjan).</li>
        <li>Examiner les signalements et lutter contre les faux comptes et les robots.</li>
        <li>Mesurer l&apos;usage et la rétention pour améliorer l&apos;application, sans te suivre individuellement à l&apos;écran.</li>
      </UL>

      <H2>3. Qui voit quoi</H2>
      <UL>
        <li>Ta communauté voit ton prénom dans les sondages. Personne d&apos;autre.</li>
        <li>La personne qui reçoit un Kudo ne voit jamais le nom de celui ou celle qui l&apos;a donné, ni d&apos;indice sur lui ou elle.</li>
        <li>Aucun classement ni nombre de Kudos reçus n&apos;est affiché publiquement.</li>
        <li>
          Les administrateurs voient les signalements et les statistiques globales. Leurs actions (classer, lever une vérification, retirer un membre) sont
          consignées dans un journal interne. Les ambassadeurs de communauté ne voient pas les signalements.
        </li>
        <li>Nous ne vendons pas tes données et ne les partageons pas avec des annonceurs.</li>
      </UL>

      <H2>4. Hébergement et sous-traitants</H2>
      <P>
        L&apos;application est hébergée par Vercel et les données par Supabase. La connexion Google est fournie par Google, le contrôle anti-robots par
        Cloudflare. Ces prestataires peuvent traiter des données hors de Côte d&apos;Ivoire.{" "}
        <em>[Pays d&apos;hébergement et garanties à préciser avec le juriste.]</em>
      </P>

      <H2>5. Durée de conservation</H2>
      <P>
        Tes données sont conservées tant que ton compte existe. Quand tu supprimes ton compte, ton profil, les Kudos que tu as reçus, tes signalements et tes blocages sont effacés. Les votes que tu as déjà émis ne sont pas supprimés : ils sont détachés de ton compte (anonymisés), car ils ont servi à créer les Kudos d&apos;autres membres. Les
        journaux techniques sont supprimés automatiquement au bout d&apos;une durée courte. <em>[Durées exactes à valider.]</em>
      </P>

      <H2>6. Tes droits</H2>
      <P>
        Tu peux accéder à tes données, corriger ton prénom, t&apos;opposer à leur traitement, masquer ton profil des sondages ou supprimer ton compte depuis les
        Réglages. <em>[Modalités d&apos;exercice des droits et démarches auprès de l&apos;ARTCI à définir avec le juriste.]</em>
      </P>
      <P>
        Pour tout effacer, suis les étapes de la page{" "}
        <Link href="/suppression-donnees" className="fl-link">
          Suppression des données
        </Link>
        .
      </P>

      <H2>7. Cookies et stockage local</H2>
      <P>
        Kudo utilise uniquement des cookies et un stockage local nécessaires au fonctionnement : session de connexion, thème clair ou sombre, rappels
        d&apos;installation et de notifications. Aucun cookie publicitaire.
      </P>
    </LegalPage>
  );
}
