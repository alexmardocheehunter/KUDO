import type { Metadata } from "next";
import { LegalPage, H2, P, UL } from "@/components/legal/LegalPage";
import { DeleteAccountPanel } from "@/components/legal/DeleteAccountPanel";

export const metadata: Metadata = { title: "Suppression des données" };

export default function DataDeletionPage() {
  return (
    <LegalPage title="Suppression des données" updated="9 décembre 2026">
      <P>Tu peux effacer ton compte et toutes tes données à tout moment, sans nous écrire.</P>

      <H2>Ce qui est supprimé</H2>
      <UL>
        <li>Ton profil : prénom et informations associées à ton compte.</li>
        <li>Les Kudos que tu as reçus.</li>
        <li>Tes signalements, tes blocages et ton abonnement aux notifications.</li>
        <li>Le lien avec ton compte Google, s&apos;il avait été sécurisé.</li>
      </UL>
      <P>
        Les votes que tu as déjà émis ne sont pas supprimés : ils sont détachés de ton compte (anonymisés), parce qu&apos;ils ont servi à créer les Kudos d&apos;autres membres.
        Plus rien ne les relie à toi. <em>[À valider juridiquement avant le lancement.]</em>
      </P>
      <P>La suppression est définitive : il n&apos;y a aucun moyen de récupérer ton compte ensuite.</P>

      <H2>Supprimer mon compte</H2>
      <DeleteAccountPanel />

      <H2>Une autre façon de faire</H2>
      <P>
        Tu peux aussi supprimer ton compte depuis l&apos;application : onglet Réglages, puis « Supprimer mon compte ». Si tu n&apos;arrives plus à te connecter,
        écris à l&apos;équipe Kudo en précisant ton prénom et ta communauté. <em>[Adresse e-mail de contact à renseigner avant le lancement.]</em>
      </P>
    </LegalPage>
  );
}
