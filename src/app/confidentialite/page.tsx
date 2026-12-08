import type { Metadata } from "next";
import Link from "next/link";
import { H2, LegalPage, P, UL } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Politique de confidentialité" updated="8 décembre 2026">
      <P>
        Flamme collecte le minimum de données pour faire fonctionner le jeu. Voici lesquelles, pourquoi, qui les voit et comment les effacer.
      </P>

      <H2>1. Données collectées</H2>
      <UL>
        <li>
          <strong>Profil</strong> : prénom affiché, garçon ou fille, confirmation « 18 ans ou plus », surnom de classe (facultatif), photo (facultative).
        </li>
        <li>
          <strong>Promo</strong> : l&apos;établissement, la filière et l&apos;année que tu rejoins avec ton lien.
        </li>
        <li>
          <strong>Jeu</strong> : tes choix dans les sondages, les flammes reçues, tes signalements et blocages.
        </li>
        <li>
          <strong>Compte</strong> : un identifiant anonyme et, si tu sécurises ton compte, ton adresse e-mail Google.
        </li>
        <li>
          <strong>Appareil</strong> : l&apos;abonnement aux notifications si tu les actives, et des statistiques d&apos;usage sans nom (étapes franchies dans
          l&apos;application).
        </li>
      </UL>
      <P>Nous ne demandons ni numéro de téléphone, ni accès à tes contacts, ni localisation.</P>

      <H2>2. À quoi servent ces données</H2>
      <UL>
        <li>Te proposer les bons camarades dans les sondages et calculer le classement hebdomadaire.</li>
        <li>T&apos;envoyer les notifications que tu as acceptées (2 par jour au maximum).</li>
        <li>Modérer les profils et les photos, et lutter contre les faux comptes.</li>
        <li>Mesurer l&apos;usage pour améliorer l&apos;application, sans te suivre individuellement.</li>
      </UL>

      <H2>3. Qui voit quoi</H2>
      <UL>
        <li>Ta promo voit ton prénom, ton surnom et ta photo. Personne d&apos;autre.</li>
        <li>La personne qui reçoit une flamme ne voit jamais le nom de celui ou celle qui l&apos;a donnée.</li>
        <li>Les ambassadeurs de promo et l&apos;équipe voient les signalements de leur promo et les statistiques globales.</li>
        <li>Nous ne vendons pas tes données et ne les partageons pas avec des annonceurs.</li>
      </UL>

      <H2>4. Hébergement et sous-traitants</H2>
      <P>
        L&apos;application est hébergée par Vercel et les données (base, photos) par Supabase. La connexion Google est fournie par Google. Ces prestataires
        peuvent traiter des données hors de Côte d&apos;Ivoire. <em>[Pays d&apos;hébergement et garanties à préciser avec le juriste.]</em>
      </P>

      <H2>5. Durée de conservation</H2>
      <P>
        Tes données sont conservées tant que ton compte existe. Quand tu supprimes ton compte, ton profil, ta photo, tes votes et tes flammes sont effacés.
        Les journaux techniques sont supprimés automatiquement au bout d&apos;une durée courte. <em>[Durées exactes à valider.]</em>
      </P>

      <H2>6. Tes droits</H2>
      <P>
        Tu peux accéder à tes données, les corriger (prénom, surnom, photo, depuis les Réglages), t&apos;opposer à leur traitement, masquer ton profil des
        sondages ou supprimer ton compte. La loi ivoirienne n° 2013-450 sur la protection des données à caractère personnel s&apos;applique ; le traitement
        est à déclarer auprès de l&apos;ARTCI. <em>[Déclaration à effectuer avec le juriste.]</em>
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
        Flamme utilise uniquement des cookies et un stockage local nécessaires au fonctionnement : session de connexion, thème clair ou sombre, rappels
        d&apos;installation. Aucun cookie publicitaire.
      </P>
    </LegalPage>
  );
}
