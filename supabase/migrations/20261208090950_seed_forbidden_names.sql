-- =====================================================================
-- Flamme — liste de départ des mots interdits dans les prénoms affichés
--
-- Formes NORMALISÉES (voir src/lib/server/names.ts) : minuscules, sans
-- accents, sans ponctuation, lettres répétées réduites à une seule,
-- leetspeak simple défait (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s).
-- Les mots de 6 caractères ou plus bloquent aussi à l'intérieur d'un mot ;
-- les mots plus courts ne bloquent que s'ils sont seuls (évite de refuser
-- « Monique » à cause de « nique »).
-- C'est une liste de DÉPART : Alex la complète via
-- POST /api/admin/forbidden-names (insultes en nouchi, noms de personnalités...).
-- =====================================================================
insert into public.forbidden_names (word) values
  -- vulgarités et insultes (français)
  ('putain'), ('pute'), ('merde'), ('conard'), ('conase'), ('con'), ('salope'), ('salaud'),
  ('encule'), ('enculer'), ('batard'), ('nique'), ('niquer'), ('ntm'), ('fdp'), ('pd'),
  ('pede'), ('tapete'), ('tarlouze'), ('gouine'), ('bite'), ('couile'), ('couiles'), ('cul'),
  ('chate'), ('foutre'), ('bordel'), ('branleur'), ('enfoire'), ('trouduc'), ('pofiase'),
  ('petase'), ('ordure'), ('debile'), ('mongol'), ('abruti'), ('cretin'), ('idiot'), ('imbecile'),
  -- vulgarités et insultes (anglais)
  ('fuck'), ('fucker'), ('shit'), ('bitch'), ('cunt'), ('dick'), ('pusy'), ('ashole'),
  ('bastard'), ('whore'), ('slut'), ('faggot'), ('fagot'), ('retard'),
  -- haine, violence
  ('niger'), ('niga'), ('nazi'), ('hitler'), ('rape'), ('rapist'), ('viol'), ('violeur'),
  ('teroriste'), ('daesh'),
  -- usurpation de l'équipe, de la modération ou de la plateforme
  ('flame'), ('equipe'), ('admin'), ('administrateur'), ('moderateur'), ('ambassadeur'),
  ('support'), ('officiel'), ('official'), ('staff'), ('anonyme'), ('quelquun')
on conflict do nothing;
